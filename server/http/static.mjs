import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { mime } from './media.mjs';

function matches(header, tag) {
  return header?.split(',').some((value) => {
    const token = value.trim();
    return token === '*' || token.replace(/^W\//, '') === tag;
  });
}

export async function sendStatic(
  req,
  res,
  file,
  { html = false, immutable = false } = {},
) {
  const data = await fs.readFile(file);
  const headers = {
    'Content-Type': mime(file),
    'Cache-Control': html
      ? 'no-cache, no-store, must-revalidate'
      : immutable
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
  };
  if (!html)
    headers.ETag = `"${createHash('sha256').update(data).digest('hex')}"`;
  if (!html && matches(req.headers['if-none-match'], headers.ETag)) {
    res.writeHead(304, headers);
    return res.end();
  }
  headers['Content-Length'] = data.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : data);
}
