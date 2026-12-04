import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/api.service';
import { downloadCsv } from '../../core/csv';
import { PersonStats, Stats, UserDetail } from '../../core/models';

type Status = 'todos' | 'sin-iniciar' | 'leyendo' | 'evaluando' | 'aprobado' | 'reprobado' | 'agotado';

@Component({
  selector: 'app-dashboard',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="row" style="margin-bottom:16px">
      <div><div class="kick">Panel de administración</div><h2 style="margin:0">Estadísticas de la capacitación</h2></div>
      <span class="spacer"></span>
      <button class="btn ghost" (click)="load()">Actualizar</button>
      <button class="btn fill" (click)="exportCsv()" [disabled]="!stats()">Exportar CSV</button>
    </div>
    <div class="error">{{ error() }}</div>

    @if (stats(); as s) {
      <div class="tiles">
        <div class="tile"><div class="v">{{ s.summary.users }}</div><div class="l">Colaboradores activos</div></div>
        <div class="tile"><div class="v">{{ s.summary.started }}</div><div class="l">Iniciaron el curso</div></div>
        <div class="tile"><div class="v">{{ s.summary.completedSections }}</div><div class="l">Revisaron todo el manual</div></div>
        <div class="tile"><div class="v">{{ s.summary.inProgressEvaluation }}</div><div class="l">Evaluación en curso</div></div>
        <div class="tile"><div class="v">{{ s.summary.finished }}</div><div class="l">Evaluaciones terminadas</div></div>
        <div class="tile hl"><div class="v">{{ s.summary.passed }}</div><div class="l">Aprobados (certificados)</div></div>
        <div class="tile"><div class="v">{{ s.summary.passRate }} %</div><div class="l">Tasa de aprobación</div></div>
        <div class="tile"><div class="v">{{ s.summary.avgScore }} %</div><div class="l">Nota promedio del último intento (mínimo {{ s.summary.passPercentage }} %)</div></div>
        <div class="tile"><div class="v">{{ s.summary.exhausted }}</div><div class="l">Agotaron sus {{ s.summary.maxAttempts }} intentos sin aprobar</div></div>
      </div>

      <div class="g2" style="margin-bottom:26px">
        <div>
          <h3>Avance por agencia</h3>
          <div class="table-wrap">
            <table>
              <tr><th>Agencia</th><th>Personas</th><th>Manual completo</th><th>Aprobados</th><th>Promedio</th></tr>
              @for (a of s.byAgency; track a.agency) {
                <tr>
                  <td>{{ a.agency }}</td><td>{{ a.users }}</td>
                  <td><div class="row" style="flex-wrap:nowrap"><div class="meter" style="flex:1"><i [style.width.%]="ratio(a.completedSections, a.users)"></i></div>{{ a.completedSections }}</div></td>
                  <td><div class="row" style="flex-wrap:nowrap"><div class="meter" style="flex:1"><i [style.width.%]="ratio(a.passed, a.users)"></i></div>{{ a.passed }}</div></td>
                  <td>{{ a.avgScore === null ? '—' : a.avgScore + ' %' }}</td>
                </tr>
              } @empty { <tr><td colspan="5" class="muted">Sin datos todavía.</td></tr> }
            </table>
          </div>
        </div>
        <div>
          <h3>Preguntas con más errores</h3>
          <div class="table-wrap">
            <table>
              <tr><th>Pregunta</th><th style="width:150px">% error</th></tr>
              @for (q of hardest(); track q.id) {
                <tr>
                  <td><span class="chip">J{{ q.game }}·{{ q.number }}</span> {{ q.prompt }}</td>
                  <td><div class="row" style="flex-wrap:nowrap"><div class="meter bad" style="flex:1"><i [style.width.%]="ratio(q.wrong, q.answers)"></i></div>{{ ratio(q.wrong, q.answers) }}%</div></td>
                </tr>
              } @empty { <tr><td colspan="2" class="muted">Aún no hay respuestas.</td></tr> }
            </table>
          </div>
        </div>
      </div>

      <h3>Detalle por persona</h3>
      <div class="toolbar">
        <div class="field"><label for="q">Buscar</label><input id="q" class="input" [(ngModel)]="search" placeholder="Nombre o usuario" /></div>
        <div class="field"><label for="ag">Agencia</label>
          <select id="ag" class="input" [(ngModel)]="agency"><option value="">Todas</option>
            @for (a of s.byAgency; track a.agency) { <option [value]="a.agency">{{ a.agency }}</option> }
          </select></div>
        <div class="field"><label for="st">Estado</label>
          <select id="st" class="input" [(ngModel)]="status">
            <option value="todos">Todos</option><option value="sin-iniciar">Sin iniciar</option><option value="leyendo">Revisando el manual</option>
            <option value="evaluando">Evaluación en curso</option><option value="aprobado">Aprobado</option><option value="reprobado">No aprobado (puede reintentar)</option>
            <option value="agotado">Intentos agotados</option>
          </select></div>
      </div>
      <div class="table-wrap">
        <table>
          <tr><th>Persona</th><th>Agencia</th><th>Manual</th><th>Estado</th><th>Intentos</th><th>Nota</th><th>Terminó</th><th>Último ingreso</th></tr>
          @for (p of filtered(); track p.id) {
            <tr class="click" (click)="open(p)" tabindex="0" (keydown.enter)="open(p)">
              <td><b>{{ p.fullName }}</b><br /><span class="muted">{{ p.username }}</span>{{ p.isActive ? '' : ' · inactivo' }}</td>
              <td>{{ p.agency || '—' }}</td>
              <td><div class="row" style="flex-wrap:nowrap"><div class="meter" style="flex:1"><i [style.width.%]="ratio(p.sectionsViewed, p.sectionsTotal)"></i></div>{{ p.sectionsViewed }}/{{ p.sectionsTotal }}</div></td>
              <td><span class="chip" [class.ok]="statusOf(p) === 'aprobado'" [class.no]="statusOf(p) === 'agotado'"
                        [class.warn]="statusOf(p) === 'evaluando' || statusOf(p) === 'reprobado'">{{ label(statusOf(p)) }}</span></td>
              <td>{{ p.attemptsUsed }}/{{ p.maxAttempts }}</td>
              <td>{{ p.score !== null ? p.score + '/' + p.total : '—' }}</td>
              <td>{{ p.finishedAt ? (p.finishedAt | date: 'short') : '—' }}</td>
              <td>{{ p.lastLoginAt ? (p.lastLoginAt | date: 'short') : 'Nunca' }}</td>
            </tr>
          } @empty { <tr><td colspan="8" class="muted">No hay personas que coincidan.</td></tr> }
        </table>
      </div>
    } @else if (!error()) { <p class="muted">Cargando…</p> }

    @if (detail(); as d) {
      <div class="modal-back" (click)="detail.set(null)">
        <div class="modal wide" role="dialog" aria-modal="true" [attr.aria-label]="d.user.fullName" (click)="$event.stopPropagation()">
          <div class="row"><h3 style="margin:0">{{ d.user.fullName }} <span class="muted">({{ d.user.username }})</span></h3><span class="spacer"></span>
            @if (activeAttempts(d) > 0) { <button class="btn sm danger" (click)="resetEval(d.user.id)">Reiniciar intentos ({{ activeAttempts(d) }} usados)</button> }
            <button class="btn sm ghost" (click)="detail.set(null)">Cerrar</button></div>
          <div class="g2" style="margin-top:16px">
            <div><h4>Secciones</h4>
              <ul class="ck">@for (s of d.sections; track s.position) {
                <li [style.opacity]="s.viewedAt ? 1 : .5">{{ s.title }} <span class="muted">{{ s.viewedAt ? (s.viewedAt | date: 'short') : 'pendiente' }}</span></li> }</ul>
              <h4 style="margin-top:14px">Historial de intentos</h4>
              @for (h of d.history; track h.startedAt) {
                <p style="margin:0 0 4px" [style.opacity]="h.status === 'VOIDED' ? .55 : 1">{{ h.startedAt | date: 'short' }} ·
                  {{ h.status === 'VOIDED' ? 'Anulado por un administrador' : h.status === 'IN_PROGRESS' ? 'En curso' : h.passed ? 'Aprobado' : 'No aprobado' }}
                  {{ h.score !== null ? '· ' + h.score + '/' + h.total : '' }}</p>
              } @empty { <p class="muted">Sin intentos.</p> }
            </div>
            <div><h4>Respuestas del último intento</h4>
              <div class="table-wrap"><table>
                @for (a of d.answers; track a.game + '-' + a.number) {
                  <tr><td><span class="chip">J{{ a.game }}·{{ a.number }}</span> {{ a.prompt }}<br /><span [style.color]="a.isCorrect ? 'var(--ok)' : 'var(--red)'">{{ a.isCorrect ? '✓' : '✗' }} {{ a.answer }}</span></td></tr>
                } @empty { <tr><td class="muted">Sin respuestas.</td></tr> }
              </table></div>
            </div>
          </div>
        </div>
      </div>
    }
  `
})
export class DashboardComponent {
  private api = inject(ApiService);
  readonly stats = signal<Stats | null>(null);
  readonly detail = signal<UserDetail | null>(null);
  readonly error = signal('');
  readonly searchS = signal('');
  readonly agencyS = signal('');
  readonly statusS = signal<Status>('todos');
  get search() { return this.searchS(); }
  set search(v: string) { this.searchS.set(v); }
  get agency() { return this.agencyS(); }
  set agency(v: string) { this.agencyS.set(v); }
  get status() { return this.statusS(); }
  set status(v: Status) { this.statusS.set(v); }

  readonly hardest = computed(() =>
    [...(this.stats()?.questions ?? [])].filter(q => q.answers > 0).sort((a, b) => b.wrong / b.answers - a.wrong / a.answers).slice(0, 8)
  );
  readonly filtered = computed(() => {
    const q = this.searchS().trim().toLowerCase();
    return (this.stats()?.people ?? []).filter(
      p =>
        (!q || p.fullName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)) &&
        (!this.agencyS() || (p.agency || 'Sin agencia') === this.agencyS()) &&
        (this.statusS() === 'todos' || this.statusOf(p) === this.statusS())
    );
  });

  constructor() {
    this.load();
  }

  async load() {
    this.error.set('');
    try {
      this.stats.set(await this.api.stats());
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  ratio = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

  activeAttempts = (d: UserDetail) => d.history.filter(h => h.status !== 'VOIDED').length;

  statusOf(p: PersonStats): Status {
    if (p.attemptStatus === 'FINISHED') return p.passed ? 'aprobado' : p.attemptsUsed >= p.maxAttempts ? 'agotado' : 'reprobado';
    if (p.attemptStatus === 'IN_PROGRESS') return 'evaluando';
    return p.sectionsViewed > 0 ? 'leyendo' : 'sin-iniciar';
  }
  label(s: Status) {
    return { todos: '', 'sin-iniciar': 'Sin iniciar', leyendo: 'Revisando manual', evaluando: 'Evaluando', aprobado: 'Aprobado', reprobado: 'No aprobado · puede reintentar', agotado: 'Intentos agotados' }[s];
  }

  async open(p: PersonStats) {
    try {
      this.detail.set(await this.api.userDetail(p.id));
    } catch (e) {
      this.error.set(errorMessage(e));
    }
  }

  async resetEval(id: number) {
    if (!confirm('Se anularán los intentos de esta persona (y su certificado, si lo tiene). Quedan en el historial y recupera el total de intentos permitidos. ¿Continuar?')) return;
    try {
      await this.api.resetEvaluation(id);
      this.detail.set(await this.api.userDetail(id));
      await this.load();
    } catch (e) {
      alert(errorMessage(e));
    }
  }

  exportCsv() {
    const rows = (this.stats()?.people ?? []).map(p => [
      p.fullName, p.username, p.agency, p.isActive ? 'Sí' : 'No', `${p.sectionsViewed}/${p.sectionsTotal}`, this.label(this.statusOf(p)),
      `${p.attemptsUsed}/${p.maxAttempts}`, p.score, p.total, p.finishedAt ? new Date(p.finishedAt).toLocaleString('es-EC') : '', p.certificateCode
    ]);
    downloadCsv(`capacitacion-resultados-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Nombre', 'Usuario', 'Agencia', 'Activo', 'Secciones', 'Estado', 'Intentos', 'Aciertos (último)', 'Total', 'Fecha fin', 'Certificado'], rows);
  }
}
