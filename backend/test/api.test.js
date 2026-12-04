// Pruebas de integración y de seguridad de la API.
// Requiere una base inicializada (npm run db:init) y las variables DATABASE_URL y JWT_SECRET.
// Uso: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { hashPassword } from '../src/lib/passwords.js';

let server, base;
const suffix = crypto.randomBytes(3).toString('hex');
const ADMIN = { username: `admin_t_${suffix}`, password: 'Inicial-Temporal-2026' };
const NEWPWD = 'Nueva-Clave-Segura-2026';

async function api(path, { method = 'GET', token, body, cookie, xhr = true } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = cookie;
  if (xhr) headers['x-requested-with'] = 'fetch';
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') };
}
const cookieOf = r => r.setCookie?.split(';')[0];

before(async () => {
  await pool.query(
    'INSERT INTO users (username, full_name, role_id, password_hash, must_change_password) VALUES ($1, $2, 1, $3, TRUE)',
    [ADMIN.username, 'Admin de pruebas', await hashPassword(ADMIN.password)]
  );
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await pool.query("DELETE FROM users WHERE username LIKE $1", [`%_t_${suffix}`]);
  server.close();
  await pool.end();
});

let adminToken, userToken, userId, userCookie;

test('rechaza credenciales incorrectas con mensaje genérico', async () => {
  const r = await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.username, password: 'mala' } });
  assert.equal(r.status, 401);
  const r2 = await api('/api/auth/login', { method: 'POST', body: { username: 'no_existe_x', password: 'mala' } });
  assert.equal(r2.status, 401);
  assert.equal(r.body.error, r2.body.error, 'el mensaje no debe revelar si el usuario existe');
});

test('inyección SQL en el login no tiene efecto', async () => {
  const r = await api('/api/auth/login', { method: 'POST', body: { username: "' OR '1'='1' --", password: "' OR '1'='1" } });
  assert.equal(r.status, 401);
});

test('primer inicio: obliga a cambiar la contraseña', async () => {
  const r = await api('/api/auth/login', { method: 'POST', body: ADMIN });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.mustChangePassword, true);
  assert.match(r.setCookie, /HttpOnly/i);
  const blocked = await api('/api/admin/users', { token: r.body.accessToken });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');

  const weak = await api('/api/auth/change-password', { method: 'POST', token: r.body.accessToken, body: { currentPassword: ADMIN.password, newPassword: 'corta1' } });
  assert.equal(weak.status, 400);

  const ok = await api('/api/auth/change-password', { method: 'POST', token: r.body.accessToken, body: { currentPassword: ADMIN.password, newPassword: NEWPWD } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.mustChangePassword, false);
  adminToken = ok.body.accessToken;

  const old = await api('/api/admin/users', { token: r.body.accessToken });
  assert.equal(old.status, 401, 'el token anterior queda revocado');
});

test('JWT manipulado o sin firma es rechazado', async () => {
  const [h, p] = adminToken.split('.');
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.equal((await api('/api/admin/users', { token: `${none}.${p}.` })).status, 401);
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  payload.sub = '999999';
  const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${adminToken.split('.')[2]}`;
  assert.equal((await api('/api/admin/users', { token: forged })).status, 401);
});

test('el administrador crea un colaborador con contraseña temporal', async () => {
  const agencies = await api('/api/admin/agencies', { token: adminToken });
  const r = await api('/api/admin/users', {
    method: 'POST', token: adminToken,
    body: { username: `ana_t_${suffix}`, fullName: 'Ana Pérez', role: 'COLABORADOR', agencyId: agencies.body[0].id }
  });
  assert.equal(r.status, 201);
  assert.ok(r.body.tempPassword.length >= 12);
  userId = r.body.id;

  const dup = await api('/api/admin/users', { method: 'POST', token: adminToken, body: { username: `ana_t_${suffix}`, fullName: 'Otra', role: 'COLABORADOR' } });
  assert.equal(dup.status, 409);

  const login = await api('/api/auth/login', { method: 'POST', body: { username: `ana_t_${suffix}`, password: r.body.tempPassword } });
  const ch = await api('/api/auth/change-password', { method: 'POST', token: login.body.accessToken, body: { currentPassword: r.body.tempPassword, newPassword: NEWPWD } });
  assert.equal(ch.status, 200);
  userToken = ch.body.accessToken;
  userCookie = cookieOf(ch);
});

test('un colaborador no accede a rutas de administración', async () => {
  assert.equal((await api('/api/admin/users', { token: userToken })).status, 403);
  assert.equal((await api('/api/admin/stats', { token: userToken })).status, 403);
  assert.equal((await api('/api/admin/users', {})).status, 401);
});

test('el contenido editado se sanea (XSS)', async () => {
  const content = await api('/api/admin/content', { token: adminToken });
  const s = content.body.sections[0];
  const evil = s.contentHtml + '<script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:alert(3)">x</a><div style="background:url(https://evil.example/x)">y</div>';
  const r = await api(`/api/admin/content/sections/${s.id}`, { method: 'PUT', token: adminToken, body: { title: s.title, contentHtml: evil } });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.body.contentHtml, /<script|onerror|javascript:|url\(/i);
  await api(`/api/admin/content/sections/${s.id}`, { method: 'PUT', token: adminToken, body: { title: s.title, contentHtml: s.contentHtml } });
});

test('evaluación: requiere secciones, una respuesta inmutable por pregunta y emite certificado', async () => {
  const early = await api('/api/evaluation/start', { method: 'POST', token: userToken });
  assert.equal(early.status, 400);

  const course = await api('/api/course', { token: userToken });
  for (const s of course.body.sections) {
    await api(`/api/course/sections/${s.id}/view`, { method: 'POST', token: userToken });
  }
  assert.equal((await api('/api/evaluation/start', { method: 'POST', token: userToken })).status, 201);
  assert.equal((await api('/api/evaluation/start', { method: 'POST', token: userToken })).status, 409);

  const ev = await api('/api/evaluation', { token: userToken });
  const leaks = JSON.stringify(ev.body.games);
  assert.doesNotMatch(leaks, /isCorrect|is_correct/, 'las respuestas correctas no se envían al cliente');

  const admin = await api('/api/admin/content', { token: adminToken });
  const correct = new Map(admin.body.games.flatMap(g => g.questions.map(q => [q.id, q.options.find(o => o.isCorrect).id])));
  const questions = ev.body.games.flatMap(g => g.questions);

  // Opción que no pertenece a la pregunta
  const bad = await api('/api/evaluation/answers', { method: 'POST', token: userToken, body: { questionId: questions[0].id, optionId: questions[1].options[0].id } });
  assert.equal(bad.status, 400);

  let last;
  for (const [i, q] of questions.entries()) {
    const optionId = i === 0 ? q.options.find(o => o.id !== correct.get(q.id)).id : correct.get(q.id);
    last = await api('/api/evaluation/answers', { method: 'POST', token: userToken, body: { questionId: q.id, optionId } });
    assert.equal(last.status, 201);
  }
  const again = await api('/api/evaluation/answers', { method: 'POST', token: userToken, body: { questionId: questions[0].id, optionId: correct.get(questions[0].id) } });
  assert.equal(again.status, 409, 'no se puede cambiar una respuesta');

  assert.equal(last.body.attempt.status, 'FINISHED');
  assert.equal(last.body.attempt.score, questions.length - 1);
  assert.equal(last.body.attempt.passed, true);
  assert.match(last.body.certificateCode, /^[A-Z2-9]{12}$/);

  const cert = await api('/api/certificate', { token: userToken });
  assert.equal(cert.body.fullName, 'Ana Pérez');
  const pub = await api(`/api/public/certificates/${last.body.certificateCode}`);
  assert.equal(pub.body.valid, true);
  assert.equal(pub.body.username, undefined, 'la verificación pública expone el mínimo de datos');
});

test('estadísticas y reinicio de evaluación', async () => {
  const st = await api('/api/admin/stats', { token: adminToken });
  assert.equal(st.status, 200);
  const me = st.body.people.find(p => p.id === userId);
  assert.equal(me.passed, true);
  assert.equal((await api(`/api/admin/users/${userId}/reset-evaluation`, { method: 'POST', token: adminToken })).status, 200);
  const ev = await api('/api/evaluation', { token: userToken });
  assert.equal(ev.body.attempt, null);
});

test('reintentos: al reprobar se reinician las secciones falladas y hay hasta 3 intentos', async () => {
  const admin = await api('/api/admin/content', { token: adminToken });
  const correct = new Map(admin.body.games.flatMap(g => g.questions.map(q => [q.id, q.options.find(o => o.isCorrect).id])));
  const reviewOf = new Map(admin.body.games.flatMap(g => g.questions.map(q => [q.id, q.reviewSectionId])));
  const ev0 = await api('/api/evaluation', { token: userToken });
  const questions = ev0.body.games.flatMap(g => g.questions);
  assert.equal(ev0.body.maxAttempts, 3);
  assert.equal(ev0.body.canStart, true);

  // Reprueba fallando solo el juego 1 (preguntas cuyo repaso está en ciertas secciones).
  const failSet = new Set(ev0.body.games[0].questions.map(q => q.id));
  const expectedReset = new Set([...failSet].map(q => reviewOf.get(q)).filter(Boolean));
  async function takeAttempt(n) {
    assert.equal((await api('/api/evaluation/start', { method: 'POST', token: userToken })).status, 201, `inicio del intento ${n}`);
    let last;
    for (const q of questions) {
      const optionId = failSet.has(q.id) ? q.options.find(o => o.id !== correct.get(q.id)).id : correct.get(q.id);
      last = await api('/api/evaluation/answers', { method: 'POST', token: userToken, body: { questionId: q.id, optionId } });
    }
    return last.body;
  }

  const r1 = await takeAttempt(1);
  assert.equal(r1.attempt.passed, false);
  assert.deepEqual(new Set(r1.resetSections), expectedReset, 'se reinician exactamente las secciones de las preguntas falladas');

  const course = await api('/api/course', { token: userToken });
  const unviewed = course.body.sections.filter(s => !s.viewed);
  assert.deepEqual(new Set(unviewed.map(s => s.id)), expectedReset);
  assert.equal(course.body.sections.length - unviewed.length > 0, true, 'las demás secciones conservan su avance');

  const ev1 = await api('/api/evaluation', { token: userToken });
  assert.equal(ev1.body.attemptsUsed, 1);
  assert.equal(ev1.body.blockedReason, 'SECTIONS_PENDING');
  assert.equal(ev1.body.reviewSections.length, expectedReset.size);
  const blocked = await api('/api/evaluation/start', { method: 'POST', token: userToken });
  assert.equal(blocked.status, 400, 'no puede reintentar sin repasar');

  for (const s of unviewed) await api(`/api/course/sections/${s.id}/view`, { method: 'POST', token: userToken });
  await takeAttempt(2);
  for (const s of (await api('/api/course', { token: userToken })).body.sections.filter(x => !x.viewed)) {
    await api(`/api/course/sections/${s.id}/view`, { method: 'POST', token: userToken });
  }
  await takeAttempt(3);
  for (const s of (await api('/api/course', { token: userToken })).body.sections.filter(x => !x.viewed)) {
    await api(`/api/course/sections/${s.id}/view`, { method: 'POST', token: userToken });
  }

  const ev3 = await api('/api/evaluation', { token: userToken });
  assert.equal(ev3.body.attemptsUsed, 3);
  assert.equal(ev3.body.blockedReason, 'NO_ATTEMPTS_LEFT');
  const fourth = await api('/api/evaluation/start', { method: 'POST', token: userToken });
  assert.equal(fourth.status, 409);
  assert.equal(fourth.body.code, 'NO_ATTEMPTS_LEFT');

  const st = await api('/api/admin/stats', { token: adminToken });
  const me = st.body.people.find(p => p.id === userId);
  assert.equal(me.attemptsUsed, 3);
  assert.equal(me.passed, false);

  // El administrador reinicia los intentos: vuelve a tener 3.
  assert.equal((await api(`/api/admin/users/${userId}/reset-evaluation`, { method: 'POST', token: adminToken })).status, 200);
  const ev4 = await api('/api/evaluation', { token: userToken });
  assert.equal(ev4.body.attemptsUsed, 0);
  assert.equal(ev4.body.canStart, true);
  const detail = await api(`/api/admin/stats/users/${userId}`, { token: adminToken });
  assert.equal(detail.body.history.filter(h => h.status === 'VOIDED').length, 4, 'el historial conserva todos los intentos');
});

test('refresh: exige cabecera anti-CSRF, rota el token y detecta reuso', async () => {
  assert.equal((await api('/api/auth/refresh', { method: 'POST', cookie: userCookie, xhr: false })).status, 403);
  const r1 = await api('/api/auth/refresh', { method: 'POST', cookie: userCookie });
  assert.equal(r1.status, 200);
  const reuse = await api('/api/auth/refresh', { method: 'POST', cookie: userCookie });
  assert.equal(reuse.status, 401);
  const r2 = await api('/api/auth/refresh', { method: 'POST', cookie: cookieOf(r1) });
  assert.equal(r2.status, 401, 'tras detectar reuso se revoca toda la familia');
});

test('desactivar a un usuario revoca su sesión al instante', async () => {
  const login = await api('/api/auth/login', { method: 'POST', body: { username: `ana_t_${suffix}`, password: NEWPWD } });
  assert.equal((await api(`/api/admin/users/${userId}`, { method: 'PATCH', token: adminToken, body: { isActive: false } })).status, 200);
  assert.equal((await api('/api/course', { token: login.body.accessToken })).status, 401);
});

test('bloqueo de cuenta tras 5 intentos fallidos', async () => {
  for (let i = 0; i < 5; i++) await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.username, password: `mala-${i}` } });
  const r = await api('/api/auth/login', { method: 'POST', body: { username: ADMIN.username, password: NEWPWD } });
  assert.equal(r.status, 401);
  assert.equal(r.body.code, 'LOCKED');
});
