import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { runCli } from '../../server/cli/index.mjs';
import { fixturePng } from '../../scripts/icons.mjs';

async function invoke(args) {
  const out = [];
  const err = [];
  const code = await runCli(args, {
    env: { ...process.env },
    stdout: (s) => out.push(s),
    stderr: (s) => err.push(s),
  });
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

test('folio CLI onboards Books, Courses, and Radio libraries and runs books/search/doctor commands', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-learn-cli-'));
  const media = path.join(temp, 'media');
  const books = path.join(temp, 'books');
  const learning = path.join(temp, 'learning');
  const data = path.join(temp, 'data');

  try {
    await fs.mkdir(media, { recursive: true });
    await fs.mkdir(path.join(books, 'History', 'Silk Road Notes'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(books, 'History', 'Silk Road Notes', 'Silk Road Notes.pdf'),
      '%PDF-1.4\n',
    );
    await fs.writeFile(
      path.join(books, 'History', 'Silk Road Notes', 'cover.png'),
      fixturePng(32),
    );

    await fs.mkdir(path.join(learning, 'courses', 'Typography'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(learning, 'courses', 'Typography', '01_Type.mp4'),
      'mp4',
    );
    await fs.writeFile(
      path.join(learning, 'courses', 'Typography', '01_Type.pdf'),
      '%PDF-1.4',
    );

    await fs.mkdir(path.join(learning, 'audio', 'Design Radio', '2025'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(learning, 'audio', 'Design Radio', '2025', '01_Sound.mp3'),
      'mp3',
    );

    const common = ['--data-dir', data, '--media-root', media, '--json'];

    expect(
      (
        await invoke([
          'root',
          'add',
          'books',
          '--name',
          'Books',
          '--path',
          books,
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'add',
          'books',
          '--name',
          'Books',
          '--domain',
          'books',
          '--root',
          'books',
          '--adapter',
          'books',
          '--enabled',
          ...common,
        ])
      ).code,
    ).toBe(0);

    expect(
      (
        await invoke([
          'root',
          'add',
          'learning',
          '--name',
          'Learning',
          '--path',
          learning,
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'add',
          'courses',
          '--name',
          'Courses',
          '--domain',
          'courses',
          '--root',
          'learning',
          '--adapter',
          'courses',
          '--dir',
          'courses',
          '--enabled',
          ...common,
        ])
      ).code,
    ).toBe(0);
    expect(
      (
        await invoke([
          'series',
          'add',
          'radio',
          '--name',
          'Radio',
          '--domain',
          'radio',
          '--root',
          'learning',
          '--adapter',
          'radio',
          '--dir',
          'audio',
          '--enabled',
          ...common,
        ])
      ).code,
    ).toBe(0);

    expect(
      (await invoke(['series', 'disable', 'studio', ...common])).code,
    ).toBe(0);
    expect((await invoke(['scan', ...common])).code).toBe(0);

    const statsRes = await invoke([
      'books',
      'stats',
      '--series',
      'books',
      ...common,
    ]);
    expect(statsRes.code).toBe(0);
    expect(JSON.parse(statsRes.stdout).totalWorks).toBe(1);

    const listRes = await invoke([
      'books',
      'list',
      '--series',
      'books',
      ...common,
    ]);
    expect(listRes.code).toBe(0);
    const listed = JSON.parse(listRes.stdout);
    expect(listed.items.length).toBe(1);
    const bookId = listed.items[0].id;

    expect(
      (await invoke(['like', 'add', 'book', bookId, ...common])).code,
    ).toBe(0);
    const likedList = await invoke(['like', 'list', 'book', ...common]);
    expect(likedList.code).toBe(0);
    expect(JSON.parse(likedList.stdout).items.length).toBe(1);

    const showRes = await invoke(['books', 'show', bookId, ...common]);
    expect(showRes.code).toBe(0);
    expect(JSON.parse(showRes.stdout).book.title).toBe('Silk Road Notes');

    const searchRes = await invoke(['search', 'Silk', ...common]);
    expect(searchRes.code).toBe(0);
    expect(JSON.parse(searchRes.stdout).counts.book).toBe(1);

    const docRes = await invoke(['doctor', ...common]);
    expect(docRes.code).toBe(0);
    expect(JSON.parse(docRes.stdout).ok).toBe(true);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});
