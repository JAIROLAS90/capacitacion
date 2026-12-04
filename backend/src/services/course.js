import { query } from '../db.js';
import { notFound } from '../lib/errors.js';

const runner = client => (client ? client.query.bind(client) : query);

/** Curso activo de la plataforma (el diseño admite varios; hoy se usa el primero publicado). */
export async function getCourse(client = null) {
  const { rows } = await runner(client)(
    `SELECT id, slug, title, headline, subtitle, kicker, organization, pass_percentage, max_attempts
       FROM courses WHERE is_published ORDER BY id LIMIT 1`
  );
  if (!rows[0]) throw notFound('No hay un curso publicado');
  return rows[0];
}

export const courseDto = c => ({
  id: c.id,
  slug: c.slug,
  title: c.title,
  headline: c.headline,
  subtitle: c.subtitle,
  kicker: c.kicker,
  organization: c.organization,
  passPercentage: c.pass_percentage,
  maxAttempts: c.max_attempts
});

export async function countActiveQuestions(courseId, client = null) {
  const { rows } = await runner(client)(
    `SELECT count(*)::int AS n FROM quiz_questions q JOIN quiz_games g ON g.id = q.game_id
      WHERE g.course_id = $1 AND q.is_active`,
    [courseId]
  );
  return rows[0].n;
}

export const neededToPass = (total, pct) => Math.ceil((total * pct) / 100 - 1e-9);

/** Último intento vigente (no anulado) de la persona. */
export async function latestAttempt(client, userId, courseId) {
  const { rows } = await runner(client)(
    `SELECT * FROM quiz_attempts WHERE user_id = $1 AND course_id = $2 AND status <> 'VOIDED'
      ORDER BY started_at DESC, id DESC LIMIT 1`,
    [userId, courseId]
  );
  return rows[0] ?? null;
}

/** Secciones que la persona debe volver a revisar tras un intento no aprobado. */
export async function sectionsToReview(client, userId, attemptId) {
  const { rows } = await runner(client)(
    `SELECT DISTINCT s.id, s.position, s.title,
            EXISTS (SELECT 1 FROM section_views v WHERE v.section_id = s.id AND v.user_id = $1) AS viewed
       FROM attempt_answers aa
       JOIN quiz_questions q ON q.id = aa.question_id
       JOIN course_sections s ON s.id = q.review_section_id
      WHERE aa.attempt_id = $2 AND NOT aa.is_correct
      ORDER BY s.position`,
    [userId, attemptId]
  );
  return rows;
}

/**
 * Estado de la evaluación para una persona: intentos usados, si puede iniciar uno nuevo y por qué no.
 * Reglas: hasta max_attempts intentos no anulados; uno en curso a la vez; al aprobar no se rinde más;
 * antes de cada intento deben estar revisadas todas las secciones.
 */
export async function evaluationState(client, userId, course) {
  const run = runner(client);
  const attempt = await latestAttempt(client, userId, course.id);
  const { rows: used } = await run(
    `SELECT count(*)::int AS n FROM quiz_attempts WHERE user_id = $1 AND course_id = $2 AND status <> 'VOIDED'`,
    [userId, course.id]
  );
  const { rows: pending } = await run(
    `SELECT count(*)::int AS n FROM course_sections s
      WHERE s.course_id = $1 AND NOT EXISTS (SELECT 1 FROM section_views v WHERE v.section_id = s.id AND v.user_id = $2)`,
    [course.id, userId]
  );
  const attemptsUsed = used[0].n;
  const passed = attempt?.status === 'FINISHED' && attempt.passed === true;
  let blockedReason = null;
  if (attempt?.status === 'IN_PROGRESS') blockedReason = 'IN_PROGRESS';
  else if (passed) blockedReason = 'PASSED';
  else if (attemptsUsed >= course.max_attempts) blockedReason = 'NO_ATTEMPTS_LEFT';
  else if (pending[0].n > 0) blockedReason = 'SECTIONS_PENDING';
  return {
    attempt,
    attemptsUsed,
    maxAttempts: course.max_attempts,
    attemptsLeft: Math.max(0, course.max_attempts - attemptsUsed),
    pendingSections: pending[0].n,
    canStart: blockedReason === null,
    blockedReason
  };
}
