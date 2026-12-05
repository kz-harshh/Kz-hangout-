'use strict';

/* Demo server — Node ka sirf built-in http module.
   Ye wahi cheez hai jo KZ Hangout karta hai, bas 100x chhota:
   static files + JSON API + SSE realtime. Koi npm package nahi.

   Chalane ka tarika:
     node demo/server.js
     phir browser me http://localhost:4050 kholo
*/

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 4050);
const HERE = __dirname;

/* ------------------------------- data ---------------------------------- */

let nextId = 2;
const messages = [
  { id: 'm_1', name: 'KZ', text: 'Pehla message — namaste! 👋', createdAt: Date.now() },
];

/* ------------------------------ helpers -------------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveFile(res, filename) {
  const file = path.join(HERE, filename);
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404');
    return;
  }
  if (!stat.isFile()) {
    res.writeHead(404);
    res.end('404');
    return;
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'content-length': stat.size,
    'cache-control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}

/* -------------------------------- SSE ---------------------------------- */

const clients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}

/* Heartbeat: proxy/browser idle connection 30-60s me kaat deta hai.
   Har 25s me ek comment line bhejte raho taaki connection zinda rahe. */
setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 25_000).unref();

function handleEvents(req, res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no', // nginx buffer na kare
  });
  res.write('retry: 3000\n\n');
  res.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
}

/* ------------------------------- routes -------------------------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/') return serveFile(res, 'index.html');
    if (req.method === 'GET' && pathname === '/app.js') return serveFile(res, 'app.js');

    if (req.method === 'GET' && pathname === '/api/messages') {
      return sendJson(res, 200, { messages });
    }

    if (req.method === 'POST' && pathname === '/api/messages') {
      const body = await readJson(req);
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 20) : '';
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 500) : '';
      if (!text) return sendJson(res, 400, { error: 'Message khali hai.' });

      const message = { id: `m_${nextId++}`, name: name || 'guest', text, createdAt: Date.now() };
      messages.push(message);
      if (messages.length > 200) messages.shift(); // memory cap

      broadcast('message:new', { message }); // baaki sabko bhejo
      return sendJson(res, 201, { message }); // bhejne wale ko confirmation
    }

    if (req.method === 'GET' && pathname === '/api/events') return handleEvents(req, res);

    if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'Route nahi mila.' });
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404');
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || 'Server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`demo chat: http://localhost:${PORT}/`);
});
