export type Role = 'ADMIN' | 'COLABORADOR';

export interface User {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  agency: string | null;
  mustChangePassword: boolean;
}

export interface Session {
  accessToken: string;
  user: User;
}

export interface Course {
  id: number;
  slug: string;
  title: string;
  headline: string | null;
  subtitle: string | null;
  kicker: string | null;
  organization: string | null;
  passPercentage: number;
  maxAttempts: number;
}

export interface SectionSummary {
  id: number;
  position: number;
  title: string;
  viewed: boolean;
}

export type AttemptStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'FINISHED';

export interface CourseOverview {
  course: Course;
  sections: SectionSummary[];
  evaluation: {
    status: AttemptStatus;
    score?: number | null;
    total?: number | null;
    passed?: boolean | null;
    certificateCode?: string | null;
    attemptsUsed: number;
    maxAttempts: number;
    canStart: boolean;
  };
}

export interface Section {
  id: number;
  position: number;
  title: string;
  contentHtml: string;
}

export interface Option {
  id: number;
  text: string;
}

export interface Question {
  id: number;
  prompt: string;
  options: Option[];
}

export interface Game {
  id: number;
  position: number;
  title: string;
  subtitle: string | null;
  description: string | null;
  layoutRow: boolean;
  quote: boolean;
  questions: Question[];
}

export interface Attempt {
  id: number;
  status: 'IN_PROGRESS' | 'FINISHED';
  startedAt: string;
  finishedAt: string | null;
  score: number | null;
  total: number | null;
  passed: boolean | null;
}

export interface Feedback {
  questionId: number;
  optionId: number;
  isCorrect: boolean;
  explanation: string;
  correctOptionId: number;
  reviewPosition: number | null;
  reviewTitle: string | null;
}

export interface Evaluation {
  games: Game[];
  total: number;
  needed: number;
  passPercentage: number;
  pendingSections: number;
  attempt: Attempt | null;
  answers: Feedback[];
  certificateCode: string | null;
  attemptsUsed: number;
  maxAttempts: number;
  attemptsLeft: number;
  canStart: boolean;
  blockedReason: 'IN_PROGRESS' | 'PASSED' | 'NO_ATTEMPTS_LEFT' | 'SECTIONS_PENDING' | null;
  /** Tras reprobar: secciones de las preguntas falladas (su avance se reinició). */
  reviewSections: { id: number; position: number; title: string; viewed: boolean }[];
}

export interface AnswerResult {
  feedback: Feedback;
  attempt: Attempt;
  certificateCode: string | null;
  resetSections: number[];
}

export interface Certificate {
  code: string;
  issuedAt: string;
  score: number;
  total: number;
  fullName: string;
  agency: string | null;
  courseTitle: string;
  courseHeadline: string | null;
  organization: string | null;
}

// ------------------------------------------------------------ Administración
export interface Agency {
  id: number;
  name: string;
  isActive: boolean;
}

export interface AdminUser {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  role: Role;
  agencyId: number | null;
  agency: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  locked: boolean;
}

export interface PersonStats {
  id: number;
  username: string;
  fullName: string;
  agency: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  sectionsTotal: number;
  sectionsViewed: number;
  attemptsUsed: number;
  maxAttempts: number;
  attemptStatus: 'IN_PROGRESS' | 'FINISHED' | null;
  score: number | null;
  total: number | null;
  passed: boolean | null;
  startedAt: string | null;
  finishedAt: string | null;
  certificateCode: string | null;
}

export interface Stats {
  summary: {
    users: number;
    started: number;
    completedSections: number;
    inProgressEvaluation: number;
    finished: number;
    passed: number;
    passRate: number;
    avgScore: number;
    passPercentage: number;
    maxAttempts: number;
    exhausted: number;
  };
  byAgency: { agency: string; users: number; completedSections: number; finished: number; passed: number; avgScore: number | null }[];
  questions: { id: number; game: number; number: number; prompt: string; answers: number; wrong: number }[];
  people: PersonStats[];
}

export interface UserDetail {
  user: { id: number; fullName: string; username: string };
  sections: { position: number; title: string; viewedAt: string | null }[];
  answers: { game: number; number: number; prompt: string; answer: string; isCorrect: boolean; answeredAt: string }[];
  history: { status: string; score: number | null; total: number | null; passed: boolean | null; startedAt: string; finishedAt: string | null }[];
}

export interface AdminOption {
  id?: number;
  text: string;
  isCorrect: boolean;
}

export interface AdminQuestion {
  id: number;
  position: number;
  prompt: string;
  explanation: string;
  reviewSectionId: number | null;
  options: AdminOption[];
}

export interface AdminGame extends Omit<Game, 'questions'> {
  questions: AdminQuestion[];
}

export interface AdminSection {
  id: number;
  position: number;
  title: string;
  contentHtml: string;
  updatedAt: string;
}

export interface AdminContent {
  course: Course;
  sections: AdminSection[];
  games: AdminGame[];
}

export interface AuditEntry {
  id: number;
  action: string;
  entity: string | null;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  createdAt: string;
  actor: string | null;
}
