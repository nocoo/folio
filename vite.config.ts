import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const pdfjsRoot = path.join(rootDir, 'node_modules', 'pdfjs-dist');

async function copyStaticTree(srcDir: string, dstDir: string) {
  await fs.mkdir(dstDir, { recursive: true });
  for (const entry of await fs.readdir(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name.endsWith('.map')) continue;
    const from = path.join(srcDir, entry.name);
    const to = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      await copyStaticTree(from, to);
    } else if (entry.isFile()) {
      await fs.copyFile(from, to);
    }
  }
}

function pdfjsOfflineAssetsPlugin(): Plugin {
  let outDir = path.join(rootDir, 'dist');
  return {
    name: 'folio-pdfjs-offline-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      await copyStaticTree(
        path.join(pdfjsRoot, 'cmaps'),
        path.join(outDir, 'pdfjs', 'cmaps'),
      );
      await copyStaticTree(
        path.join(pdfjsRoot, 'standard_fonts'),
        path.join(outDir, 'pdfjs', 'standard_fonts'),
      );
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const match = /^\/pdfjs\/(cmaps|standard_fonts)\/(.+)$/.exec(urlPath);
        if (!match) return next();
        const base = path.join(pdfjsRoot, match[1]);
        const target = path.resolve(base, match[2]);
        if (!target.startsWith(base + path.sep)) return next();
        try {
          const data = await fs.readFile(target);
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.end(data);
        } catch {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [pdfjsOfflineAssetsPlugin()],
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
          warning.message.includes('use client')
        )
          return;
        warn(warning);
      },
    },
  },
});
