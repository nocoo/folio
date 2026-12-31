import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
export function tar(args, cwd) {
  const out = spawnSync('tar', args, {
    cwd,
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    encoding: 'utf8',
  });
  if (out.error) throw out.error;
  if (out.status !== 0) throw new Error(out.stderr);
  return out.stdout;
}
export async function gzipTar(output, members, cwd) {
  const archive = spawnSync('tar', [...tarOptions, '-cf', '-', ...members], {
    cwd,
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (archive.error) throw archive.error;
  if (archive.status !== 0) throw new Error(archive.stderr.toString());
  const compressed = spawnSync('gzip', ['-n', '-9'], {
    input: archive.stdout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (compressed.error) throw compressed.error;
  if (compressed.status !== 0) throw new Error(compressed.stderr.toString());
  await fs.writeFile(output, compressed.stdout);
}
export async function copy(src, dst) {
  await fs.mkdir(path.dirname(dst), { recursive: true });
  await fs.cp(src, dst, { recursive: true });
}
export async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('._') || entry.name === '.DS_Store') continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}
export async function entries(dir, prefix = './') {
  const out = prefix ? ['.'] : [];
  for (const name of (await fs.readdir(dir)).sort()) {
    const file = path.join(dir, name);
    if (name.startsWith('._') || name === '.DS_Store') continue;
    out.push(`${prefix}${name}`);
    if ((await fs.stat(file)).isDirectory()) {
      for (const child of await entries(file, prefix)) {
        if (child === '.') continue;
        out.push(
          `${prefix}${name}/${prefix ? child.slice(prefix.length) : child}`,
        );
      }
    }
  }
  return out.sort();
}
export async function normalize(dir) {
  for (const file of await walk(dir)) {
    await fs.chmod(file, 0o644);
    await fs.utimes(file, 0, 0);
  }
  const dirs = [];
  async function collect(d) {
    dirs.push(d);
    for (const entry of await fs.readdir(d, { withFileTypes: true }))
      if (entry.isDirectory()) await collect(path.join(d, entry.name));
  }
  await collect(dir);
  for (const d of dirs) await fs.utimes(d, 0, 0);
}
export const tarOptions = [
  '--format=ustar',
  '--no-recursion',
  '--owner=0',
  '--group=0',
  '--numeric-owner',
  '--exclude=._*',
  '--exclude=.DS_Store',
];
