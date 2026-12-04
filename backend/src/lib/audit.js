import { query } from '../db.js';

/** Registra una acción relevante. Nunca guarda contraseñas ni tokens. Un fallo aquí no rompe la petición. */
export async function audit(req, action, entity = null, entityId = null, details = null, client = null) {
  const sql = `INSERT INTO audit_log (actor_user_id, action, entity, entity_id, details, ip)
               VALUES ($1, $2, $3, $4, $5, $6)`;
  const params = [req.user?.id ?? null, action, entity, entityId == null ? null : String(entityId), details, req.ip?.slice(0, 45) ?? null];
  try {
    await (client ? client.query(sql, params) : query(sql, params));
  } catch (err) {
    console.error('[audit] no se pudo registrar', action, err.message);
  }
}
