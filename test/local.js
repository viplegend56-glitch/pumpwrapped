'use strict';
// Runs the whole site on your own computer with plain Node (no install):
//   HELIUS_API_KEY=your_key node test/local.js      -> http://localhost:3000
// Online this file is not used: GitHub Pages serves the pages and Vercel runs /api.
// It lives in test/ on purpose: a file named server.js at the top of the repository makes
// Vercel run the whole project as one Node server, and every address answers with a 500.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.join(__dirname, '..');
const ROUTES = { '/api/profile': require('../api/profile'), '/api/txs': require('../api/txs'), '/api/tokens': require('../api/tokens'), '/api/health': require('../api/health'), '/api/trades': require('../api/trades'), '/api/sol': require('../api/sol'),
  '/api/config': require('../api/config'), '/api/leaderboard': require('../api/leaderboard'), '/api/rank': require('../api/rank'), '/api/admin': require('../api/admin'), '/api/event': require('../api/event') };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2' };
// Only the page and its assets are served; the server code and settings files are not.
const PAGE_FILES = new Set(['index.html', 'app.js', 'engine.js', 'reader.js', 'fight.js', 'admin.html', 'og.png', 'icon.svg', 'icon.png', 'logo.svg']);

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : null); } catch (_) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = ROUTES[url.pathname];
  if (route) {
    req.query = Object.fromEntries(url.searchParams);
    if (req.method === 'POST') req.body = await readBody(req);
    try { await route(req, res); }
    catch (err) { console.error(err); if (!res.headersSent) { res.statusCode = 500; res.end('{"error":"server"}'); } }
    return;
  }
  const name = url.pathname === '/' ? 'index.html' : url.pathname === '/admin' ? 'admin.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const ext = path.extname(name);
  const allowed = !name.includes('/') && (PAGE_FILES.has(name) || (TYPES[ext] && !['.html', '.js'].includes(ext)));
  if (!allowed) { res.statusCode = 404; return res.end('Not found'); }
  fs.readFile(path.join(ROOT, name), (err, buf) => {
    if (err) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('content-type', TYPES[ext] || 'application/octet-stream');
    res.end(buf);
  });
}).listen(PORT, () => console.log(`Pump Wrapped on http://localhost:${PORT}`));
