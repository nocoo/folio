import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { copy, entries, gzipTar, normalize } from './package-utils.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
async function copyServer(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    if (entry.name.startsWith('._') || entry.name === '.DS_Store') continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyServer(from, to);
    else if (entry.isFile() && /\.(mjs|json|py)$/.test(entry.name))
      await copy(from, to);
  }
}
export async function buildRuntime(base = root, { frontend = true } = {}) {
  if (frontend) {
    const out = spawnSync('bun', ['run', 'build'], {
      cwd: base,
      stdio: 'inherit',
    });
    if (out.error) throw out.error;
    if (out.status !== 0)
      throw new Error(`Frontend build failed: ${out.status}`);
  }
  const manifest = JSON.parse(
    await fs.readFile(path.join(base, 'package.json'), 'utf8'),
  );
  if (manifest.type !== 'module' || !manifest.version)
    throw new Error('Invalid runtime manifest');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-runtime-'));
  const stage = path.join(temp, 'runtime');
  const output = path.join(base, 'dist-spk');
  await fs.mkdir(stage, { recursive: true });
  await fs.mkdir(output, { recursive: true });
  try {
    await copyServer(path.join(base, 'server'), path.join(stage, 'server'));
    await copyServer(path.join(base, 'bin'), path.join(stage, 'bin'));
    await copy(path.join(base, 'dist'), path.join(stage, 'dist'));
    await fs.writeFile(
      path.join(stage, 'package.json'),
      JSON.stringify(
        {
          name: manifest.name,
          version: manifest.version,
          private: true,
          type: 'module',
          bin: manifest.bin,
          scripts: { start: manifest.scripts.start },
        },
        null,
        2,
      ) + '\n',
    );
    await normalize(stage);
    await fs.chmod(path.join(stage, 'bin', 'folio.mjs'), 0o755);
    const bundle = path.join(
      output,
      `folio-runtime-${manifest.version}.tar.gz`,
    );
    await gzipTar(bundle, await entries(stage, ''), stage);
    return bundle;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(await buildRuntime());
