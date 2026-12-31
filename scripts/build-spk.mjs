import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { craneIcon, dsmSizes } from './icons.mjs';
import {
  copy,
  entries,
  gzipTar,
  normalize,
  tar,
  tarOptions,
} from './package-utils.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const version = '0.2.1-0001';
const lifecycle = [
  'preinst',
  'postinst',
  'preuninst',
  'postuninst',
  'preupgrade',
  'postupgrade',
  'start-stop-status',
];
export async function buildSpk(base = root) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-spk-'));
  const inner = path.join(temp, 'package');
  const outer = path.join(temp, 'spk');
  await fs.mkdir(path.join(inner, 'ui/images'), { recursive: true });
  await fs.mkdir(outer, { recursive: true });
  const output = path.join(base, 'dist-spk');
  await fs.mkdir(output, { recursive: true });
  try {
    await copy(path.join(base, 'ui/config'), path.join(inner, 'ui/config'));
    for (const size of dsmSizes)
      await fs.writeFile(
        path.join(inner, `ui/images/folio_${size}.png`),
        await craneIcon(size, base),
      );
    await normalize(inner);
    await fs.writeFile(
      path.join(outer, 'PACKAGE_ICON.PNG'),
      await craneIcon(64, base),
    );
    await fs.writeFile(
      path.join(outer, 'PACKAGE_ICON_256.PNG'),
      await craneIcon(256, base),
    );
    await copy(path.join(base, 'conf'), path.join(outer, 'conf'));
    for (const name of lifecycle)
      await copy(
        path.join(base, 'scripts', name),
        path.join(outer, 'scripts', name),
      );
    await normalize(outer);
    for (const name of lifecycle)
      await fs.chmod(path.join(outer, 'scripts', name), 0o755);
    const packageFile = path.join(outer, 'package.tgz');
    await gzipTar(packageFile, await entries(inner), inner);
    const checksum = createHash('md5')
      .update(await fs.readFile(packageFile))
      .digest('hex');
    await fs.writeFile(
      path.join(outer, 'INFO'),
      [
        'package="folio"',
        `version="${version}"`,
        'displayname="Folio"',
        'description="Folio — Visual Archive desktop launcher"',
        'arch="noarch"',
        'os_min_ver="7.0-40000"',
        'dsmuidir="ui"',
        'dsmappname="SYNO.SDS.Folio"',
        `checksum="${checksum}"`,
        'maintainer="Folio"',
        'thirdparty="yes"',
        '',
      ].join('\n'),
    );
    await normalize(outer);
    for (const name of lifecycle)
      await fs.chmod(path.join(outer, 'scripts', name), 0o755);
    const spk = path.join(output, `folio-${version}.spk`);
    tar([...tarOptions, '-cf', spk, ...(await entries(outer, ''))], outer);
    return spk;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(await buildSpk());
