import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { generateTempPassword, hashPassword } from '../lib/passwords.js';
import { getCourse } from '../services/course.js';

export const adminUsersRouter = Router();
const id = z.coerce.number().int().positive();

const ROLE_IDS = { ADMIN: 1, COLABORADOR: 2 };
const roleCode = z.enum(['ADMIN', 'COLABORADOR']);
const username = z.string().trim().regex(/^[a-zA-Z0-9._-]{3,40}$/, 'Usuario: 3-40 caracteres (letras, números, punto, guion)');
const fullName = z.string().trim().min(3).max(120);
const email = z.union([z.literal(''), z.email().max(150)]).optional().transform(v => v || null);

const USER_LIST_SQL = `
  SELECT u.id, u.username, u.full_name AS "fullName", u.email, r.code AS role, u.agency_id AS "agencyId",
         a.name AS agency, u.is_active AS "isActive", u.must_change_password AS "mustChangePassword",
         u.last_login_at AS "lastLoginAt", u.created_at AS "createdAt",
         (u.locked_until IS NOT NULL AND u.locked_until > now()) AS locked
    FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN agencies a ON a.id = u.agency_id`;

async function assertAnotherActiveAdmin(client, userId) {
  const { rows } = await client.query(
    'SELECT count(*)::int AS n FROM users WHERE role_id = 1 AND is_active AND id <> $1',
    [userId]
  );
  if (rows[0].n === 0) throw conflict('Debe existir al menos otro administrador activo', 'LAST_ADMIN');
}

adminUsersRouter.get('/users', async (_req, res, next) => {
  try {
    const { rows } = await query(`${USER_LIST_SQL} ORDER BY u.full_name`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({ username, fullName, email, role: roleCode, agencyId: id.nullable().optional() });

adminUsersRouter.post('/users', async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const tempPassword = generateTempPassword();
    const hash = await hashPassword(tempPassword);
    const { rows } = await query(
      `INSERT INTO users (username, full_name, email, role_id, agency_id, password_hash, must_change_password)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE) RETURNING id`,
      [data.username, data.fullName, data.email, ROLE_IDS[data.role], data.agencyId ?? null, hash]
    );
    await audit(req, 'USER_CREATED', 'user', rows[0].id, { username: data.username, role: data.role });
    // La contraseña temporal se devuelve UNA sola vez; no se almacena en claro.
    res.status(201).json({ id: rows[0].id, tempPassword });
  } catch (err) {
    if (err?.code === '23505') return next(conflict('El usuario o correo ya existe'));
    next(err);
  }
});

const updateSchema = z.object({
  fullName: fullName.optional(),
  email,
  role: roleCode.optional(),
  agencyId: id.nullable().optional(),
  isActive: z.boolean().optional()
});

adminUsersRouter.patch('/users/:id', async (req, res, next) => {
  try {
    const userId = id.parse(req.params.id);
    const data = updateSchema.parse(req.body);
    await tx(async client => {
      const { rows } = await client.query('SELECT id, role_id, is_active FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const current = rows[0];
      if (!current) throw notFound('Usuario no encontrado');
      const demoting = current.role_id === 1 && data.role && data.role !== 'ADMIN';
      const deactivating = current.role_id === 1 && data.isActive === false;
      if (demoting || deactivating) await assertAnotherActiveAdmin(client, userId);
      if (userId === req.user.id && (demoting || data.isActive === false)) {
        throw badRequest('No puedes quitarte el rol de administrador ni desactivarte a ti mismo');
      }
      const roleChanged = data.role && ROLE_IDS[data.role] !== current.role_id;
      const statusChanged = data.isActive !== undefined && data.isActive !== current.is_active;
      await client.query(
        `UPDATE users SET
           full_name = COALESCE($2, full_name),
           email     = CASE WHEN $3::boolean THEN $4 ELSE email END,
           role_id   = COALESCE($5, role_id),
           agency_id = CASE WHEN $6::boolean THEN $7 ELSE agency_id END,
           is_active = COALESCE($8, is_active),
           token_version = token_version + CASE WHEN $9::boolean THEN 1 ELSE 0 END,
           updated_at = now()
         WHERE id = $1`,
        [
          userId, data.fullName ?? null,
          'email' in req.body, data.email ?? null,
          data.role ? ROLE_IDS[data.role] : null,
          'agencyId' in req.body, data.agencyId ?? null,
          data.isActive ?? null,
          Boolean(roleChanged || statusChanged)
        ]
      );
      if (roleChanged || statusChanged) {
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      }
      await audit(req, 'USER_UPDATED', 'user', userId, { fields: Object.keys(data) }, client);
    });
    res.json({ ok: true });
  } catch (err) {
    if (err?.code === '23505') return next(conflict('El correo ya está en uso'));
    next(err);
  }
});

adminUsersRouter.post('/users/:id/reset-password', async (req, res, next) => {
  try {
    const userId = id.parse(req.params.id);
    const tempPassword = generateTempPassword();
    const hash = await hashPassword(tempPassword);
    const { rowCount } = await tx(async client => {
      const r = await client.query(
        `UPDATE users SET password_hash = $2, must_change_password = TRUE, failed_login_attempts = 0,
                locked_until = NULL, token_version = token_version + 1, updated_at = now() WHERE id = $1`,
        [userId, hash]
      );
      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      return r;
    });
    if (!rowCount) throw notFound('Usuario no encontrado');
    await audit(req, 'USER_PASSWORD_RESET', 'user', userId);
    res.json({ tempPassword });
  } catch (err) {
    next(err);
  }
});

/**
 * Anula todos los intentos vigentes (quedan en el historial como VOIDED): la persona recupera
 * el total de intentos permitidos. Útil cuando agotó sus intentos sin aprobar.
 */
adminUsersRouter.post('/users/:id/reset-evaluation', async (req, res, next) => {
  try {
    const userId = id.parse(req.params.id);
    const course = await getCourse();
    const { rowCount } = await query(
      `UPDATE quiz_attempts SET status = 'VOIDED', finished_at = NULL
        WHERE user_id = $1 AND course_id = $2 AND status <> 'VOIDED'`,
      [userId, course.id]
    );
    if (!rowCount) throw notFound('La persona no tiene un intento vigente');
    await audit(req, 'EVALUATION_RESET', 'user', userId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

adminUsersRouter.delete('/users/:id', async (req, res, next) => {
  try {
    const userId = id.parse(req.params.id);
    if (userId === req.user.id) throw badRequest('No puedes eliminar tu propio usuario');
    await tx(async client => {
      const { rows } = await client.query('SELECT role_id, username FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (!rows[0]) throw notFound('Usuario no encontrado');
      if (rows[0].role_id === 1) await assertAnotherActiveAdmin(client, userId);
      await client.query('DELETE FROM users WHERE id = $1', [userId]);
      await audit(req, 'USER_DELETED', 'user', userId, { username: rows[0].username }, client);
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Agencias
adminUsersRouter.get('/agencies', async (_req, res, next) => {
  try {
    const { rows } = await query('SELECT id, name, is_active AS "isActive" FROM agencies ORDER BY name');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

adminUsersRouter.post('/agencies', async (req, res, next) => {
  try {
    const { name } = z.object({ name: z.string().trim().min(2).max(80) }).parse(req.body);
    const { rows } = await query('INSERT INTO agencies (name) VALUES ($1) RETURNING id, name, is_active AS "isActive"', [name]);
    await audit(req, 'AGENCY_CREATED', 'agency', rows[0].id, { name });
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err?.code === '23505') return next(conflict('La agencia ya existe'));
    next(err);
  }
});
