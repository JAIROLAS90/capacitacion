import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

export function notFoundHandler(_req, res) {
  res.status(404).json({ error: 'Ruta no encontrada' });
}

// Nunca se envían trazas ni mensajes internos de BD al cliente.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Datos inválidos',
      fields: err.issues.map(i => ({ path: i.path.join('.'), message: i.message }))
    });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Contenido demasiado grande' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err?.code === '23505') return res.status(409).json({ error: 'El registro ya existe' });
  if (err?.code === '23503') return res.status(409).json({ error: 'El registro está en uso y no puede modificarse' });

  console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: 'Error interno del servidor' });
}
