'use strict';

const crypto = require('node:crypto');

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randomId(prefix, len = 12) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ID_CHARS[bytes[i] % ID_CHARS.length];
  return (prefix || '') + out;
}

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

const SCRYPT_KEYLEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, key) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${key.toString('hex')}`);
    });
  });
}

function verifyPassword(password, stored) {
  return new Promise((resolve) => {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return resolve(false);
    const salt = parts[1];
    const expected = Buffer.from(parts[2], 'hex');
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, key) => {
      if (err || expected.length !== key.length) return resolve(false);
      resolve(crypto.timingSafeEqual(expected, key));
    });
  });
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx < 0) return;
    const key = part.slice(0, idx).trim();
    if (!key) return;
    let value = part.slice(idx + 1).trim();
    try { value = decodeURIComponent(value); } catch { /* keep raw */ }
    out[key] = value;
  });
  return out;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        reject(new HttpError(413, 'Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

async function readJson(req, limit = 256 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  let data;
  try {
    data = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body.');
  }
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function parseMultipart(buffer, boundary) {
  const parts = [];
  const delimiter = Buffer.from('--' + boundary);
  let index = buffer.indexOf(delimiter);
  if (index === -1) return parts;
  for (;;) {
    index += delimiter.length;
    if (buffer[index] === 0x2d && buffer[index + 1] === 0x2d) break;
    if (buffer[index] === 0x0d && buffer[index + 1] === 0x0a) index += 2;
    const headerEnd = buffer.indexOf('\r\n\r\n', index);
    if (headerEnd === -1) break;
    const rawHeaders = buffer.slice(index, headerEnd).toString('utf8');
    const next = buffer.indexOf(delimiter, headerEnd + 4);
    if (next === -1) break;
    const dataEnd = buffer[next - 2] === 0x0d && buffer[next - 1] === 0x0a ? next - 2 : next;
    const headers = {};
    rawHeaders.split('\r\n').forEach((line) => {
      const colon = line.indexOf(':');
      if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    });
    const disposition = headers['content-disposition'] || '';
    const nameMatch = /name="([^"]*)"/i.exec(disposition);
    const fileMatch = /filename="([^"]*)"/i.exec(disposition);
    parts.push({
      name: nameMatch ? nameMatch[1] : '',
      filename: fileMatch ? fileMatch[1] : '',
      type: headers['content-type'] || '',
      data: buffer.slice(headerEnd + 4, dataEnd),
    });
    index = next;
  }
  return parts;
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function cleanText(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function cleanChannelName(value) {
  // Allow unicode letters/numbers/emoji and common separators (e.g. 💬-𝑮𝑬𝑵𝑬𝑹𝑨𝑳-𝑪𝑯𝑨𝑻).
  // Strip control chars, collapse whitespace, keep it readable.
  const raw = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 48);
  // collapse runs of plain spaces to single space, preserve other unicode (including fancy letters/emoji)
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 48);
}

function safeFileName(name) {
  return String(name || 'file')
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'file';
}

module.exports = {
  randomId,
  randomHex,
  hashPassword,
  verifyPassword,
  parseCookies,
  HttpError,
  readBody,
  readJson,
  parseMultipart,
  sendJson,
  cleanText,
  cleanChannelName,
  safeFileName,
};
