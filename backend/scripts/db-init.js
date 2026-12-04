// Crea el esquema, carga el contenido del curso (si no existe) y el administrador inicial.
// Uso: npm run db:init            (idempotente)
//      npm run db:init -- --reset-content   (reemplaza secciones y preguntas: ¡borra respuestas!)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, tx } from '../src/db.js';
import { sanitizeContent } from '../src/lib/sanitize.js';
import { generateTempPassword, hashPassword } from '../src/lib/passwords.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../database');
const schema = fs.readFileSync(path.join(root, 'schema.sql'), 'utf8');
const content = JSON.parse(fs.readFileSync(path.join(root, 'seed/course-content.json'), 'utf8'));
const resetContent = process.argv.includes('--reset-content');

await pool.query(schema);
console.log('✔ Esquema aplicado');

await tx(async c => {
  for (const name of content.agencies) {
    await c.query('INSERT INTO agencies (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]);
  }

  const k = content.course;
  const { rows } = await c.query(
    `INSERT INTO courses (slug, title, headline, subtitle, kicker, organization, pass_percentage)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id, (xmax = 0) AS inserted`,
    [k.slug, k.title, k.headline, k.subtitle, k.kicker, k.organization, k.passPercentage]
  );
  const courseId = rows[0].id;
  const { rows: cnt } = await c.query('SELECT count(*)::int AS n FROM course_sections WHERE course_id = $1', [courseId]);

  if (cnt[0].n > 0 && !resetContent) {
    console.log('• El curso ya tiene contenido: no se modifica (usa --reset-content para reemplazarlo)');
    return;
  }
  if (resetContent) {
    await c.query(`DELETE FROM quiz_attempts WHERE course_id = $1`, [courseId]);
    await c.query(`DELETE FROM quiz_games WHERE course_id = $1`, [courseId]);
    await c.query(`DELETE FROM course_sections WHERE course_id = $1`, [courseId]);
  }

  const sectionIds = [];
  for (const s of content.sections) {
    const r = await c.query(
      'INSERT INTO course_sections (course_id, position, title, content_html) VALUES ($1,$2,$3,$4) RETURNING id',
      [courseId, s.position, s.title, sanitizeContent(s.contentHtml)]
    );
    sectionIds[s.position] = r.rows[0].id;
  }
  for (const g of content.games) {
    const r = await c.query(
      `INSERT INTO quiz_games (course_id, position, title, subtitle, description, layout_row, quote)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [courseId, g.position, g.title, g.subtitle, g.description, g.layoutRow, g.quote]
    );
    for (const q of g.questions) {
      const qr = await c.query(
        `INSERT INTO quiz_questions (game_id, position, prompt, explanation, review_section_id)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [r.rows[0].id, q.position, q.prompt, q.explanation, sectionIds[q.reviewSection] ?? null]
      );
      for (const [i, text] of q.options.entries()) {
        await c.query('INSERT INTO quiz_options (question_id, position, text, is_correct) VALUES ($1,$2,$3,$4)', [
          qr.rows[0].id, i, text, i === q.correctIndex
        ]);
      }
    }
  }
  console.log(`✔ Contenido cargado: ${content.sections.length} secciones, ${content.games.length} juegos`);
});

const { rows: admins } = await pool.query('SELECT count(*)::int AS n FROM users WHERE role_id = 1');
if (admins[0].n === 0) {
  const username = process.env.INITIAL_ADMIN_USERNAME || 'admin';
  const fullName = process.env.INITIAL_ADMIN_FULLNAME || 'Administrador de la plataforma';
  const temp = generateTempPassword();
  await pool.query(
    `INSERT INTO users (username, full_name, role_id, password_hash, must_change_password) VALUES ($1,$2,1,$3,TRUE)`,
    [username, fullName, await hashPassword(temp)]
  );
  console.log('\n✔ Administrador inicial creado');
  console.log(`  Usuario: ${username}`);
  console.log(`  Contraseña temporal (se muestra UNA sola vez): ${temp}`);
  console.log('  Deberá cambiarla en el primer inicio de sesión.\n');
}

await pool.end();
