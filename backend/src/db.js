import pg from 'pg';
import { config } from './config.js';

// Todas las consultas usan parámetros ($1, $2...): nunca se concatenan valores en SQL.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
  max: 10,
  idleTimeoutMillis: 30_000,
  statement_timeout: 10_000
});

export const query = (text, params) => pool.query(text, params);

/** Ejecuta fn dentro de una transacción y hace rollback ante cualquier error. */
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
