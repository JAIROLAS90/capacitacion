import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from '../config.js';

const { secret, issuer, audience, accessMinutes } = config.jwt;

/** JWT de acceso, corto y firmado HS256. pwc=true limita el token al cambio de contraseña. */
export function signAccessToken(user) {
  return jwt.sign(
    { role: user.role, tv: user.token_version, pwc: user.must_change_password || undefined },
    secret,
    { algorithm: 'HS256', expiresIn: `${accessMinutes}m`, issuer, audience, subject: String(user.id) }
  );
}

export function verifyAccessToken(token) {
  // Algoritmo fijado explícitamente: evita ataques "alg: none" o confusión de algoritmos.
  return jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
}

export const newRefreshToken = () => crypto.randomBytes(48).toString('base64url');
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

/** Código de certificado legible: 12 caracteres base32 sin ambigüedades. */
export function certificateCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}
