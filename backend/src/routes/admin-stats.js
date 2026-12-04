import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { notFound } from '../lib/errors.js';
import { getCourse } from '../services/course.js';

export const adminStatsRouter = Router();

/** Tablero: resumen general, por agencia, dificultad por pregunta y detalle por persona. */
adminStatsRouter.get('/stats', async (_req, res, next) => {
  try {
    const course = await getCourse();
    const { rows: people } = await query(
      `SELECT u.id, u.username, u.full_name AS "fullName", ag.name AS agency, r.code AS role, u.is_active AS "isActive",
              u.last_login_at AS "lastLoginAt", p.sections_total::int AS "sectionsTotal", p.sections_viewed::int AS "sectionsViewed",
              p.attempts_used::int AS "attemptsUsed", p.max_attempts AS "maxAttempts",
              p.attempt_status AS "attemptStatus", p.score, p.total, p.passed, p.started_at AS "startedAt",
              p.finished_at AS "finishedAt", p.certificate_code AS "certificateCode"
         FROM v_user_progress p
         JOIN users u ON u.id = p.user_id
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN agencies ag ON ag.id = u.agency_id
        WHERE p.course_id = $1 AND r.code = 'COLABORADOR'
        ORDER BY u.full_name`,
      [course.id]
    );

    const active = people.filter(p => p.isActive);
    const finished = active.filter(p => p.attemptStatus === 'FINISHED');
    const passed = finished.filter(p => p.passed);
    const avg = finished.length ? finished.reduce((s, p) => s + p.score / p.total, 0) / finished.length : 0;

    const byAgency = Object.values(
      active.reduce((acc, p) => {
        const k = p.agency || 'Sin agencia';
        acc[k] ??= { agency: k, users: 0, completedSections: 0, finished: 0, passed: 0, scoreSum: 0 };
        const a = acc[k];
        a.users++;
        if (p.sectionsTotal && p.sectionsViewed >= p.sectionsTotal) a.completedSections++;
        if (p.attemptStatus === 'FINISHED') {
          a.finished++;
          a.scoreSum += p.score / p.total;
          if (p.passed) a.passed++;
        }
        return acc;
      }, {})
    ).map(({ scoreSum, ...a }) => ({ ...a, avgScore: a.finished ? Math.round((scoreSum / a.finished) * 100) : null }));

    const { rows: questions } = await query(
      `SELECT q.id, g.position + 1 AS game, q.position + 1 AS number, q.prompt,
              COALESCE(s.answers, 0)::int AS answers, COALESCE(s.wrong, 0)::int AS wrong
         FROM quiz_questions q
         JOIN quiz_games g ON g.id = q.game_id
         LEFT JOIN (SELECT aa.question_id, count(*) AS answers, count(*) FILTER (WHERE NOT aa.is_correct) AS wrong
                      FROM attempt_answers aa JOIN quiz_attempts a ON a.id = aa.attempt_id AND a.status <> 'VOIDED'
                     GROUP BY aa.question_id) s ON s.question_id = q.id
        WHERE g.course_id = $1 AND q.is_active
        ORDER BY g.position, q.position`,
      [course.id]
    );

    res.json({
      summary: {
        users: active.length,
        started: active.filter(p => p.sectionsViewed > 0).length,
        completedSections: active.filter(p => p.sectionsTotal && p.sectionsViewed >= p.sectionsTotal).length,
        inProgressEvaluation: active.filter(p => p.attemptStatus === 'IN_PROGRESS').length,
        finished: finished.length,
        passed: passed.length,
        passRate: finished.length ? Math.round((passed.length / finished.length) * 100) : 0,
        avgScore: Math.round(avg * 100),
        passPercentage: course.pass_percentage,
        maxAttempts: course.max_attempts,
        exhausted: finished.filter(p => !p.passed && p.attemptsUsed >= p.maxAttempts).length
      },
      byAgency,
      questions,
      people
    });
  } catch (err) {
    next(err);
  }
});

/** Respuestas de una persona en su intento vigente. */
adminStatsRouter.get('/stats/users/:id', async (req, res, next) => {
  try {
    const userId = z.coerce.number().int().positive().parse(req.params.id);
    const course = await getCourse();
    const { rows: u } = await query('SELECT id, full_name AS "fullName", username FROM users WHERE id = $1', [userId]);
    if (!u[0]) throw notFound('Usuario no encontrado');
    const { rows: sections } = await query(
      `SELECT s.position, s.title, v.first_viewed_at AS "viewedAt"
         FROM course_sections s LEFT JOIN section_views v ON v.section_id = s.id AND v.user_id = $2
        WHERE s.course_id = $1 ORDER BY s.position`,
      [course.id, userId]
    );
    const { rows: answers } = await query(
      `SELECT g.position + 1 AS game, q.position + 1 AS number, q.prompt, o.text AS answer, aa.is_correct AS "isCorrect", aa.answered_at AS "answeredAt"
         FROM quiz_attempts a
         JOIN attempt_answers aa ON aa.attempt_id = a.id
         JOIN quiz_questions q ON q.id = aa.question_id
         JOIN quiz_games g ON g.id = q.game_id
         JOIN quiz_options o ON o.id = aa.option_id
        WHERE a.id = (SELECT id FROM quiz_attempts WHERE user_id = $1 AND course_id = $2 AND status <> 'VOIDED'
                       ORDER BY started_at DESC, id DESC LIMIT 1)
        ORDER BY g.position, q.position`,
      [userId, course.id]
    );
    const { rows: history } = await query(
      `SELECT status, score, total, passed, started_at AS "startedAt", finished_at AS "finishedAt"
         FROM quiz_attempts WHERE user_id = $1 AND course_id = $2 ORDER BY started_at DESC`,
      [userId, course.id]
    );
    res.json({ user: u[0], sections, answers, history });
  } catch (err) {
    next(err);
  }
});

adminStatsRouter.get('/audit', async (req, res, next) => {
  try {
    const limit = z.coerce.number().int().min(1).max(500).catch(100).parse(req.query.limit);
    const { rows } = await query(
      `SELECT l.id, l.action, l.entity, l.entity_id AS "entityId", l.details, l.ip, l.created_at AS "createdAt",
              u.username AS actor
         FROM audit_log l LEFT JOIN users u ON u.id = l.actor_user_id
        ORDER BY l.created_at DESC LIMIT $1`,
      [limit]
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});
