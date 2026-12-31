import { test, expect } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../../server/http/app.mjs';
import { Thumbnails, videoCapabilities } from '../../server/http/media.mjs';
import { VideoPlayer } from '../../src/components/video-player.tsx';

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-media-'));
  const media = path.join(root, 'media');
  const data = path.join(root, 'data');
  const dir = path.join(media, 'Studio-Film');
  await fs.mkdir(dir, { recursive: true });
  for (const name of ['Elena.wmv', 'Elena.avi', 'Elena.mp4'])
    await fs.writeFile(path.join(dir, name), 'original video');
  return { root, media, data, dir };
}
async function tool(root, name, body) {
  const binary = path.join(root, name);
  const log = `${binary}.log`;
  await fs.writeFile(
    binary,
    `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\n${body}\n`,
    { mode: 0o755 },
  );
  return { binary, log };
}
async function lines(log) {
  return (await fs.readFile(log, 'utf8')).trim().split('\n');
}
async function serve(f, ffmpegBin) {
  const server = await createApp({
    mediaRoot: f.media,
    dataDir: f.data,
    settings: { pinEnabled: false },
    ffmpegBin,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await server.folio.refresh();
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('thumbnails use mjpeg and fall back to convert only when ffmpeg fails', async () => {
  const f = await fixture();
  try {
    const input = path.join(f.root, 'input.png');
    await fs.writeFile(input, 'original');
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'for last; do :; done\nprintf JPEG > "$last"',
    );
    const convert = await tool(f.root, 'convert', 'exit 1');
    const thumbs = new Thumbnails(f.data, ffmpeg.binary, convert.binary);
    const result = await thumbs.make(input, 32);
    expect(await fs.readFile(result, 'utf8')).toBe('JPEG');
    const args = (await lines(ffmpeg.log))[0];
    expect(args).toContain('-c:v mjpeg -q:v 4 -f mjpeg');
    expect(args).not.toContain('image2');
    expect(
      await fs.access(convert.log).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    const broken = await tool(f.root, 'broken', 'exit 1');
    const working = await tool(
      f.root,
      'working',
      'for last; do :; done\nprintf CONVERT > "${last#jpeg:}"',
    );
    const fallback = new Thumbnails(
      path.join(f.data, 'fallback'),
      broken.binary,
      working.binary,
    );
    const converted = await fallback.make(input, 48);
    expect(await fs.readFile(converted, 'utf8')).toBe('CONVERT');
    expect((await lines(working.log))[0]).toContain(
      '-auto-orient -thumbnail 48x48 -quality 75 jpeg:',
    );
    expect((await lines(working.log))[0]).toContain('input.png[0]');
    const original = new Thumbnails(
      path.join(f.data, 'original'),
      broken.binary,
      path.join(f.root, 'missing-convert'),
    );
    expect(await original.make(input, 64)).toBe(await fs.realpath(input));
    const absent = new Thumbnails(
      path.join(f.data, 'absent'),
      path.join(f.root, 'missing-ffmpeg'),
      working.binary,
    );
    expect(await fs.readFile(await absent.make(input, 80), 'utf8')).toBe(
      'CONVERT',
    );
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('video capability probe is cached and requires both named encoders', async () => {
  const f = await fixture();
  try {
    const both = await tool(
      f.root,
      'both',
      'printf " V....D libx264 H.264\\n A..... aac AAC\\n"',
    );
    const one = await tool(
      f.root,
      'one',
      'printf " V....D libx264 H.264\\n A..... libfdk_aac AAC\\n"',
    );
    const broken = await tool(f.root, 'broken', 'exit 1');
    expect(
      await Promise.all([
        videoCapabilities(both.binary),
        videoCapabilities(both.binary),
      ]),
    ).toEqual([{ videoTranscode: true }, { videoTranscode: true }]);
    expect(await lines(both.log)).toEqual(['-hide_banner -encoders']);
    expect(await videoCapabilities(one.binary)).toEqual({
      videoTranscode: false,
    });
    expect(await videoCapabilities(broken.binary)).toEqual({
      videoTranscode: false,
    });
    expect(await videoCapabilities(path.join(f.root, 'missing'))).toEqual({
      videoTranscode: false,
    });
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('unsupported WMV/AVI return 415 JSON; download and MP4 ranges remain available', async () => {
  const f = await fixture();
  try {
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'printf " V....D mpeg4 MPEG-4\\n"',
    );
    const app = await serve(f, ffmpeg.binary);
    try {
      const index = await (await fetch(`${app.url}/api/index`)).json();
      expect(index.capabilities).toEqual({ videoTranscode: false });
      expect(
        (await (await fetch(`${app.url}/api/settings`)).json()).capabilities,
      ).toEqual({ videoTranscode: false });
      for (const item of Object.values(app.server.folio.data.videos)) {
        const response = await fetch(`${app.url}/api/video/${item.id}`);
        if (item.name.endsWith('.mp4')) {
          expect(response.status).toBe(200);
          expect(await response.text()).toBe('original video');
          const range = await fetch(`${app.url}/api/video/${item.id}`, {
            headers: { Range: 'bytes=0-3' },
          });
          expect(range.status).toBe(206);
          expect(await range.text()).toBe('orig');
        } else {
          expect(response.status).toBe(415);
          expect(response.headers.get('content-type')).toContain(
            'application/json',
          );
          const payload = await response.json();
          expect(payload.code).toBe('VIDEO_TRANSCODE_UNAVAILABLE');
          expect(payload.error).toContain('Download the original');
          expect(payload.error).toContain('libx264 and aac');
          expect(
            (await fetch(`${app.url}/api/video/${item.id}`, { method: 'HEAD' }))
              .status,
          ).toBe(415);
        }
        const download = await fetch(
          `${app.url}/api/video/${item.id}?download=1`,
        );
        expect(download.status).toBe(200);
        expect(download.headers.get('content-disposition')).toContain(
          'attachment',
        );
        expect(await download.text()).toBe('original video');
      }
      expect(await lines(ffmpeg.log)).toEqual(['-hide_banner -encoders']);
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('a capable encoder that emits no video returns 415 instead of a black stream', async () => {
  const f = await fixture();
  try {
    const ffmpeg = await tool(
      f.root,
      'ffmpeg',
      'case "$*" in *-encoders*) printf " V....D libx264 H.264\\n A..... aac AAC\\n";; *) exit 1;; esac',
    );
    const app = await serve(f, ffmpeg.binary);
    try {
      const item = Object.values(app.server.folio.data.videos).find((video) =>
        video.name.endsWith('.wmv'),
      );
      const response = await fetch(`${app.url}/api/video/${item.id}`);
      expect(response.status).toBe(415);
      expect((await response.json()).code).toBe('VIDEO_TRANSCODE_UNAVAILABLE');
    } finally {
      await app.close();
    }
  } finally {
    await fs.rm(f.root, { recursive: true, force: true });
  }
});

test('video UI shows an actionable fallback without mounting unsupported formats', () => {
  const render = (name, transcode, fallback = false) =>
    renderToStaticMarkup(
      React.createElement(VideoPlayer, {
        video: { id: 'video', name },
        transcode,
        fallback,
      }),
    );
  for (const name of ['Dora.wmv', 'Dora.AVI']) {
    const html = render(name, false);
    expect(html).not.toContain('<video');
    expect(html).toContain('Download to play this video.');
    expect(html).toContain('libx264 and aac');
    expect(html).toContain('/api/video/video?download=1');
    expect(render(name, true)).toContain('<video');
  }
  expect(render('Dora.MP4', false)).toContain('<video');
  expect(render('Dora.MP4', false, true)).toContain('Playback unavailable');
});
