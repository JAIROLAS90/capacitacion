import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { query, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { dummyVerify, hashPassword, passwordPolicyError, verifyPassword } from '../lib/passwords.js';
import { newRefreshToken, sha256, signAccessToken } from '../lib/tokens.js';
import { authenticate, requireXhr } from '../middleware/auth.js';

export const authRouter = Router();

const REFRESH_COOKIE = 'cap_rt';
const cookieOptions = () => ({
  httpOnly: true,
  secure: config.cookie.secure,
  sameSite: config.cookie.sameSite,
  path: '/api/auth',
  maxAge: config.refreshDays * 86_400_000
});

// Fuerza bruta: 10 intentos por IP+usuario cada 15 minutos (además del bloqueo de cuenta).
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: req => `${ipKeyGenerator(req.ip)}|${String(req.body?.username || '').toLowerCase().slice(0, 40)}`,
  message: { error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' }
});

const loginSchema = z.object({
  username: z.string().trim().min(3).max(40),
  password: z.string().min(1).max(128)
});

const USER_SQL = `
  SELECT u.id, u.username, u.full_name, u.email, u.password_hash, u.is_active, u.must_change_password,
         u.failed_login_attempts, u.locked_until, u.token_version, r.code AS role, a.name AS agency
    FROM users u
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN agencies a ON a.id = u.agency_id`;

const publicUser = u => ({
  id: u.id,
  username: u.username,
  fullName: u.full_name,
  role: u.role,
  agency: u.agency ?? null,
  mustChangePassword: u.must_change_password
});

async function issueSession(res, user, client, familyId = crypto.randomUUID()) {
  const refresh = newRefreshToken();
  await client.query(
    `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [user.id, familyId, sha256(refresh), config.refreshDays]
  );
  res.cookie(REFRESH_COOKIE, refresh, cookieOptions());
  return { accessToken: signAccessToken(user), user: publicUser(user) };
}

authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password } = loginSchema.parse(req.body);
    const GENERIC = 'Usuario o contraseña incorrectos';
    const { rows } = await query(`${USER_SQL} WHERE u.username = $1`, [username]);
    const user = rows[0];

    if (!user) {
      await dummyVerify(password);
      throw unauthorized(GENERIC, 'BAD_CREDENTIALS');
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await audit(req, 'LOGIN_LOCKED', 'user', user.id);
      throw unauthorized('Cuenta bloqueada temporalmente por intentos fallidos. Intenta más tarde.', 'LOCKED');
    }
    const ok = await verifyPassword(user.password_hash, password);
    if (!ok || !user.is_active) {
      const attempts = user.failed_login_attempts + 1;
      const lock = attempts >= config.security.maxFailedLogins;
      await query(
        `UPDATE users SET failed_login_attempts = $2,
                locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE locked_until END
          WHERE id = $1`,
        [user.id, lock ? 0 : attempts, lock, config.security.lockMinutes]
      );
      await audit(req, lock ? 'LOGIN_FAILED_LOCK' : 'LOGIN_FAILED', 'user', user.id);
      throw unauthorized(GENERIC, 'BAD_CREDENTIALS');
    }

    const session = await tx(async client => {
      await client.query(
        'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1',
        [user.id]
      );
      return issueSession(res, user, client);
    });
    req.user = user;
    await audit(req, 'LOGIN_OK', 'user', user.id);
    res.json(session);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', requireXhr, async (req, res, next) => {
  try {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) throw unauthorized('Sesión expirada', 'NO_SESSION');

    const session = await tx(async client => {
      const { rows } = await client.query(
        `SELECT id, user_id, family_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`,
        [sha256(token)]
      );
      const rt = rows[0];
      if (!rt) throw unauthorized('Sesión expirada', 'NO_SESSION');
      if (rt.revoked_at) {
        // Reuso de un token ya rotado => posible robo: se revoca toda la familia.
        // Se confirma la transacción (no se lanza aquí) para que la revocación persista.
        await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL', [rt.family_id]);
        await audit(req, 'REFRESH_REUSE_DETECTED', 'user', rt.user_id, null, client);
        return null;
      }
      if (new Date(rt.expires_at) <= new Date()) throw unauthorized('Sesión expirada', 'NO_SESSION');

      const { rows: users } = await client.query(`${USER_SQL} WHERE u.id = $1`, [rt.user_id]);
      const user = users[0];
      if (!user || !user.is_active) throw unauthorized('Sesión expirada', 'NO_SESSION');

      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [rt.id]);
      return issueSession(res, user, client, rt.family_id);
    });
    if (!session) throw unauthorized('Sesión expirada', 'NO_SESSION');
    res.json(session);
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
    next(err);
  }
});

authRouter.post('/logout', requireXhr, async (req, res, next) => {
  try {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (token) {
      await query(
        `UPDATE refresh_tokens SET revoked_at = now()
          WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1) AND revoked_at IS NULL`,
        [sha256(token)]
      );
    }
    res.clearCookie(REFRESH_COOKIE, { ...cookieOptions(), maxAge: undefined });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate({ allowPasswordChange: true }), async (req, res, next) => {
  try {
    const { rows } = await query(`${USER_SQL} WHERE u.id = $1`, [req.user.id]);
    res.json({ user: publicUser(rows[0]) });
  } catch (err) {
    next(err);
  }
});

const changeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128)
});

authRouter.post('/change-password', loginLimiter, authenticate({ allowPasswordChange: true }), async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changeSchema.parse(req.body);
    const { rows } = await query(`${USER_SQL} WHERE u.id = $1`, [req.user.id]);
    const user = rows[0];

    if (!(await verifyPassword(user.password_hash, currentPassword))) {
      throw badRequest('La contraseña actual no es correcta', 'BAD_CURRENT');
    }
    const policy = passwordPolicyError(newPassword, user.username);
    if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
    if (await verifyPassword(user.password_hash, newPassword)) {
      throw badRequest('La nueva contraseña debe ser diferente de la actual', 'SAME_PASSWORD');
    }

    const hash = await hashPassword(newPassword);
    const session = await tx(async client => {
      const { rows: upd } = await client.query(
        `UPDATE users SET password_hash = $2, must_change_password = FALSE, password_changed_at = now(),
                token_version = token_version + 1, updated_at = now()
          WHERE id = $1 RETURNING token_version`,
        [user.id, hash]
      );
      // Cierra todas las demás sesiones abiertas.
      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
      await audit(req, 'PASSWORD_CHANGED', 'user', user.id, null, client);
      return issueSession(res, { ...user, must_change_password: false, token_version: upd[0].token_version }, client);
    });
    res.json(session);
  } catch (err) {
    next(err);
  }
});
