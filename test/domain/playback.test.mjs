import { expect, test } from 'bun:test';
import {
  QUALITY_PRESETS,
  buildExternalPlayerUrls,
  buildFfmpegHlsArgs,
  decidePlaybackPlan,
  inferResolutionLabel,
  isAudioCodecNative,
  isVideoCodecSupported,
  normalizeHlsPlaylist,
  parseFfprobeOutput,
  resolveQualityPreset,
  selectBestAudioTrack,
  signPlaybackToken,
  verifyPlaybackToken,
} from '../../server/domain/playback.mjs';
import {
  assToWebVtt,
  decodeSubtitleBuffer,
  srtToWebVtt,
  subtitleToWebVtt,
} from '../../server/domain/subtitles.mjs';

test('parseFfprobeOutput extracts 4K HDR10/DoVi video, multi-audio, and text/bitmap subtitles cleanly', () => {
  const probe = parseFfprobeOutput({
    format: {
      duration: '7412.456',
      bit_rate: '42500000',
      format_name: 'matroska,webm',
    },
    streams: [
      {
        index: 0,
        codec_type: 'video',
        codec_name: 'hevc',
        profile: 'Main 10',
        pix_fmt: 'yuv420p10le',
        width: 3840,
        height: 2160,
        avg_frame_rate: '24000/1001',
        codec_tag_string: 'hev1',
        color_space: 'bt2020nc',
        color_transfer: 'smpte2084',
        color_primaries: 'bt2020',
        side_data_list: [{ side_data_type: 'DOVI configuration record' }],
      },
      {
        index: 1,
        codec_type: 'video',
        codec_name: 'mjpeg',
        disposition: { attached_pic: 1 },
      },
      {
        index: 2,
        codec_type: 'audio',
        codec_name: 'truehd',
        channels: 8,
        channel_layout: '7.1',
        sample_rate: '48000',
        bit_rate: '4500000',
        tags: { language: 'eng', title: 'TrueHD Atmos 7.1' },
        disposition: { default: 1 },
      },
      {
        index: 3,
        codec_type: 'audio',
        codec_name: 'ac3',
        channels: 6,
        channel_layout: '5.1',
        sample_rate: '48000',
        bit_rate: '640000',
        tags: { language: 'eng', title: 'AC3 5.1 Compatibility' },
      },
      {
        index: 4,
        codec_type: 'subtitle',
        codec_name: 'subrip',
        tags: { language: 'chi', title: '简英双语' },
        disposition: { default: 1 },
      },
      {
        index: 5,
        codec_type: 'subtitle',
        codec_name: 'hdmv_pgs_subtitle',
        tags: { language: 'eng', title: 'Blu-ray PGS' },
      },
    ],
  });

  expect(probe.durationSec).toBe(7412.46);
  expect(probe.bitrate).toBe(42500000);
  expect(probe.video.codec).toBe('hevc');
  expect(probe.video.bitDepth).toBe(10);
  expect(probe.video.fps).toBe(23.976);
  expect(probe.video.isDolbyVision).toBe(true);
  expect(probe.video.isHdr).toBe(true);
  expect(probe.audioTracks).toHaveLength(2);
  expect(probe.subtitleTracks).toHaveLength(2);
  expect(probe.subtitleTracks[0].webReady).toBe(true);
  expect(probe.subtitleTracks[1].isBitmap).toBe(true);
  expect(probe.subtitleTracks[1].webReady).toBe(false);

  expect(inferResolutionLabel(2160)).toBe('4K');
  expect(inferResolutionLabel(1440)).toBe('2K');
  expect(inferResolutionLabel(1080)).toBe('1080p');
  expect(inferResolutionLabel(720)).toBe('720p');
  expect(inferResolutionLabel(480)).toBe('SD');
  expect(inferResolutionLabel(0, '720p')).toBe('720p');
  expect(QUALITY_PRESETS).toHaveLength(4);
  expect(resolveQualityPreset('720p').maxHeight).toBe(720);
  expect(resolveQualityPreset('missing').id).toBe('auto');
});

test('decidePlaybackPlan selects optimal 4-tier zero-waste strategy across codecs, browsers, and caps', () => {
  const fullCaps = {
    remux: true,
    audioTranscode: true,
    videoTranscode: true,
    hevcMetadataBsf: true,
  };
  const safariClient = {
    hevc: true,
    hevc10: true,
    dolbyVision: true,
    ac3: true,
    eac3: true,
    opus: true,
    vp9: true,
    av1: true,
  };
  const chromeClient = {
    hevc: true,
    hevc10: true,
    dolbyVision: false,
    ac3: false,
    eac3: false,
    opus: true,
    vp9: true,
    av1: true,
  };
  const basicClient = {
    hevc: false,
    hevc10: false,
    dolbyVision: false,
    ac3: false,
    eac3: false,
    opus: false,
    vp9: false,
    av1: false,
  };

  expect(isAudioCodecNative('aac', basicClient)).toBe(true);
  expect(isAudioCodecNative('opus', basicClient)).toBe(false);
  expect(isAudioCodecNative('ac3', safariClient)).toBe(true);
  expect(isAudioCodecNative('eac3', safariClient)).toBe(true);
  expect(isAudioCodecNative('truehd', safariClient)).toBe(false);
  expect(
    isVideoCodecSupported({ codec: 'h264', bitDepth: 10 }, safariClient),
  ).toBe(false);
  expect(
    isVideoCodecSupported({ codec: 'vp9', bitDepth: 8 }, safariClient),
  ).toBe(true);
  expect(
    isVideoCodecSupported({ codec: 'av1', bitDepth: 8 }, safariClient),
  ).toBe(true);
  expect(
    isVideoCodecSupported({ codec: 'rv40', bitDepth: 8 }, safariClient),
  ).toBe(false);

  // Tier 1: Direct Play (MP4 + hvc1 + AAC on HEVC client)
  const direct = decidePlaybackPlan({
    item: { container: 'mp4', filename: 'movie.mp4' },
    probe: {
      bitrate: 12_000_000,
      video: {
        codec: 'hevc',
        tag: 'hvc1',
        width: 3840,
        height: 2160,
        bitDepth: 10,
        isDolbyVision: false,
      },
      audioTracks: [{ index: 0, codec: 'aac', lang: 'eng', isDefault: true }],
    },
    clientCaps: safariClient,
    capabilities: fullCaps,
  });
  expect(direct.mode).toBe('direct');
  expect(direct.protocol).toBe('progressive');
  expect(direct.nasCpuHint).toBe('~0% CPU');

  // Tier 2: Zero-Copy Remux (MP4 with hev1 FourCC -> re-tag to hvc1 for Safari!)
  const retag = decidePlaybackPlan({
    item: { container: 'mp4', filename: 'movie.mp4' },
    probe: {
      bitrate: 18_000_000,
      video: {
        codec: 'hevc',
        tag: 'hev1',
        width: 3840,
        height: 2160,
        bitDepth: 10,
        isDolbyVision: false,
      },
      audioTracks: [{ index: 0, codec: 'aac', lang: 'zho', isDefault: true }],
    },
    clientCaps: safariClient,
    capabilities: fullCaps,
  });
  expect(retag.mode).toBe('remux');
  expect(retag.protocol).toBe('hls');
  expect(retag.videoTag).toBe('hvc1');
  expect(retag.audioAction).toBe('copy');

  // Tier 2: Safari selects companion AC-3 track automatically to avoid TrueHD audio transcode!
  const safariCompanion = decidePlaybackPlan({
    item: { container: 'mkv', filename: 'parasite.mkv' },
    probe: {
      bitrate: 82_000_000,
      video: {
        codec: 'hevc',
        tag: '',
        width: 3840,
        height: 2160,
        bitDepth: 10,
        isDolbyVision: false,
      },
      audioTracks: [
        { index: 0, codec: 'truehd', lang: 'kor', isDefault: true },
        { index: 1, codec: 'ac3', lang: 'kor', isDefault: false },
      ],
    },
    clientCaps: safariClient,
    capabilities: fullCaps,
  });
  expect(safariCompanion.mode).toBe('remux');
  expect(safariCompanion.audioTrackIndex).toBe(1);

  // Tier 3: Chrome on 4K DoVi + TrueHD -> Video Copy + DoVi strip + Audio-Only AAC 192k (<1.5% CPU)
  const audioOnly = decidePlaybackPlan({
    item: { container: 'mkv', filename: 'avatar.mkv' },
    probe: {
      bitrate: 42_000_000,
      video: {
        codec: 'hevc',
        tag: '',
        width: 3840,
        height: 2160,
        bitDepth: 10,
        isDolbyVision: true,
      },
      audioTracks: [
        { index: 0, codec: 'truehd', lang: 'eng', isDefault: true },
      ],
    },
    clientCaps: chromeClient,
    capabilities: fullCaps,
  });
  expect(audioOnly.mode).toBe('audio_transcode');
  expect(audioOnly.videoAction).toBe('copy');
  expect(audioOnly.audioAction).toBe('transcode');
  expect(audioOnly.stripDolbyVision).toBe(true);
  expect(audioOnly.videoTag).toBe('hvc1');

  const hlsArgs = buildFfmpegHlsArgs({
    file: '/media/avatar.mkv',
    plan: audioOnly,
    outDir: '/tmp/hls',
    startSec: 120,
  });
  expect(hlsArgs).toContain('-ss');
  expect(hlsArgs).toContain('120.000');
  expect(hlsArgs).toContain('+genpts+discardcorrupt');
  expect(hlsArgs).toContain('-avoid_negative_ts');
  expect(hlsArgs).toContain('make_zero');
  expect(hlsArgs).toContain(
    'aresample=async=1:min_hard_comp=0.100000:first_pts=0',
  );
  expect(hlsArgs).toContain('-tag:v');
  expect(hlsArgs).toContain('hvc1');
  expect(hlsArgs).toContain('hevc_metadata=remove_dovi=1');
  expect(hlsArgs).toContain('independent_segments+temp_file');

  // normalizeHlsPlaylist anchors EVENT playlists at 0.0s so Safari / hls.js never snap to live edge
  const rawM3u8 =
    '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:6\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:6.0,\nseg-00000.m4s\n';
  const anchored = normalizeHlsPlaylist(rawM3u8);
  expect(anchored).toContain(
    '#EXT-X-VERSION:7\n#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES\n',
  );
  expect(normalizeHlsPlaylist(anchored)).toBe(anchored);
  expect(
    normalizeHlsPlaylist('#EXTM3U\n#EXTINF:6.0,\nseg-00000.m4s'),
  ).toContain('#EXTM3U\n#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES\n');
  expect(normalizeHlsPlaylist('seg-00000.m4s')).toContain(
    '#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES\nseg-00000.m4s',
  );
  expect(normalizeHlsPlaylist('')).toBe('');

  // Tier 4: Bandwidth-saver quality cap (720p) or client without HEVC -> libx264 transcode
  const capped = decidePlaybackPlan({
    item: { container: 'mkv', filename: 'movie.mkv' },
    probe: {
      bitrate: 30_000_000,
      video: {
        codec: 'hevc',
        tag: 'hvc1',
        width: 3840,
        height: 2160,
        bitDepth: 10,
        isDolbyVision: false,
      },
      audioTracks: [{ index: 0, codec: 'aac', lang: 'eng', isDefault: true }],
    },
    clientCaps: safariClient,
    capabilities: fullCaps,
    quality: '720p',
  });
  expect(capped.mode).toBe('transcode');
  expect(capped.maxHeight).toBe(720);
  const transArgs = buildFfmpegHlsArgs({
    file: '/media/movie.mkv',
    plan: capped,
    outDir: '/tmp/hls',
  });
  expect(transArgs).toContain('libx264');
  expect(transArgs).toContain('3000k');

  // External-only fallback when server FFmpeg lacks required encoders
  const extOnly = decidePlaybackPlan({
    item: { container: 'rmvb', filename: 'classic.rmvb' },
    probe: {
      bitrate: 1_500_000,
      video: {
        codec: 'rv40',
        tag: '',
        width: 640,
        height: 480,
        bitDepth: 8,
        isDolbyVision: false,
      },
      audioTracks: [{ index: 0, codec: 'cook', lang: 'zho', isDefault: true }],
    },
    clientCaps: safariClient,
    capabilities: { remux: true, audioTranscode: false, videoTranscode: false },
  });
  expect(extOnly.mode).toBe('external_only');
  expect(extOnly.protocol).toBe('external');

  // Probe-absent fallbacks
  expect(
    decidePlaybackPlan({
      item: { container: 'mp4', filename: 'a.mp4' },
      probe: null,
      capabilities: { videoTranscode: false },
    }).mode,
  ).toBe('direct');
  expect(
    decidePlaybackPlan({
      item: { container: 'mkv', filename: 'a.mkv' },
      probe: null,
      capabilities: { videoTranscode: true },
    }).mode,
  ).toBe('transcode');
  expect(
    decidePlaybackPlan({
      item: { container: 'mkv', filename: 'a.mkv' },
      probe: null,
      capabilities: { videoTranscode: false },
    }).mode,
  ).toBe('external_only');

  // Explicit preferred audio selection
  expect(
    selectBestAudioTrack(
      [
        { index: 0, codec: 'dts', lang: 'eng', isDefault: true },
        { index: 1, codec: 'aac', lang: 'zho', isDefault: false },
      ],
      chromeClient,
      0,
    ).index,
  ).toBe(0);
});

test('HMAC playback tokens and external player URL builders enforce scope and expiration', () => {
  const now = 1_700_000_000_000;
  const tok = signPlaybackToken('item123', 'secret-key', 3600, now);
  expect(verifyPlaybackToken(tok, 'item123', 'secret-key', now + 1000)).toBe(
    true,
  );
  expect(verifyPlaybackToken(tok, 'other', 'secret-key', now + 1000)).toBe(
    false,
  );
  expect(verifyPlaybackToken(tok, 'item123', 'wrong-secret', now + 1000)).toBe(
    false,
  );
  expect(
    verifyPlaybackToken(tok, 'item123', 'secret-key', now + 4_000_000),
  ).toBe(false);
  expect(verifyPlaybackToken('bad-token', 'item123', 'secret-key')).toBe(false);

  const urls = buildExternalPlayerUrls('https://folio.test/api/stream?pt=abc');
  expect(urls.iina).toStartWith('iina://weblink?url=');
  expect(urls.infuse).toStartWith('infuse://x-callback-url/play?url=');
  expect(urls.vlc).toBe('vlc://https://folio.test/api/stream?pt=abc');
});

test('subtitle decoder handles UTF-8, UTF-16 BOM/BOM-less, GB18030, and Big5 without mojibake', () => {
  // UTF-8 with BOM
  const utf8Bom = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('你好世界\r\nHello', 'utf8'),
  ]);
  expect(decodeSubtitleBuffer(utf8Bom)).toEqual({
    text: '你好世界\nHello',
    encoding: 'utf-8',
  });

  // UTF-16LE with BOM
  const utf16leBom = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('Hello World', 'utf16le'),
  ]);
  expect(decodeSubtitleBuffer(utf16leBom).encoding).toBe('utf-16le');

  // BOM-less UTF-16LE
  const utf16leRaw = Buffer.from(
    '1\n00:00:01,000 --> 00:00:02,000\nHello',
    'utf16le',
  );
  expect(decodeSubtitleBuffer(utf16leRaw).encoding).toBe('utf-16le');

  // GB18030 bytes for "这是一个中文字幕测试"
  const gbBytes = Buffer.from([
    0xd5, 0xe2, 0xca, 0xc7, 0xd2, 0xbb, 0xb8, 0xf6, 0xd6, 0xd0, 0xce, 0xc4,
    0xd7, 0xd6, 0xc4, 0xbb, 0xb2, 0xe2, 0xca, 0xd4,
  ]);
  const gbDecoded = decodeSubtitleBuffer(gbBytes);
  expect(gbDecoded.encoding).toBe('gb18030');
  expect(gbDecoded.text).toBe('这是一个中文字幕测试');

  // Big5 bytes for "這是一個中文字幕的我們" (historically mis-decoded as GB18030 PUA garbage!)
  const big5Bytes = Buffer.from([
    0xb3, 0x6f, 0xac, 0x4f, 0xa4, 0x40, 0xad, 0xd3, 0xa4, 0xa4, 0xa4, 0xe5,
    0xa6, 0x72, 0xb9, 0xf5, 0xaa, 0xba, 0xa7, 0xda, 0xad, 0xcc,
  ]);
  const big5Decoded = decodeSubtitleBuffer(big5Bytes);
  expect(big5Decoded.encoding).toBe('big5');
  expect(big5Decoded.text).toBe('這是一個中文字幕的我們');

  expect(decodeSubtitleBuffer(Buffer.alloc(0))).toEqual({
    text: '',
    encoding: 'utf-8',
  });
});

test('SRT and ASS converters produce clean WebVTT with top alignment, styling, and vector suppression', () => {
  const srt = `1
00:00:01,500 --> 00:00:04,200
{\\an8}顶部注释
<i>第一行</i>

2
00:00:05,000 --> 00:00:08,500
你好，世界
Hello, world
`;
  const vttFromSrt = srtToWebVtt(srt);
  expect(vttFromSrt).toStartWith('WEBVTT\n\n');
  expect(vttFromSrt).toContain('00:00:01.500 --> 00:00:04.200 line:8%');
  expect(vttFromSrt).toContain('你好，世界\nHello, world');

  const ass = `[Script Info]
Title: Test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.10,0:00:05.50,Default,,0,0,0,,{\\i1}斜体字幕{\\i0}\\NEnglish, with comma
Dialogue: 0,0:00:06.00,0:00:08.00,Top,,0,0,0,,{\\an8\\b1}片头标题{\\b0}
Dialogue: 0,0:00:09.00,0:00:10.00,Draw,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}
`;
  const vttFromAss = assToWebVtt(ass);
  expect(vttFromAss).toContain('00:00:02.100 --> 00:00:05.500');
  expect(vttFromAss).toContain('<i>斜体字幕</i>\nEnglish, with comma');
  expect(vttFromAss).toContain(
    '00:00:06.000 --> 00:00:08.000 line:8%\n<b>片头标题</b>',
  );
  expect(vttFromAss).not.toContain('m 0 0 l 100');

  const pass = subtitleToWebVtt(
    Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n'),
    'vtt',
  );
  expect(pass.vtt).toContain('WEBVTT');
  expect(subtitleToWebVtt(Buffer.from(ass), 'ass').vtt).toContain('斜体字幕');
  expect(subtitleToWebVtt(Buffer.from(srt), 'srt').vtt).toContain('你好，世界');
});
