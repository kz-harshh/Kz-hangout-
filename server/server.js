'use strict';

const http = require('node:http');
const os = require('node:os');
const { createApp } = require('./app');

const port = Number(process.env.PORT || 4030);
const host = process.env.HOST || '0.0.0.0';

async function main() {
  const app = await createApp({
    dataDir: process.env.KZ_DATA_DIR || undefined,
    uploadDir: process.env.KZ_UPLOAD_DIR || undefined,
  });
  const server = http.createServer(app.handle);
  server.requestTimeout = 0;
  server.headersTimeout = 30_000;

  server.listen(port, host, () => {
    const lan = Object.values(os.networkInterfaces())
      .flat()
      .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
      .map((iface) => iface.address)[0];
    console.log('KZ Hangout running');
    console.log(`  local:   http://localhost:${port}/`);
    if (lan) console.log(`  network: http://${lan}:${port}/`);
    console.log(`  data:    ${app.dataDir}`);
    console.log(`  uploads: ${app.uploadDir}`);
    if (process.env.DATABASE_URL) console.log('  db:      postgres (DATABASE_URL)');
  });

  async function shutdown(signal) {
    console.log(`\n[kzh] ${signal} received, saving...`);
    try { await app.dispose(); } catch { /* ignore */ }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  }

  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });
}

main().catch((err) => {
  console.error('[kzh] failed to start:', err);
  process.exit(1);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (err) => console.error('[kzh] uncaught', err));
process.on('unhandledRejection', (err) => console.error('[kzh] unhandled', err));
