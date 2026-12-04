import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  AdminContent, AdminUser, Agency, AnswerResult, AuditEntry, Certificate, CourseOverview, Evaluation,
  Role, Section, Stats, UserDetail
} from './models';

export const API = environment.apiUrl + '/api';

/** Acceso tipado a la API. Toda la autorización real ocurre en el servidor. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);

  private get<T>(url: string) {
    return firstValueFrom(this.http.get<T>(API + url));
  }
  private send<T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown) {
    return firstValueFrom(this.http.request<T>(method, API + url, { body }));
  }

  // Colaborador
  course = () => this.get<CourseOverview>('/course');
  section = (position: number) => this.get<Section>(`/course/sections/${position}`);
  markViewed = (id: number) => this.send<{ ok: boolean }>('POST', `/course/sections/${id}/view`);
  evaluation = () => this.get<Evaluation>('/evaluation');
  startEvaluation = () => this.send<unknown>('POST', '/evaluation/start');
  answer = (questionId: number, optionId: number) => this.send<AnswerResult>('POST', '/evaluation/answers', { questionId, optionId });
  certificate = () => this.get<Certificate>('/certificate');
  verifyCertificate = (code: string) =>
    this.get<{ valid: boolean; fullName: string; courseTitle: string; issuedAt: string }>(`/public/certificates/${encodeURIComponent(code)}`);

  // Administración: usuarios
  users = () => this.get<AdminUser[]>('/admin/users');
  createUser = (u: { username: string; fullName: string; email?: string; role: Role; agencyId: number | null }) =>
    this.send<{ id: number; tempPassword: string }>('POST', '/admin/users', u);
  updateUser = (id: number, u: Partial<{ fullName: string; email: string; role: Role; agencyId: number | null; isActive: boolean }>) =>
    this.send<{ ok: boolean }>('PATCH', `/admin/users/${id}`, u);
  resetPassword = (id: number) => this.send<{ tempPassword: string }>('POST', `/admin/users/${id}/reset-password`);
  resetEvaluation = (id: number) => this.send<{ ok: boolean }>('POST', `/admin/users/${id}/reset-evaluation`);
  deleteUser = (id: number) => this.send<void>('DELETE', `/admin/users/${id}`);
  agencies = () => this.get<Agency[]>('/admin/agencies');
  createAgency = (name: string) => this.send<Agency>('POST', '/admin/agencies', { name });

  // Administración: contenido
  content = () => this.get<AdminContent>('/admin/content');
  updateCourse = (c: unknown) => this.send<{ ok: boolean }>('PUT', '/admin/content/course', c);
  createSection = (s: { title: string; contentHtml: string }) => this.send<{ id: number }>('POST', '/admin/content/sections', s);
  updateSection = (id: number, s: { title: string; contentHtml: string }) =>
    this.send<{ ok: boolean; contentHtml: string }>('PUT', `/admin/content/sections/${id}`, s);
  deleteSection = (id: number) => this.send<void>('DELETE', `/admin/content/sections/${id}`);
  reorderSections = (ids: number[]) => this.send<{ ok: boolean }>('PUT', '/admin/content/sections-order', { ids });
  updateGame = (id: number, g: { title: string; subtitle: string | null; description: string | null }) =>
    this.send<{ ok: boolean }>('PUT', `/admin/content/games/${id}`, g);
  createQuestion = (gameId: number, q: unknown) => this.send<{ id: number }>('POST', `/admin/content/games/${gameId}/questions`, q);
  updateQuestion = (id: number, q: unknown) => this.send<{ ok: boolean }>('PUT', `/admin/content/questions/${id}`, q);
  deleteQuestion = (id: number) => this.send<void>('DELETE', `/admin/content/questions/${id}`);

  // Administración: estadísticas
  stats = () => this.get<Stats>('/admin/stats');
  userDetail = (id: number) => this.get<UserDetail>(`/admin/stats/users/${id}`);
  audit = (limit = 200) => this.get<AuditEntry[]>(`/admin/audit?limit=${limit}`);
}

/** Mensaje legible a partir de un error HTTP (nunca se muestran trazas). */
export function errorMessage(err: unknown, fallback = 'Ocurrió un error. Inténtalo de nuevo.'): string {
  const e = err as { status?: number; error?: { error?: string; fields?: { path: string; message: string }[] } };
  if (e?.status === 0) return 'No se pudo conectar con el servidor.';
  const fields = e?.error?.fields?.map(f => `${f.path}: ${f.message}`).join(' · ');
  return [e?.error?.error, fields].filter(Boolean).join(' — ') || fallback;
}
