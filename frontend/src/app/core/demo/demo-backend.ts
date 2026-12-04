/**
 * BACKEND SIMULADO PARA EL MODO DEMO (GitHub Pages sin servidor).
 * Reproduce el contrato de la API real dentro del navegador usando localStorage.
 * ⚠ NO ES SEGURO: cualquiera puede leer o modificar los datos con las herramientas del navegador.
 * Sirve solo para probar la experiencia. En producción se usa la API Node + PostgreSQL.
 * Este archivo solo se incluye en las configuraciones "demo" (ver fileReplacements en angular.json).
 */
import { HttpErrorResponse, HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { from, mergeMap } from 'rxjs';
import { purify } from '../safe-html.pipe';

const DB_KEY = 'cap_demo_db_v1';
const SESSION_KEY = 'cap_demo_session';
export const DEMO_ADMIN = { username: 'admin', password: 'Admin-Demo-2026' };

interface DUser {
  id: number; username: string; fullName: string; email: string | null; role: 'ADMIN' | 'COLABORADOR';
  agencyId: number | null; salt: string; hash: string; mustChange: boolean; isActive: boolean;
  failed: number; lockedUntil: number | null; tv: number; lastLoginAt: string | null; createdAt: string;
}
interface DB {
  seq: number;
  course: { id: number; slug: string; title: string; headline: string; subtitle: string; kicker: string; organization: string; passPercentage: number; maxAttempts: number };
  agencies: { id: number; name: string; isActive: boolean }[];
  users: DUser[];
  sections: { id: number; position: number; title: string; contentHtml: string; updatedAt: string }[];
  games: { id: number; position: number; title: string; subtitle: string | null; description: string | null; layoutRow: boolean; quote: boolean }[];
  questions: { id: number; gameId: number; position: number; prompt: string; explanation: string; reviewSectionId: number | null; isActive: boolean }[];
  options: { id: number; questionId: number; position: number; text: string; isCorrect: boolean }[];
  views: { userId: number; sectionId: number; at: string }[];
  attempts: { id: number; userId: number; status: 'IN_PROGRESS' | 'FINISHED' | 'VOIDED'; startedAt: string; finishedAt: string | null; score: number | null; total: number | null; passed: boolean | null }[];
  answers: { attemptId: number; questionId: number; optionId: number; isCorrect: boolean; at: string }[];
  certificates: { attemptId: number; code: string; issuedAt: string }[];
  audit: { id: number; actor: string | null; action: string; entity: string | null; entityId: string | null; createdAt: string }[];
}

class Fail extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

// ------------------------------------------------------------------ utilidades
const now = () => new Date().toISOString();
const rand = (n = 24) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();

async function pbkdf2(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 210_000 }, key, 256);
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
}
async function setPassword(u: DUser, pwd: string) {
  u.salt = rand(16);
  u.hash = await pbkdf2(pwd, u.salt);
}
function policy(pwd: string, username: string): string | null {
  if (pwd.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (!/\d/.test(pwd) || !/[A-ZÁÉÍÓÚÑ]/.test(pwd) || !/[a-záéíóúñ]/.test(pwd)) return 'Combina mayúsculas, minúsculas y números.';
  if (pwd.toLowerCase().includes(username.toLowerCase())) return 'La contraseña no puede contener tu usuario.';
  return null;
}
function tempPassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '#$%*+-=?@'];
  const all = sets.join('');
  const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const chars = sets.map(pick);
  while (chars.length < 14) chars.push(pick(all));
  return chars.sort(() => crypto.getRandomValues(new Int8Array(1))[0]).join('');
}
const certCode = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => a[b % a.length]).join('');
};

// ------------------------------------------------------------------ persistencia
let cache: DB | null = null;
function save(db: DB) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}
async function load(): Promise<DB> {
  if (cache) return cache;
  const raw = localStorage.getItem(DB_KEY);
  if (raw) {
    cache = JSON.parse(raw) as DB;
    cache.course.maxAttempts ??= 3; // datos guardados por una versión anterior de la demo
    return cache;
  }

  const seed = await fetch('assets/demo/course-content.json').then(r => r.json());
  let seq = 0;
  const id = () => ++seq;
  const db: DB = {
    seq: 0,
    course: { id: 1, slug: seed.course.slug, title: seed.course.title, headline: seed.course.headline, subtitle: seed.course.subtitle,
      kicker: seed.course.kicker, organization: seed.course.organization, passPercentage: seed.course.passPercentage, maxAttempts: 3 },
    agencies: seed.agencies.map((name: string) => ({ id: id(), name, isActive: true })),
    users: [], sections: [], games: [], questions: [], options: [], views: [], attempts: [], answers: [], certificates: [], audit: []
  };
  const sectionIds: number[] = [];
  for (const s of seed.sections) {
    const sid = id();
    sectionIds[s.position] = sid;
    db.sections.push({ id: sid, position: s.position, title: s.title, contentHtml: purify(s.contentHtml), updatedAt: now() });
  }
  for (const g of seed.games) {
    const gid = id();
    db.games.push({ id: gid, position: g.position, title: g.title, subtitle: g.subtitle, description: g.description, layoutRow: g.layoutRow, quote: g.quote });
    for (const q of g.questions) {
      const qid = id();
      db.questions.push({ id: qid, gameId: gid, position: q.position, prompt: q.prompt, explanation: q.explanation, reviewSectionId: sectionIds[q.reviewSection] ?? null, isActive: true });
      q.options.forEach((text: string, i: number) => db.options.push({ id: id(), questionId: qid, position: i, text, isCorrect: i === q.correctIndex }));
    }
  }
  const admin: DUser = { id: id(), username: DEMO_ADMIN.username, fullName: 'Administrador (demo)', email: null, role: 'ADMIN', agencyId: null,
    salt: '', hash: '', mustChange: true, isActive: true, failed: 0, lockedUntil: null, tv: 0, lastLoginAt: null, createdAt: now() };
  await setPassword(admin, DEMO_ADMIN.password);
  db.users.push(admin);
  db.seq = seq;
  save(db);
  return (cache = db);
}

export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  cache = null;
}

// ------------------------------------------------------------------ sesión
interface DemoSession { token: string; refresh: string; userId: number; tv: number }
const getSession = (): DemoSession | null => JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');

function issue(db: DB, u: DUser) {
  const s: DemoSession = { token: rand(), refresh: rand(), userId: u.id, tv: u.tv };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  return { accessToken: s.token, user: publicUser(db, u) };
}
function publicUser(db: DB, u: DUser) {
  return { id: u.id, username: u.username, fullName: u.fullName, role: u.role, agency: agencyName(db, u.agencyId), mustChangePassword: u.mustChange };
}
const agencyName = (db: DB, idv: number | null) => db.agencies.find(a => a.id === idv)?.name ?? null;

function authUser(db: DB, req: HttpRequest<unknown>, allowPwc = false): DUser {
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  const s = getSession();
  const u = s && s.token === token ? db.users.find(x => x.id === s.userId) : undefined;
  if (!u || !u.isActive || u.tv !== s!.tv) throw new Fail(401, 'Sesión expirada o inválida', 'TOKEN_INVALID');
  if (u.mustChange && !allowPwc) throw new Fail(403, 'Debes cambiar tu contraseña antes de continuar', 'PASSWORD_CHANGE_REQUIRED');
  return u;
}
function admin(db: DB, req: HttpRequest<unknown>) {
  const u = authUser(db, req);
  if (u.role !== 'ADMIN') throw new Fail(403, 'No tienes permiso para esta acción');
  return u;
}
function audit(db: DB, actor: DUser | null, action: string, entity: string | null = null, entityId: unknown = null) {
  db.audit.unshift({ id: ++db.seq, actor: actor?.username ?? null, action, entity, entityId: entityId == null ? null : String(entityId), createdAt: now() });
  db.audit.length = Math.min(db.audit.length, 500);
}

// ------------------------------------------------------------------ dominio
const activeQuestions = (db: DB) => db.questions.filter(q => q.isActive);
const needed = (total: number, pct: number) => Math.ceil((total * pct) / 100 - 1e-9);
const currentAttempt = (db: DB, userId: number) => db.attempts.filter(a => a.userId === userId && a.status !== 'VOIDED').at(-1) ?? null;
const attemptsUsed = (db: DB, userId: number) => db.attempts.filter(a => a.userId === userId && a.status !== 'VOIDED').length;

/** Mismas reglas que la API: hasta maxAttempts, uno en curso, al aprobar no se rinde más, todo revisado antes. */
function evalState(db: DB, userId: number) {
  const attempt = currentAttempt(db, userId);
  const used = attemptsUsed(db, userId);
  const pend = pending(db, userId);
  const max = db.course.maxAttempts;
  let blockedReason: string | null = null;
  if (attempt?.status === 'IN_PROGRESS') blockedReason = 'IN_PROGRESS';
  else if (attempt?.passed) blockedReason = 'PASSED';
  else if (used >= max) blockedReason = 'NO_ATTEMPTS_LEFT';
  else if (pend > 0) blockedReason = 'SECTIONS_PENDING';
  return { attempt, attemptsUsed: used, maxAttempts: max, attemptsLeft: Math.max(0, max - used), pendingSections: pend, canStart: !blockedReason, blockedReason };
}

function reviewSections(db: DB, userId: number, attemptId: number) {
  const ids = new Set(db.answers.filter(a => a.attemptId === attemptId && !a.isCorrect)
    .map(a => db.questions.find(q => q.id === a.questionId)?.reviewSectionId).filter((x): x is number => x != null));
  return sortedSections(db).filter(s => ids.has(s.id))
    .map(s => ({ id: s.id, position: s.position, title: s.title, viewed: db.views.some(v => v.userId === userId && v.sectionId === s.id) }));
}
const sortedSections = (db: DB) => [...db.sections].sort((a, b) => a.position - b.position);
const pending = (db: DB, userId: number) => db.sections.filter(s => !db.views.some(v => v.userId === userId && v.sectionId === s.id)).length;
const attemptDto = (a: DB['attempts'][number] | null) => a && { id: a.id, status: a.status, startedAt: a.startedAt, finishedAt: a.finishedAt, score: a.score, total: a.total, passed: a.passed };

function feedback(db: DB, attemptId: number) {
  return db.answers.filter(a => a.attemptId === attemptId).map(a => {
    const q = db.questions.find(x => x.id === a.questionId)!;
    const s = db.sections.find(x => x.id === q.reviewSectionId);
    return { questionId: a.questionId, optionId: a.optionId, isCorrect: a.isCorrect, explanation: q.explanation,
      correctOptionId: db.options.find(o => o.questionId === q.id && o.isCorrect)!.id, reviewPosition: s?.position ?? null, reviewTitle: s?.title ?? null };
  });
}

function gamesFor(db: DB, withAnswers: boolean) {
  return [...db.games].sort((a, b) => a.position - b.position).map(g => ({
    ...g,
    questions: activeQuestions(db).filter(q => q.gameId === g.id).sort((a, b) => a.position - b.position).map(q => {
      const options = db.options.filter(o => o.questionId === q.id).sort((a, b) => a.position - b.position);
      return withAnswers
        ? { id: q.id, position: q.position, prompt: q.prompt, explanation: q.explanation, reviewSectionId: q.reviewSectionId, options: options.map(o => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })) }
        : { id: q.id, prompt: q.prompt, options: options.map(o => ({ id: o.id, text: o.text })) };
    })
  }));
}

function peopleStats(db: DB) {
  return db.users.filter(u => u.role === 'COLABORADOR').sort((a, b) => a.fullName.localeCompare(b.fullName)).map(u => {
    const a = currentAttempt(db, u.id);
    return { id: u.id, username: u.username, fullName: u.fullName, agency: agencyName(db, u.agencyId), role: u.role, isActive: u.isActive,
      lastLoginAt: u.lastLoginAt, sectionsTotal: db.sections.length, sectionsViewed: db.views.filter(v => v.userId === u.id).length,
      attemptsUsed: attemptsUsed(db, u.id), maxAttempts: db.course.maxAttempts,
      attemptStatus: a?.status ?? null, score: a?.score ?? null, total: a?.total ?? null, passed: a?.passed ?? null,
      startedAt: a?.startedAt ?? null, finishedAt: a?.finishedAt ?? null, certificateCode: db.certificates.find(c => c.attemptId === a?.id)?.code ?? null };
  });
}

// ------------------------------------------------------------------ enrutador
type Body = Record<string, any>;
async function handle(req: HttpRequest<unknown>, path: string): Promise<unknown> {
  const db = await load();
  const m = req.method;
  const b = (req.body ?? {}) as Body;
  let p: RegExpMatchArray | null;
  const num = (v: string) => Number(v);

  // ---- autenticación
  if (m === 'POST' && path === '/auth/login') {
    const u = db.users.find(x => x.username.toLowerCase() === String(b['username'] || '').trim().toLowerCase());
    const generic = new Fail(401, 'Usuario o contraseña incorrectos', 'BAD_CREDENTIALS');
    if (!u) throw generic;
    if (u.lockedUntil && u.lockedUntil > Date.now()) throw new Fail(401, 'Cuenta bloqueada temporalmente por intentos fallidos. Intenta más tarde.', 'LOCKED');
    if ((await pbkdf2(String(b['password'] || ''), u.salt)) !== u.hash || !u.isActive) {
      u.failed++;
      if (u.failed >= 5) { u.failed = 0; u.lockedUntil = Date.now() + 15 * 60_000; }
      audit(db, u, 'LOGIN_FAILED', 'user', u.id);
      save(db);
      throw generic;
    }
    u.failed = 0; u.lockedUntil = null; u.lastLoginAt = now();
    audit(db, u, 'LOGIN_OK', 'user', u.id);
    save(db);
    return issue(db, u);
  }
  if (m === 'POST' && path === '/auth/refresh') {
    const s = getSession();
    const u = s && db.users.find(x => x.id === s.userId);
    if (!u || !u.isActive || u.tv !== s!.tv) throw new Fail(401, 'Sesión expirada', 'NO_SESSION');
    return issue(db, u);
  }
  if (m === 'POST' && path === '/auth/logout') { sessionStorage.removeItem(SESSION_KEY); return null; }
  if (m === 'GET' && path === '/auth/me') return { user: publicUser(db, authUser(db, req, true)) };
  if (m === 'POST' && path === '/auth/change-password') {
    const u = authUser(db, req, true);
    if ((await pbkdf2(String(b['currentPassword'] || ''), u.salt)) !== u.hash) throw new Fail(400, 'La contraseña actual no es correcta');
    const err = policy(String(b['newPassword'] || ''), u.username);
    if (err) throw new Fail(400, err);
    if ((await pbkdf2(b['newPassword'], u.salt)) === u.hash) throw new Fail(400, 'La nueva contraseña debe ser diferente de la actual');
    await setPassword(u, b['newPassword']);
    u.mustChange = false; u.tv++;
    audit(db, u, 'PASSWORD_CHANGED', 'user', u.id);
    save(db);
    return issue(db, u);
  }

  // ---- público
  if (m === 'GET' && (p = path.match(/^\/public\/certificates\/([A-Za-z0-9]+)$/))) {
    const c = db.certificates.find(x => x.code === p![1].toUpperCase());
    const a = c && db.attempts.find(x => x.id === c.attemptId && x.status === 'FINISHED');
    if (!c || !a) throw new Fail(404, 'Certificado no encontrado');
    return { valid: true, fullName: db.users.find(u => u.id === a.userId)?.fullName, courseTitle: db.course.title, issuedAt: c.issuedAt };
  }

  // ---- colaborador
  if (m === 'GET' && path === '/course') {
    const u = authUser(db, req);
    const st = evalState(db, u.id);
    const a = st.attempt;
    return {
      course: db.course,
      sections: sortedSections(db).map(s => ({ id: s.id, position: s.position, title: s.title, viewed: db.views.some(v => v.userId === u.id && v.sectionId === s.id) })),
      evaluation: { status: a?.status ?? 'NOT_STARTED', score: a?.score ?? null, total: a?.total ?? null, passed: a?.passed ?? null,
        certificateCode: db.certificates.find(c => c.attemptId === a?.id)?.code ?? null,
        attemptsUsed: st.attemptsUsed, maxAttempts: st.maxAttempts, canStart: st.canStart }
    };
  }
  if (m === 'GET' && (p = path.match(/^\/course\/sections\/(\d+)$/))) {
    authUser(db, req);
    const s = db.sections.find(x => x.position === num(p![1]));
    if (!s) throw new Fail(404, 'Sección no encontrada');
    return { id: s.id, position: s.position, title: s.title, contentHtml: s.contentHtml };
  }
  if (m === 'POST' && (p = path.match(/^\/course\/sections\/(\d+)\/view$/))) {
    const u = authUser(db, req);
    const sid = num(p[1]);
    if (db.sections.some(s => s.id === sid) && !db.views.some(v => v.userId === u.id && v.sectionId === sid)) {
      db.views.push({ userId: u.id, sectionId: sid, at: now() });
      save(db);
    }
    return { ok: true };
  }
  if (m === 'GET' && path === '/evaluation') {
    const u = authUser(db, req);
    const st = evalState(db, u.id);
    const a = st.attempt;
    const total = activeQuestions(db).length;
    return { games: gamesFor(db, false), total, needed: needed(total, db.course.passPercentage), passPercentage: db.course.passPercentage,
      pendingSections: st.pendingSections, attempt: attemptDto(a), answers: a ? feedback(db, a.id) : [],
      certificateCode: db.certificates.find(c => c.attemptId === a?.id)?.code ?? null,
      attemptsUsed: st.attemptsUsed, maxAttempts: st.maxAttempts, attemptsLeft: st.attemptsLeft, canStart: st.canStart, blockedReason: st.blockedReason,
      reviewSections: a?.status === 'FINISHED' && !a.passed ? reviewSections(db, u.id, a.id) : [] };
  }
  if (m === 'POST' && path === '/evaluation/start') {
    const u = authUser(db, req);
    const st = evalState(db, u.id);
    if (st.blockedReason === 'SECTIONS_PENDING') throw new Fail(400, 'Debes revisar todas las secciones antes de la evaluación');
    if (st.blockedReason === 'NO_ATTEMPTS_LEFT') throw new Fail(409, 'Agotaste los intentos permitidos. Comunícate con un administrador.');
    if (st.blockedReason) throw new Fail(409, st.blockedReason === 'PASSED' ? 'Ya aprobaste la evaluación' : 'Ya tienes una evaluación en curso');
    const a = { id: ++db.seq, userId: u.id, status: 'IN_PROGRESS' as const, startedAt: now(), finishedAt: null, score: null, total: null, passed: null };
    db.attempts.push(a);
    audit(db, u, 'EVALUATION_STARTED', 'attempt', a.id);
    save(db);
    return { attempt: attemptDto(a) };
  }
  if (m === 'POST' && path === '/evaluation/answers') {
    const u = authUser(db, req);
    const a = db.attempts.find(x => x.userId === u.id && x.status === 'IN_PROGRESS');
    if (!a) throw new Fail(409, 'No tienes una evaluación en curso');
    const q = db.questions.find(x => x.id === b['questionId'] && x.isActive);
    const o = db.options.find(x => x.id === b['optionId'] && x.questionId === q?.id);
    if (!q || !o) throw new Fail(400, 'Respuesta no válida');
    if (db.answers.some(x => x.attemptId === a.id && x.questionId === q.id)) throw new Fail(409, 'Esta pregunta ya fue respondida');
    db.answers.push({ attemptId: a.id, questionId: q.id, optionId: o.id, isCorrect: o.isCorrect, at: now() });
    const total = activeQuestions(db).length;
    const mine = db.answers.filter(x => x.attemptId === a.id && activeQuestions(db).some(q2 => q2.id === x.questionId));
    let code: string | null = null;
    let resetSections: number[] = [];
    if (mine.length >= total) {
      a.status = 'FINISHED'; a.finishedAt = now(); a.total = total; a.score = mine.filter(x => x.isCorrect).length;
      a.passed = a.score >= needed(total, db.course.passPercentage);
      if (a.passed) {
        code = certCode();
        db.certificates.push({ attemptId: a.id, code, issuedAt: now() });
      } else {
        // Reinicia el avance de las secciones de las preguntas falladas.
        resetSections = reviewSections(db, u.id, a.id).map(s => s.id);
        db.views = db.views.filter(v => !(v.userId === u.id && resetSections.includes(v.sectionId)));
      }
      audit(db, u, 'EVALUATION_FINISHED', 'attempt', a.id);
    }
    save(db);
    return { feedback: feedback(db, a.id).find(f => f.questionId === q.id), attempt: attemptDto(a), certificateCode: code, resetSections };
  }
  if (m === 'GET' && path === '/certificate') {
    const u = authUser(db, req);
    const a = currentAttempt(db, u.id);
    const c = db.certificates.find(x => x.attemptId === a?.id);
    if (!a || !c) throw new Fail(404, 'Aún no tienes un certificado');
    return { code: c.code, issuedAt: c.issuedAt, score: a.score, total: a.total, fullName: u.fullName, agency: agencyName(db, u.agencyId),
      courseTitle: db.course.title, courseHeadline: db.course.headline, organization: db.course.organization };
  }

  // ---- administración (todas exigen rol ADMIN)
  if (!path.startsWith('/admin/')) throw new Fail(404, 'Ruta no encontrada');
  const me = admin(db, req);
  const done = (action: string, entity: string, eid: unknown, result: unknown = { ok: true }) => {
    audit(db, me, action, entity, eid);
    save(db);
    return result;
  };
  const findUser = (idv: number) => {
    const u = db.users.find(x => x.id === idv);
    if (!u) throw new Fail(404, 'Usuario no encontrado');
    return u;
  };
  const otherAdmins = (idv: number) => db.users.some(x => x.role === 'ADMIN' && x.isActive && x.id !== idv);

  if (m === 'GET' && path === '/admin/users') {
    return [...db.users].sort((a, b2) => a.fullName.localeCompare(b2.fullName)).map(u => ({
      id: u.id, username: u.username, fullName: u.fullName, email: u.email, role: u.role, agencyId: u.agencyId, agency: agencyName(db, u.agencyId),
      isActive: u.isActive, mustChangePassword: u.mustChange, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt, locked: !!u.lockedUntil && u.lockedUntil > Date.now()
    }));
  }
  if (m === 'POST' && path === '/admin/users') {
    const username = String(b['username'] || '').trim();
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) throw new Fail(400, 'Usuario: 3-40 caracteres (letras, números, punto, guion)');
    if (String(b['fullName'] || '').trim().length < 3) throw new Fail(400, 'Nombre demasiado corto');
    if (db.users.some(x => x.username.toLowerCase() === username.toLowerCase())) throw new Fail(409, 'El usuario o correo ya existe');
    const temp = tempPassword();
    const u: DUser = { id: ++db.seq, username, fullName: String(b['fullName']).trim(), email: b['email'] || null, role: b['role'] === 'ADMIN' ? 'ADMIN' : 'COLABORADOR',
      agencyId: b['agencyId'] ?? null, salt: '', hash: '', mustChange: true, isActive: true, failed: 0, lockedUntil: null, tv: 0, lastLoginAt: null, createdAt: now() };
    await setPassword(u, temp);
    db.users.push(u);
    return done('USER_CREATED', 'user', u.id, { id: u.id, tempPassword: temp });
  }
  if ((p = path.match(/^\/admin\/users\/(\d+)$/))) {
    const u = findUser(num(p[1]));
    if (m === 'PATCH') {
      const demoting = u.role === 'ADMIN' && b['role'] && b['role'] !== 'ADMIN';
      const deact = u.role === 'ADMIN' && b['isActive'] === false;
      if ((demoting || deact) && !otherAdmins(u.id)) throw new Fail(409, 'Debe existir al menos otro administrador activo');
      if (u.id === me.id && (demoting || b['isActive'] === false)) throw new Fail(400, 'No puedes quitarte el rol de administrador ni desactivarte a ti mismo');
      if ((b['role'] && b['role'] !== u.role) || (b['isActive'] !== undefined && b['isActive'] !== u.isActive)) u.tv++;
      if (b['fullName']) u.fullName = String(b['fullName']).trim();
      if ('email' in b) u.email = b['email'] || null;
      if (b['role']) u.role = b['role'];
      if ('agencyId' in b) u.agencyId = b['agencyId'];
      if (b['isActive'] !== undefined) u.isActive = !!b['isActive'];
      return done('USER_UPDATED', 'user', u.id);
    }
    if (m === 'DELETE') {
      if (u.id === me.id) throw new Fail(400, 'No puedes eliminar tu propio usuario');
      if (u.role === 'ADMIN' && !otherAdmins(u.id)) throw new Fail(409, 'Debe existir al menos otro administrador activo');
      const attemptIds = db.attempts.filter(a => a.userId === u.id).map(a => a.id);
      db.users = db.users.filter(x => x.id !== u.id);
      db.views = db.views.filter(v => v.userId !== u.id);
      db.attempts = db.attempts.filter(a => a.userId !== u.id);
      db.answers = db.answers.filter(a => !attemptIds.includes(a.attemptId));
      db.certificates = db.certificates.filter(c => !attemptIds.includes(c.attemptId));
      return done('USER_DELETED', 'user', u.id, null);
    }
  }
  if (m === 'POST' && (p = path.match(/^\/admin\/users\/(\d+)\/reset-password$/))) {
    const u = findUser(num(p[1]));
    const temp = tempPassword();
    await setPassword(u, temp);
    u.mustChange = true; u.tv++; u.failed = 0; u.lockedUntil = null;
    return done('USER_PASSWORD_RESET', 'user', u.id, { tempPassword: temp });
  }
  if (m === 'POST' && (p = path.match(/^\/admin\/users\/(\d+)\/reset-evaluation$/))) {
    const active = db.attempts.filter(x => x.userId === num(p![1]) && x.status !== 'VOIDED');
    if (!active.length) throw new Fail(404, 'La persona no tiene un intento vigente');
    active.forEach(x => { x.status = 'VOIDED'; x.finishedAt = null; });
    return done('EVALUATION_RESET', 'user', p[1]);
  }
  if (m === 'GET' && path === '/admin/agencies') return [...db.agencies].sort((a, b2) => a.name.localeCompare(b2.name));
  if (m === 'POST' && path === '/admin/agencies') {
    const name = String(b['name'] || '').trim();
    if (name.length < 2) throw new Fail(400, 'Nombre inválido');
    if (db.agencies.some(a => a.name.toLowerCase() === name.toLowerCase())) throw new Fail(409, 'La agencia ya existe');
    const ag = { id: ++db.seq, name, isActive: true };
    db.agencies.push(ag);
    return done('AGENCY_CREATED', 'agency', ag.id, ag);
  }

  // contenido
  if (m === 'GET' && path === '/admin/content') return { course: db.course, sections: sortedSections(db), games: gamesFor(db, true) };
  if (m === 'PUT' && path === '/admin/content/course') {
    Object.assign(db.course, { title: b['title'], headline: b['headline'], subtitle: b['subtitle'], kicker: b['kicker'], organization: b['organization'],
      passPercentage: Math.max(1, Math.min(100, Number(b['passPercentage']) || 80)),
      maxAttempts: Math.max(1, Math.min(10, Number(b['maxAttempts']) || 3)) });
    return done('COURSE_UPDATED', 'course', 1);
  }
  if (m === 'POST' && path === '/admin/content/sections') {
    const s = { id: ++db.seq, position: db.sections.length, title: String(b['title'] || 'Nueva sección'), contentHtml: purify(String(b['contentHtml'] || '')), updatedAt: now() };
    db.sections.push(s);
    return done('SECTION_CREATED', 'section', s.id, { id: s.id, position: s.position });
  }
  if (m === 'PUT' && path === '/admin/content/sections-order') {
    const ids: number[] = b['ids'] || [];
    if (ids.length !== db.sections.length) throw new Fail(400, 'El orden debe incluir todas las secciones una sola vez');
    ids.forEach((sid, i) => { const s = db.sections.find(x => x.id === sid); if (s) s.position = i; });
    return done('SECTIONS_REORDERED', 'course', 1);
  }
  if ((p = path.match(/^\/admin\/content\/sections\/(\d+)$/))) {
    const s = db.sections.find(x => x.id === num(p![1]));
    if (!s) throw new Fail(404, 'Sección no encontrada');
    if (m === 'PUT') {
      s.title = String(b['title'] || s.title); s.contentHtml = purify(String(b['contentHtml'] || '')); s.updatedAt = now();
      return done('SECTION_UPDATED', 'section', s.id, { ok: true, contentHtml: s.contentHtml });
    }
    if (m === 'DELETE') {
      db.sections = db.sections.filter(x => x.id !== s.id);
      db.sections.filter(x => x.position > s.position).forEach(x => x.position--);
      db.views = db.views.filter(v => v.sectionId !== s.id);
      db.questions.filter(q => q.reviewSectionId === s.id).forEach(q => (q.reviewSectionId = null));
      return done('SECTION_DELETED', 'section', s.id, null);
    }
  }
  if (m === 'PUT' && (p = path.match(/^\/admin\/content\/games\/(\d+)$/))) {
    const g = db.games.find(x => x.id === num(p![1]));
    if (!g) throw new Fail(404, 'Juego no encontrado');
    Object.assign(g, { title: b['title'], subtitle: b['subtitle'], description: b['description'] });
    return done('GAME_UPDATED', 'game', g.id);
  }
  const validateQ = () => {
    const opts: { text: string; isCorrect: boolean }[] = b['options'] || [];
    if (!b['prompt'] || !b['explanation'] || opts.length < 2 || opts.length > 6 || opts.filter(o => o.isCorrect).length !== 1 || opts.some(o => !o.text?.trim())) {
      throw new Fail(400, 'Completa el enunciado, la explicación y entre 2 y 6 opciones con exactamente una correcta');
    }
    return opts;
  };
  const writeOptions = (qid: number, opts: { text: string; isCorrect: boolean }[]) => {
    const existing = db.options.filter(o => o.questionId === qid).sort((a, b2) => a.position - b2.position);
    opts.forEach((o, i) => existing[i] ? Object.assign(existing[i], { text: o.text, isCorrect: o.isCorrect })
      : db.options.push({ id: ++db.seq, questionId: qid, position: i, text: o.text, isCorrect: o.isCorrect }));
    const extra = existing.slice(opts.length).map(o => o.id);
    if (extra.some(oid => db.answers.some(a => a.optionId === oid))) throw new Fail(409, 'El registro está en uso y no puede modificarse');
    db.options = db.options.filter(o => !extra.includes(o.id));
  };
  if (m === 'POST' && (p = path.match(/^\/admin\/content\/games\/(\d+)\/questions$/))) {
    const gid = num(p[1]);
    const opts = validateQ();
    const q = { id: ++db.seq, gameId: gid, position: db.questions.filter(x => x.gameId === gid).length, prompt: b['prompt'], explanation: b['explanation'], reviewSectionId: b['reviewSectionId'] ?? null, isActive: true };
    db.questions.push(q);
    writeOptions(q.id, opts);
    return done('QUESTION_CREATED', 'question', q.id, { id: q.id });
  }
  if ((p = path.match(/^\/admin\/content\/questions\/(\d+)$/))) {
    const q = db.questions.find(x => x.id === num(p![1]) && x.isActive);
    if (!q) throw new Fail(404, 'Pregunta no encontrada');
    if (m === 'PUT') {
      const opts = validateQ();
      Object.assign(q, { prompt: b['prompt'], explanation: b['explanation'], reviewSectionId: b['reviewSectionId'] ?? null });
      writeOptions(q.id, opts);
      return done('QUESTION_UPDATED', 'question', q.id);
    }
    if (m === 'DELETE') { q.isActive = false; return done('QUESTION_DELETED', 'question', q.id, null); }
  }

  // estadísticas
  if (m === 'GET' && path === '/admin/stats') {
    const people = peopleStats(db);
    const active = people.filter(x => x.isActive);
    const finished = active.filter(x => x.attemptStatus === 'FINISHED');
    const passed = finished.filter(x => x.passed);
    const avg = finished.length ? finished.reduce((s, x) => s + x.score! / x.total!, 0) / finished.length : 0;
    const agencies = new Map<string, { agency: string; users: number; completedSections: number; finished: number; passed: number; sum: number }>();
    for (const x of active) {
      const k = x.agency || 'Sin agencia';
      const a = agencies.get(k) ?? { agency: k, users: 0, completedSections: 0, finished: 0, passed: 0, sum: 0 };
      a.users++;
      if (x.sectionsViewed >= x.sectionsTotal) a.completedSections++;
      if (x.attemptStatus === 'FINISHED') { a.finished++; a.sum += x.score! / x.total!; if (x.passed) a.passed++; }
      agencies.set(k, a);
    }
    const valid = new Set(db.attempts.filter(a => a.status !== 'VOIDED').map(a => a.id));
    return {
      summary: { users: active.length, started: active.filter(x => x.sectionsViewed > 0).length, completedSections: active.filter(x => x.sectionsViewed >= x.sectionsTotal).length,
        inProgressEvaluation: active.filter(x => x.attemptStatus === 'IN_PROGRESS').length, finished: finished.length, passed: passed.length,
        passRate: finished.length ? Math.round((passed.length / finished.length) * 100) : 0, avgScore: Math.round(avg * 100), passPercentage: db.course.passPercentage,
        maxAttempts: db.course.maxAttempts, exhausted: finished.filter(x => !x.passed && x.attemptsUsed >= x.maxAttempts).length },
      byAgency: [...agencies.values()].map(({ sum, ...a }) => ({ ...a, avgScore: a.finished ? Math.round((sum / a.finished) * 100) : null })),
      questions: gamesFor(db, true).flatMap(g => g.questions.map((q, i) => {
        const ans = db.answers.filter(a => a.questionId === q.id && valid.has(a.attemptId));
        return { id: q.id, game: g.position + 1, number: i + 1, prompt: q.prompt, answers: ans.length, wrong: ans.filter(a => !a.isCorrect).length };
      })),
      people
    };
  }
  if (m === 'GET' && (p = path.match(/^\/admin\/stats\/users\/(\d+)$/))) {
    const u = findUser(num(p[1]));
    const a = currentAttempt(db, u.id);
    const games = gamesFor(db, true);
    return {
      user: { id: u.id, fullName: u.fullName, username: u.username },
      sections: sortedSections(db).map(s => ({ position: s.position, title: s.title, viewedAt: db.views.find(v => v.userId === u.id && v.sectionId === s.id)?.at ?? null })),
      answers: a ? db.answers.filter(x => x.attemptId === a.id).map(x => {
        const g = games.find(gg => gg.questions.some(q => q.id === x.questionId));
        const qi = g ? g.questions.findIndex(q => q.id === x.questionId) : -1;
        return { game: (g?.position ?? 0) + 1, number: qi + 1, prompt: db.questions.find(q => q.id === x.questionId)?.prompt ?? '',
          answer: db.options.find(o => o.id === x.optionId)?.text ?? '', isCorrect: x.isCorrect, answeredAt: x.at };
      }) : [],
      history: db.attempts.filter(x => x.userId === u.id).reverse()
    };
  }
  if (m === 'GET' && path.startsWith('/admin/audit')) return db.audit.slice(0, 200);

  throw new Fail(404, 'Ruta no encontrada');
}

export const demoBackendInterceptor: HttpInterceptorFn = req => {
  const idx = req.url.indexOf('/api/');
  if (idx < 0) throw new Error('Petición no soportada en modo demo: ' + req.url);
  const path = req.url.slice(idx + 4).split('?')[0];
  return from(
    handle(req, path).then(
      body => new HttpResponse({ status: req.method === 'POST' ? 201 : 200, body, url: req.url }),
      err => {
        const status = err instanceof Fail ? err.status : 500;
        const message = err instanceof Fail ? err.message : 'Error interno (demo)';
        if (!(err instanceof Fail)) console.error(err);
        throw new HttpErrorResponse({ status, error: { error: message, code: err?.code }, url: req.url });
      }
    )
  ).pipe(mergeMap(r => [r]));
};

export const demoInterceptors: HttpInterceptorFn[] = [demoBackendInterceptor];
export const isDemo = true;
