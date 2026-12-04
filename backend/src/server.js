import { config } from './config.js';
import { createApp } from './app.js';
import { pool } from './db.js';

const server = createApp().listen(config.port, () => {
  console.log(`API escuchando en http://localhost:${config.port} (${config.isProd ? 'producción' : 'desarrollo'})`);
});

async function shutdown(signal) {
  console.log(`${signal} recibido, cerrando...`);
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
