import { DatePipe, JsonPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuditEntry } from '../../core/models';

const LABELS: Record<string, string> = {
  LOGIN_OK: 'Inicio de sesión', LOGIN_FAILED: 'Intento fallido', LOGIN_FAILED_LOCK: 'Cuenta bloqueada', LOGIN_LOCKED: 'Intento con cuenta bloqueada',
  PASSWORD_CHANGED: 'Cambio de contraseña', REFRESH_REUSE_DETECTED: '⚠ Reuso de sesión detectado', USER_CREATED: 'Usuario creado',
  USER_UPDATED: 'Usuario modificado', USER_DELETED: 'Usuario eliminado', USER_PASSWORD_RESET: 'Contraseña restablecida',
  EVALUATION_STARTED: 'Evaluación iniciada', EVALUATION_FINISHED: 'Evaluación terminada', EVALUATION_RESET: 'Nuevo intento habilitado',
  COURSE_UPDATED: 'Curso modificado', SECTION_CREATED: 'Sección creada', SECTION_UPDATED: 'Sección modificada', SECTION_DELETED: 'Sección eliminada',
  SECTIONS_REORDERED: 'Secciones reordenadas', GAME_UPDATED: 'Juego modificado', QUESTION_CREATED: 'Pregunta creada',
  QUESTION_UPDATED: 'Pregunta modificada', QUESTION_DELETED: 'Pregunta eliminada', AGENCY_CREATED: 'Agencia creada'
};

@Component({
  selector: 'app-audit',
  imports: [DatePipe, JsonPipe],
  template: `
    <div class="row" style="margin-bottom:16px">
      <div><div class="kick">Panel de administración</div><h2 style="margin:0">Registro de auditoría</h2></div>
      <span class="spacer"></span><button class="btn ghost" (click)="load()">Actualizar</button>
    </div>
    <p class="hint">Últimos 200 eventos de seguridad y administración. Nunca se registran contraseñas ni tokens.</p>
    <div class="error">{{ error() }}</div>
    <div class="table-wrap">
      <table>
        <tr><th>Fecha</th><th>Evento</th><th>Usuario que actuó</th><th>Objeto</th><th>Detalle</th><th>IP</th></tr>
        @for (e of rows(); track e.id) {
          <tr>
            <td style="white-space:nowrap">{{ e.createdAt | date: 'short' }}</td>
            <td>{{ label(e.action) }}</td>
            <td>{{ e.actor || '—' }}</td>
            <td>{{ e.entity ? e.entity + ' #' + e.entityId : '—' }}</td>
            <td style="font-size:12px">{{ e.details ? (e.details | json) : '' }}</td>
            <td>{{ e.ip || '' }}</td>
          </tr>
        } @empty { <tr><td colspan="6" class="muted">Sin eventos.</td></tr> }
      </table>
    </div>
  `
})
export class AuditComponent {
  private api = inject(ApiService);
  readonly rows = signal<AuditEntry[]>([]);
  readonly error = signal('');
  constructor() {
    this.load();
  }
  label = (a: string) => LABELS[a] ?? a;
  async load() {
    try {
      this.rows.set(await this.api.audit());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }
}
