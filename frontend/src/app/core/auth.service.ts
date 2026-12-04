import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { API } from './api.service';
import { Session, User } from './models';

// Indicador NO sensible (no contiene tokens): solo dice si vale la pena intentar recuperar la sesión.
const SESSION_HINT = 'cap_session_hint';

/**
 * El token de acceso vive SOLO en memoria (no en localStorage) para reducir el impacto de un XSS.
 * La sesión se recupera al recargar con el token de refresco, que va en una cookie HttpOnly.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  private token: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  readonly user = signal<User | null>(null);
  readonly isAdmin = computed(() => this.user()?.role === 'ADMIN');

  get accessToken() {
    return this.token;
  }

  private apply(s: Session) {
    this.token = s.accessToken;
    this.user.set(s.user);
    localStorage.setItem(SESSION_HINT, '1');
  }

  clear() {
    this.token = null;
    this.user.set(null);
    localStorage.removeItem(SESSION_HINT);
  }

  /** Al cargar la app: solo intenta renovar si en este navegador hubo una sesión (evita un 401 innecesario). */
  restore(): Promise<boolean> {
    return localStorage.getItem(SESSION_HINT) ? this.refresh() : Promise.resolve(false);
  }

  async login(username: string, password: string) {
    this.apply(await firstValueFrom(this.http.post<Session>(`${API}/auth/login`, { username, password })));
    return this.user()!;
  }

  async changePassword(currentPassword: string, newPassword: string) {
    this.apply(await firstValueFrom(this.http.post<Session>(`${API}/auth/change-password`, { currentPassword, newPassword })));
  }

  /** Renueva el token de acceso. Varias peticiones simultáneas comparten una sola renovación. */
  refresh(): Promise<boolean> {
    this.refreshing ??= firstValueFrom(this.http.post<Session>(`${API}/auth/refresh`, {}))
      .then(s => (this.apply(s), true))
      .catch(() => (this.clear(), false))
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  async logout() {
    await firstValueFrom(this.http.post(`${API}/auth/logout`, {})).catch(() => {});
    this.clear();
    await this.router.navigate(['/login']);
  }

  /** Página de inicio según el rol y el estado de la cuenta. */
  home(user = this.user()): string {
    if (!user) return '/login';
    if (user.mustChangePassword) return '/cambiar-clave';
    return user.role === 'ADMIN' ? '/admin' : '/curso';
  }
}
