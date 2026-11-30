/**
 * scripts/dev-server.mjs — run the whole thing locally with no dependencies.
 *
 *   npm start        → http://127.0.0.1:8787
 *
 * Serves public/ as static files and routes /api/* through the same handler the
 * Worker uses, so what you test here is what deploys.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize as normalizePath, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, handleApi } from '../src/server.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 8787);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const app = createApp();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req,
      duplex: 'half',
    });

    const api = await handleApi(request, app);
    if (api) {
      const text = await api.text();
      res.writeHead(api.status, Object.fromEntries(api.headers));
      res.end(text);
      return;
    }

    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = normalizePath(join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch (error) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Not found: ${error.message}`);
  }
});

server.listen(PORT, () => {
  console.log(`netraindio → http://127.0.0.1:${PORT}`);
});
