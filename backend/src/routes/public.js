import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { notFound } from '../lib/errors.js';

export const publicRouter = Router();

const verifyLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });

/** Verificación pública de un certificado. Expone el mínimo de datos necesarios. */
publicRouter.get('/certificates/:code', verifyLimiter, async (req, res, next) => {
  try {
    const code = z.string().regex(/^[A-Z2-9]{12}$/).parse(String(req.params.code).toUpperCase());
    const { rows } = await query(
      `SELECT u.full_name AS "fullName", co.title AS "courseTitle", c.issued_at AS "issuedAt"
         FROM certificates c
         JOIN quiz_attempts a ON a.id = c.attempt_id AND a.status = 'FINISHED'
         JOIN users u ON u.id = a.user_id
         JOIN courses co ON co.id = a.course_id
        WHERE c.code = $1`,
      [code]
    );
    if (!rows[0]) throw notFound('Certificado no encontrado');
    res.json({ valid: true, ...rows[0] });
  } catch (err) {
    if (err?.name === 'ZodError') return next(notFound('Certificado no encontrado'));
    next(err);
  }
});
