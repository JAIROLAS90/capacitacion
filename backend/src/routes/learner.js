import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { certificateCode } from '../lib/tokens.js';
import {
  countActiveQuestions, courseDto, evaluationState, getCourse, neededToPass, sectionsToReview
} from '../services/course.js';

export const learnerRouter = Router();
const id = z.coerce.number().int().positive();

const attemptDto = a =>
  a && { id: a.id, status: a.status, startedAt: a.started_at, finishedAt: a.finished_at, score: a.score, total: a.total, passed: a.passed };

async function certificateFor(attempt) {
  if (!attempt?.passed) return null;
  const { rows } = await query('SELECT code FROM certificates WHERE attempt_id = $1', [attempt.id]);
  return rows[0]?.code ?? null;
}

/** Resumen del curso con el avance del usuario. */
learnerRouter.get('/course', async (req, res, next) => {
  try {
    const course = await getCourse();
    const { rows: sections } = await query(
      `SELECT s.id, s.position, s.title, (v.user_id IS NOT NULL) AS viewed
         FROM course_sections s
         LEFT JOIN section_views v ON v.section_id = s.id AND v.user_id = $2
        WHERE s.course_id = $1 ORDER BY s.position`,
      [course.id, req.user.id]
    );
    const st = await evaluationState(null, req.user.id, course);
    const a = st.attempt;
    res.json({
      course: courseDto(course),
      sections,
      evaluation: {
        status: a?.status ?? 'NOT_STARTED',
        score: a?.score ?? null,
        total: a?.total ?? null,
        passed: a?.passed ?? null,
        certificateCode: await certificateFor(a),
        attemptsUsed: st.attemptsUsed,
        maxAttempts: st.maxAttempts,
        canStart: st.canStart
      }
    });
  } catch (err) {
    next(err);
  }
});

learnerRouter.get('/course/sections/:position', async (req, res, next) => {
  try {
    const position = z.coerce.number().int().min(0).max(999).parse(req.params.position);
    const course = await getCourse();
    const { rows } = await query(
      'SELECT id, position, title, content_html AS "contentHtml" FROM course_sections WHERE course_id = $1 AND position = $2',
      [course.id, position]
    );
    if (!rows[0]) throw notFound('Sección no encontrada');
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

learnerRouter.post('/course/sections/:id/view', async (req, res, next) => {
  try {
    const sectionId = id.parse(req.params.id);
    const course = await getCourse();
    const { rowCount } = await query(
      `INSERT INTO section_views (user_id, section_id)
       SELECT $1, s.id FROM course_sections s WHERE s.id = $2 AND s.course_id = $3
       ON CONFLICT DO NOTHING`,
      [req.user.id, sectionId, course.id]
    );
    res.status(rowCount ? 201 : 200).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- Evaluación
async function answerFeedback(client, attemptId) {
  const { rows } = await client.query(
    `SELECT aa.question_id AS "questionId", aa.option_id AS "optionId", aa.is_correct AS "isCorrect",
            q.explanation, co.id AS "correctOptionId", s.position AS "reviewPosition", s.title AS "reviewTitle"
       FROM attempt_answers aa
       JOIN quiz_questions q ON q.id = aa.question_id
       LEFT JOIN quiz_options co ON co.question_id = q.id AND co.is_correct
       LEFT JOIN course_sections s ON s.id = q.review_section_id
      WHERE aa.attempt_id = $1`,
    [attemptId]
  );
  return rows;
}

/** Preguntas SIN la respuesta correcta + estado de los intentos. La calificación ocurre solo en el servidor. */
learnerRouter.get('/evaluation', async (req, res, next) => {
  try {
    const course = await getCourse();
    const { rows: games } = await query(
      `SELECT g.id, g.position, g.title, g.subtitle, g.description, g.layout_row AS "layoutRow", g.quote,
              COALESCE(json_agg(json_build_object('id', q.id, 'prompt', q.prompt, 'options',
                (SELECT json_agg(json_build_object('id', o.id, 'text', o.text) ORDER BY o.position)
                   FROM quiz_options o WHERE o.question_id = q.id)) ORDER BY q.position)
                FILTER (WHERE q.id IS NOT NULL), '[]') AS questions
         FROM quiz_games g
         LEFT JOIN quiz_questions q ON q.game_id = g.id AND q.is_active
        WHERE g.course_id = $1
        GROUP BY g.id ORDER BY g.position`,
      [course.id]
    );
    const total = games.reduce((n, g) => n + g.questions.length, 0);
    const client = { query };
    const st = await evaluationState(client, req.user.id, course);
    const attempt = st.attempt;
    const failed = attempt?.status === 'FINISHED' && !attempt.passed;
    res.json({
      games,
      total,
      needed: neededToPass(total, course.pass_percentage),
      passPercentage: course.pass_percentage,
      pendingSections: st.pendingSections,
      attempt: attemptDto(attempt),
      answers: attempt ? await answerFeedback(client, attempt.id) : [],
      certificateCode: await certificateFor(attempt),
      attemptsUsed: st.attemptsUsed,
      maxAttempts: st.maxAttempts,
      attemptsLeft: st.attemptsLeft,
      canStart: st.canStart,
      blockedReason: st.blockedReason,
      reviewSections: failed ? await sectionsToReview(client, req.user.id, attempt.id) : []
    });
  } catch (err) {
    next(err);
  }
});

const START_ERRORS = {
  IN_PROGRESS: () => conflict('Ya tienes una evaluación en curso', 'ATTEMPT_IN_PROGRESS'),
  PASSED: () => conflict('Ya aprobaste la evaluación', 'ALREADY_PASSED'),
  NO_ATTEMPTS_LEFT: () => conflict('Agotaste los intentos permitidos. Comunícate con un administrador.', 'NO_ATTEMPTS_LEFT'),
  SECTIONS_PENDING: () => badRequest('Debes revisar todas las secciones antes de la evaluación', 'SECTIONS_PENDING')
};

learnerRouter.post('/evaluation/start', async (req, res, next) => {
  try {
    const result = await tx(async client => {
      // Bloquea la fila del usuario: dos solicitudes simultáneas no pueden crear dos intentos.
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.user.id]);
      const course = await getCourse(client);
      const st = await evaluationState(client, req.user.id, course);
      if (!st.canStart) throw START_ERRORS[st.blockedReason]();
      const { rows } = await client.query(
        'INSERT INTO quiz_attempts (user_id, course_id) VALUES ($1, $2) RETURNING *',
        [req.user.id, course.id]
      );
      await audit(req, 'EVALUATION_STARTED', 'attempt', rows[0].id, { attempt: st.attemptsUsed + 1, of: st.maxAttempts }, client);
      return rows[0];
    });
    res.status(201).json({ attempt: attemptDto(result) });
  } catch (err) {
    next(err);
  }
});

const answerSchema = z.object({ questionId: id, optionId: id });

learnerRouter.post('/evaluation/answers', async (req, res, next) => {
  try {
    const { questionId, optionId } = answerSchema.parse(req.body);
    const result = await tx(async client => {
      const course = await getCourse(client);
      const { rows: att } = await client.query(
        `SELECT * FROM quiz_attempts WHERE user_id = $1 AND course_id = $2 AND status = 'IN_PROGRESS' FOR UPDATE`,
        [req.user.id, course.id]
      );
      const attempt = att[0];
      if (!attempt) throw conflict('No tienes una evaluación en curso', 'NO_ATTEMPT');

      // La opción debe pertenecer a la pregunta, y la pregunta al curso y estar activa.
      const { rows: opt } = await client.query(
        `SELECT o.is_correct FROM quiz_options o
           JOIN quiz_questions q ON q.id = o.question_id
           JOIN quiz_games g ON g.id = q.game_id
          WHERE o.id = $1 AND q.id = $2 AND q.is_active AND g.course_id = $3`,
        [optionId, questionId, course.id]
      );
      if (!opt[0]) throw badRequest('Respuesta no válida');

      const { rowCount } = await client.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, option_id, is_correct)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [attempt.id, questionId, optionId, opt[0].is_correct]
      );
      if (!rowCount) throw conflict('Esta pregunta ya fue respondida', 'ALREADY_ANSWERED');

      const total = await countActiveQuestions(course.id, client);
      const { rows: agg } = await client.query(
        `SELECT count(*)::int AS answered, count(*) FILTER (WHERE aa.is_correct)::int AS correct
           FROM attempt_answers aa JOIN quiz_questions q ON q.id = aa.question_id
          WHERE aa.attempt_id = $1 AND q.is_active`,
        [attempt.id]
      );
      let finished = attempt;
      let code = null;
      let resetSections = [];
      if (agg[0].answered >= total) {
        const passed = agg[0].correct >= neededToPass(total, course.pass_percentage);
        const { rows } = await client.query(
          `UPDATE quiz_attempts SET status = 'FINISHED', finished_at = now(), score = $2, total = $3, passed = $4
            WHERE id = $1 RETURNING *`,
          [attempt.id, agg[0].correct, total, passed]
        );
        finished = rows[0];
        if (passed) {
          code = certificateCode();
          await client.query('INSERT INTO certificates (attempt_id, code) VALUES ($1, $2)', [attempt.id, code]);
        } else {
          // No aprobó: se reinicia el avance de las secciones vinculadas a las preguntas falladas,
          // para que las vuelva a revisar antes del siguiente intento.
          const { rows: reset } = await client.query(
            `DELETE FROM section_views v
              USING (SELECT DISTINCT q.review_section_id AS sid
                       FROM attempt_answers aa JOIN quiz_questions q ON q.id = aa.question_id
                      WHERE aa.attempt_id = $1 AND NOT aa.is_correct AND q.review_section_id IS NOT NULL) r
              WHERE v.user_id = $2 AND v.section_id = r.sid
             RETURNING v.section_id`,
            [attempt.id, req.user.id]
          );
          resetSections = reset.map(r => r.section_id);
        }
        await audit(req, 'EVALUATION_FINISHED', 'attempt', attempt.id,
          { score: agg[0].correct, total, passed, resetSections: resetSections.length }, client);
      }
      const feedback = (await answerFeedback(client, attempt.id)).find(a => a.questionId === questionId);
      return { feedback, attempt: attemptDto(finished), certificateCode: code, resetSections };
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

learnerRouter.get('/certificate', async (req, res, next) => {
  try {
    const course = await getCourse();
    const { rows } = await query(
      `SELECT c.code, c.issued_at AS "issuedAt", a.score, a.total, u.full_name AS "fullName", ag.name AS agency
         FROM certificates c
         JOIN quiz_attempts a ON a.id = c.attempt_id
         JOIN users u ON u.id = a.user_id
         LEFT JOIN agencies ag ON ag.id = u.agency_id
        WHERE a.user_id = $1 AND a.course_id = $2 AND a.status = 'FINISHED' AND a.passed`,
      [req.user.id, course.id]
    );
    if (!rows[0]) throw notFound('Aún no tienes un certificado');
    res.json({ ...rows[0], courseTitle: course.title, courseHeadline: course.headline, organization: course.organization });
  } catch (err) {
    next(err);
  }
});
