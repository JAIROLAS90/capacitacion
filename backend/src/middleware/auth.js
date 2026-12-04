import { verifyAccessToken } from '../lib/tokens.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { query } from '../db.js';

/**
 * Valida el JWT del encabezado Authorization y comprueba en BD que el usuario siga activo
 * y que el token no haya sido invalidado (token_version). Así, desactivar a alguien,
 * cambiarle el rol o la contraseña revoca sus sesiones de inmediato.
 * @param {{allowPasswordChange?: boolean}} opts permite tokens limitados (primer inicio).
 */
export function authenticate({ allowPasswordChange = false } = {}) {
  return async (req, _res, next) => {
    try {
      const header = req.get('authorization') || '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) throw unauthorized();

      let payload;
      try {
        payload = verifyAccessToken(token);
      } catch {
        throw unauthorized('Sesión expirada o inválida', 'TOKEN_INVALID');
      }

      const { rows } = await query(
        `SELECT u.id, u.username, u.full_name, u.is_active, u.token_version, u.must_change_password, r.code AS role
           FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
        [Number(payload.sub)]
      );
      const user = rows[0];
      if (!user || !user.is_active || user.token_version !== payload.tv) {
        throw unauthorized('Sesión expirada o inválida', 'TOKEN_INVALID');
      }
      if (user.must_change_password && !allowPasswordChange) {
        throw forbidden('Debes cambiar tu contraseña antes de continuar', 'PASSWORD_CHANGE_REQUIRED');
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(forbidden());

/** Exige un encabezado personalizado: obliga al preflight CORS y bloquea CSRF en rutas con cookie. */
export function requireXhr(req, _res, next) {
  return req.get('x-requested-with') === 'fetch' ? next() : next(forbidden('Solicitud no permitida'));
}
