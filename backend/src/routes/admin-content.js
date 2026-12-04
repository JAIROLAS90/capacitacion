import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';
import { sanitizeContent } from '../lib/sanitize.js';
import { courseDto, getCourse } from '../services/course.js';

export const adminContentRouter = Router();
const id = z.coerce.number().int().positive();
const text = (max, min = 1) => z.string().trim().min(min).max(max);
const optionalText = max => z.string().trim().max(max).optional().transform(v => v || null);

/** Todo el contenido editable, incluida la respuesta correcta (solo administradores). */
adminContentRouter.get('/content', async (_req, res, next) => {
  try {
    const course = await getCourse();
    const { rows: sections } = await query(
      `SELECT id, position, title, content_html AS "contentHtml", updated_at AS "updatedAt"
         FROM course_sections WHERE course_id = $1 ORDER BY position`,
      [course.id]
    );
    const { rows: games } = await query(
      `SELECT g.id, g.position, g.title, g.subtitle, g.description, g.layout_row AS "layoutRow", g.quote,
              COALESCE(json_agg(json_build_object(
                'id', q.id, 'position', q.position, 'prompt', q.prompt, 'explanation', q.explanation,
                'reviewSectionId', q.review_section_id,
                'options', (SELECT json_agg(json_build_object('id', o.id, 'text', o.text, 'isCorrect', o.is_correct)
                              ORDER BY o.position) FROM quiz_options o WHERE o.question_id = q.id)
              ) ORDER BY q.position) FILTER (WHERE q.id IS NOT NULL), '[]') AS questions
         FROM quiz_games g
         LEFT JOIN quiz_questions q ON q.game_id = g.id AND q.is_active
        WHERE g.course_id = $1 GROUP BY g.id ORDER BY g.position`,
      [course.id]
    );
    res.json({ course: courseDto(course), sections, games });
  } catch (err) {
    next(err);
  }
});

const courseSchema = z.object({
  title: text(150),
  headline: optionalText(150),
  subtitle: optionalText(200),
  kicker: optionalText(150),
  organization: optionalText(150),
  passPercentage: z.number().int().min(1).max(100),
  maxAttempts: z.number().int().min(1).max(10)
});

adminContentRouter.put('/content/course', async (req, res, next) => {
  try {
    const d = courseSchema.parse(req.body);
    const course = await getCourse();
    await query(
      `UPDATE courses SET title=$2, headline=$3, subtitle=$4, kicker=$5, organization=$6, pass_percentage=$7,
              max_attempts=$8, updated_at=now()
        WHERE id=$1`,
      [course.id, d.title, d.headline, d.subtitle, d.kicker, d.organization, d.passPercentage, d.maxAttempts]
    );
    await audit(req, 'COURSE_UPDATED', 'course', course.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Secciones
const sectionSchema = z.object({ title: text(120), contentHtml: z.string().max(200_000) });

adminContentRouter.post('/content/sections', async (req, res, next) => {
  try {
    const d = sectionSchema.parse(req.body);
    const course = await getCourse();
    const { rows } = await query(
      `INSERT INTO course_sections (course_id, position, title, content_html, updated_by)
       VALUES ($1, (SELECT COALESCE(max(position) + 1, 0) FROM course_sections WHERE course_id = $1), $2, $3, $4)
       RETURNING id, position`,
      [course.id, d.title, sanitizeContent(d.contentHtml), req.user.id]
    );
    await audit(req, 'SECTION_CREATED', 'section', rows[0].id);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

adminContentRouter.put('/content/sections/:id', async (req, res, next) => {
  try {
    const sectionId = id.parse(req.params.id);
    const d = sectionSchema.parse(req.body);
    const clean = sanitizeContent(d.contentHtml);
    const { rowCount } = await query(
      'UPDATE course_sections SET title=$2, content_html=$3, updated_by=$4, updated_at=now() WHERE id=$1',
      [sectionId, d.title, clean, req.user.id]
    );
    if (!rowCount) throw notFound('Sección no encontrada');
    await audit(req, 'SECTION_UPDATED', 'section', sectionId);
    res.json({ ok: true, contentHtml: clean });
  } catch (err) {
    next(err);
  }
});

adminContentRouter.delete('/content/sections/:id', async (req, res, next) => {
  try {
    const sectionId = id.parse(req.params.id);
    await tx(async client => {
      const { rows } = await client.query('DELETE FROM course_sections WHERE id=$1 RETURNING course_id, position', [sectionId]);
      if (!rows[0]) throw notFound('Sección no encontrada');
      await client.query('SET CONSTRAINTS uq_section_position DEFERRED');
      await client.query(
        'UPDATE course_sections SET position = position - 1 WHERE course_id = $1 AND position > $2',
        [rows[0].course_id, rows[0].position]
      );
      await audit(req, 'SECTION_DELETED', 'section', sectionId, null, client);
    });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

adminContentRouter.put('/content/sections-order', async (req, res, next) => {
  try {
    const { ids } = z.object({ ids: z.array(id).min(1).max(200) }).parse(req.body);
    await tx(async client => {
      const course = await getCourse(client);
      const { rows } = await client.query('SELECT id FROM course_sections WHERE course_id = $1', [course.id]);
      const existing = new Set(rows.map(r => r.id));
      if (ids.length !== existing.size || new Set(ids).size !== ids.length || !ids.every(i => existing.has(i))) {
        throw badRequest('El orden debe incluir todas las secciones una sola vez');
      }
      await client.query('SET CONSTRAINTS uq_section_position DEFERRED');
      for (const [pos, sid] of ids.entries()) {
        await client.query('UPDATE course_sections SET position = $2 WHERE id = $1', [sid, pos]);
      }
      await audit(req, 'SECTIONS_REORDERED', 'course', course.id, null, client);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Juegos y preguntas
adminContentRouter.put('/content/games/:id', async (req, res, next) => {
  try {
    const gameId = id.parse(req.params.id);
    const d = z.object({ title: text(120), subtitle: optionalText(150), description: optionalText(500) }).parse(req.body);
    const { rowCount } = await query('UPDATE quiz_games SET title=$2, subtitle=$3, description=$4 WHERE id=$1', [
      gameId, d.title, d.subtitle, d.description
    ]);
    if (!rowCount) throw notFound('Juego no encontrado');
    await audit(req, 'GAME_UPDATED', 'game', gameId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const questionSchema = z
  .object({
    prompt: text(500),
    explanation: text(800),
    reviewSectionId: id.nullable().optional(),
    options: z.array(z.object({ text: text(300), isCorrect: z.boolean() })).min(2).max(6)
  })
  .refine(q => q.options.filter(o => o.isCorrect).length === 1, { message: 'Debe haber exactamente una opción correcta', path: ['options'] });

async function writeOptions(client, questionId, options) {
  const { rows: existing } = await client.query('SELECT id, position FROM quiz_options WHERE question_id = $1 ORDER BY position', [questionId]);
  await client.query('UPDATE quiz_options SET is_correct = FALSE WHERE question_id = $1', [questionId]);
  for (const [pos, o] of options.entries()) {
    if (existing[pos]) {
      await client.query('UPDATE quiz_options SET text=$2, is_correct=$3 WHERE id=$1', [existing[pos].id, o.text, o.isCorrect]);
    } else {
      await client.query('INSERT INTO quiz_options (question_id, position, text, is_correct) VALUES ($1,$2,$3,$4)', [questionId, pos, o.text, o.isCorrect]);
    }
  }
  // Las opciones sobrantes se eliminan si nadie las respondió (si no, FK 23503 => 409).
  for (const extra of existing.slice(options.length)) {
    await client.query('DELETE FROM quiz_options WHERE id = $1', [extra.id]);
  }
}

adminContentRouter.post('/content/games/:id/questions', async (req, res, next) => {
  try {
    const gameId = id.parse(req.params.id);
    const d = questionSchema.parse(req.body);
    const newId = await tx(async client => {
      const { rows } = await client.query(
        `INSERT INTO quiz_questions (game_id, position, prompt, explanation, review_section_id)
         VALUES ($1, (SELECT COALESCE(max(position) + 1, 0) FROM quiz_questions WHERE game_id = $1), $2, $3, $4) RETURNING id`,
        [gameId, d.prompt, d.explanation, d.reviewSectionId ?? null]
      );
      await writeOptions(client, rows[0].id, d.options);
      await audit(req, 'QUESTION_CREATED', 'question', rows[0].id, null, client);
      return rows[0].id;
    });
    res.status(201).json({ id: newId });
  } catch (err) {
    if (err?.code === '23503') return next(notFound('Juego o sección no encontrada'));
    next(err);
  }
});

adminContentRouter.put('/content/questions/:id', async (req, res, next) => {
  try {
    const questionId = id.parse(req.params.id);
    const d = questionSchema.parse(req.body);
    await tx(async client => {
      const { rowCount } = await client.query(
        'UPDATE quiz_questions SET prompt=$2, explanation=$3, review_section_id=$4, updated_at=now() WHERE id=$1 AND is_active',
        [questionId, d.prompt, d.explanation, d.reviewSectionId ?? null]
      );
      if (!rowCount) throw notFound('Pregunta no encontrada');
      await writeOptions(client, questionId, d.options);
      await audit(req, 'QUESTION_UPDATED', 'question', questionId, null, client);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Baja lógica: conserva las respuestas históricas.
adminContentRouter.delete('/content/questions/:id', async (req, res, next) => {
  try {
    const questionId = id.parse(req.params.id);
    const { rowCount } = await query('UPDATE quiz_questions SET is_active = FALSE, updated_at = now() WHERE id = $1 AND is_active', [questionId]);
    if (!rowCount) throw notFound('Pregunta no encontrada');
    await audit(req, 'QUESTION_DELETED', 'question', questionId);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});
