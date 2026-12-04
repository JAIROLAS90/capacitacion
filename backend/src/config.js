// Configuración centralizada y validada al arrancar: si falta algo crítico, la API no inicia.
try {
  process.loadEnvFile?.();
} catch {
  /* sin archivo .env: se usan las variables del entorno */
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';

function required(name) {
  const v = env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');

const sameSite = (env.COOKIE_SAMESITE || 'lax').toLowerCase();
if (!['strict', 'lax', 'none'].includes(sameSite)) throw new Error('COOKIE_SAMESITE inválido');
const cookieSecure = env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd;
if (sameSite === 'none' && !cookieSecure) throw new Error('COOKIE_SAMESITE=none exige COOKIE_SECURE=true');

export const config = Object.freeze({
  isProd,
  port: Number(env.PORT) || 3000,
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: env.DATABASE_SSL === 'true',
  jwt: {
    secret: jwtSecret,
    issuer: env.JWT_ISSUER || 'capacitacion-api',
    audience: env.JWT_AUDIENCE || 'capacitacion-web',
    accessMinutes: Number(env.ACCESS_TOKEN_MINUTES) || 15
  },
  refreshDays: Number(env.REFRESH_TOKEN_DAYS) || 7,
  corsOrigins: (env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  cookie: { sameSite, secure: cookieSecure },
  trustProxy: Number(env.TRUST_PROXY) || 0,
  security: {
    maxFailedLogins: 5,
    lockMinutes: 15
  }
});
