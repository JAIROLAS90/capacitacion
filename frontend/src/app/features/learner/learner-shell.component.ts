import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { NavLink, TopbarComponent } from '../../shared/topbar.component';
import { CourseStore } from './course.store';

@Component({
  selector: 'app-learner-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TopbarComponent],
  template: `
    <app-topbar [links]="links()" />
    @if (store.overview(); as ov) {
      <div class="top">
        <div class="wrap hero">
          <div>
            <div class="kick">{{ ov.course.kicker }}</div>
            <h1>{{ ov.course.headline || ov.course.title }}</h1>
            <p>{{ ov.course.title }} @if (ov.course.subtitle) { <span style="color:var(--org)">{{ ov.course.subtitle }}</span> }</p>
          </div>
          <div class="prog" aria-live="polite">
            <div><b>{{ store.progress() }} %</b> del manual revisado</div>
            <div class="bar"><i [style.width.%]="store.progress()"></i></div>
            <div style="font-size:14px;color:#666">
              @switch (ov.evaluation.status) {
                @case ('FINISHED') {
                  @if (ov.evaluation.passed) {
                    Evaluación aprobada: {{ ov.evaluation.score }}/{{ ov.evaluation.total }} ·
                    <a routerLink="certificado" style="color:var(--red);font-weight:600">Ver mi certificado</a>
                  }
                  @else if (ov.evaluation.attemptsUsed < ov.evaluation.maxAttempts) {
                    No aprobada ({{ ov.evaluation.score }}/{{ ov.evaluation.total }}). Repasa las secciones sin ✓ y usa tu intento
                    {{ ov.evaluation.attemptsUsed + 1 }} de {{ ov.evaluation.maxAttempts }}.
                  } @else { No aprobada. Agotaste los {{ ov.evaluation.maxAttempts }} intentos. }
                }
                @case ('IN_PROGRESS') { Tienes una evaluación en curso. }
                @default { Recorre todas las secciones y al final rinde la evaluación. }
              }
            </div>
          </div>
        </div>
      </div>
      <div class="layout">
        <nav class="side" aria-label="Secciones del manual">
          <div class="navh">Secciones</div>
          <div class="tabs">
            @for (s of ov.sections; track s.id) {
              <a class="tab" [class.seen]="s.viewed" [routerLink]="['seccion', s.position]" routerLinkActive="active"
                 #rla="routerLinkActive" [attr.aria-current]="rla.isActive ? 'page' : null">
                <span class="tn">{{ s.position + 1 }}</span><span>{{ s.title }}</span>
              </a>
            }
            <a class="tab eval" routerLink="evaluacion" routerLinkActive="active" [class.locked]="!store.allViewed()">
              <span class="tn">✓</span><span>Evaluación</span>
            </a>
            @if (store.passed()) {
              <a class="tab" routerLink="certificado" routerLinkActive="active"><span class="tn">★</span><span>Mi certificado</span></a>
            }
          </div>
        </nav>
        <main class="content"><router-outlet /></main>
      </div>
      <p style="font-size:13px;color:#888;text-align:center;margin:26px 16px 0">
        Las ilustraciones de personas de este manual fueron generadas con inteligencia artificial y no corresponden a socios ni colaboradores reales.
      </p>
      <footer class="site" aria-label="{{ ov.course.organization }}"></footer>
    } @else {
      <div class="wrap" style="padding:60px 16px"><p class="muted">{{ store.error() || 'Cargando curso…' }}</p></div>
    }
  `
})
export class LearnerShellComponent {
  protected store = inject(CourseStore);
  private auth = inject(AuthService);
  readonly links = computed<NavLink[]>(() =>
    this.auth.isAdmin() ? [{ path: '/curso', label: 'Curso' }, { path: '/admin', label: 'Administración' }] : []
  );

  constructor() {
    this.store.load();
  }
}
