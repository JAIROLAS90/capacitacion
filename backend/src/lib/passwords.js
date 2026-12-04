import argon2 from 'argon2';
import crypto from 'node:crypto';

// Argon2id con parámetros recomendados por OWASP (m=19 MiB, t=2, p=1).
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = plain => argon2.hash(plain, OPTIONS);

export async function verifyPassword(hash, plain) {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// Hash ficticio para igualar tiempos cuando el usuario no existe (evita enumeración de usuarios).
let dummyHash;
export async function dummyVerify(plain) {
  dummyHash ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(dummyHash, plain);
  return false;
}

const COMMON = ['123456789012', 'password1234', 'contraseña123', 'qwertyuiop12', 'visandes2026', 'capacitacion1'];

/** Política: 12-128 caracteres, letras y números, sin el usuario ni claves comunes. Devuelve el error o null. */
export function passwordPolicyError(pwd, username = '') {
  if (typeof pwd !== 'string' || pwd.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (pwd.length > 128) return 'La contraseña no puede superar 128 caracteres.';
  if (!/[a-záéíóúñ]/i.test(pwd) || !/\d/.test(pwd)) return 'La contraseña debe combinar letras y números.';
  if (!/[A-ZÁÉÍÓÚÑ]/.test(pwd) || !/[a-záéíóúñ]/.test(pwd)) return 'Incluye mayúsculas y minúsculas.';
  if (username && pwd.toLowerCase().includes(username.toLowerCase())) return 'La contraseña no puede contener tu usuario.';
  if (COMMON.some(c => pwd.toLowerCase().includes(c))) return 'La contraseña es demasiado común.';
  return null;
}

/** Contraseña temporal aleatoria (CSPRNG) que cumple la política. */
export function generateTempPassword(length = 14) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '#$%*+-=?@'];
  const all = sets.join('');
  const chars = sets.map(s => s[crypto.randomInt(s.length)]);
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
