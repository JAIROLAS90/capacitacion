import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Section } from '../../core/models';
import { SafeHtmlPipe } from '../../core/safe-html.pipe';
import { CourseStore } from './course.store';

@Component({
  selector: 'app-section',
  imports: [SafeHtmlPipe, RouterLink],
  template: `
    @if (section(); as s) {
      <!-- El contenido viene saneado del servidor y se vuelve a sanear en el navegador (SafeHtmlPipe). -->
      <section class="panel" (click)="onContentClick($event)" [innerHTML]="s.contentHtml | safeHtml"></section>
      <div class="pager">
        <button class="btn" [disabled]="index() === 0" [routerLink]="['/curso/seccion', index() - 1]">‹ Anterior</button>
        @if (isLast()) {
          <a class="btn fill" routerLink="/curso/evaluacion">Ir a la evaluación ›</a>
        } @else {
          <a class="btn fill" [routerLink]="['/curso/seccion', index() + 1]">Siguiente ›</a>
        }
      </div>
    } @else {
      <p class="muted">{{ error() || 'Cargando…' }}</p>
    }
  `
})
export class SectionComponent {
  private api = inject(ApiService);
  private router = inject(Router);
  private store = inject(CourseStore);
  readonly pos = input.required<string>();
  readonly index = computed(() => Math.max(0, Number.parseInt(this.pos(), 10) || 0));
  readonly isLast = computed(() => this.index() >= this.store.sections().length - 1);
  readonly section = signal<Section | null>(null);
  readonly error = signal('');

  constructor() {
    effect(() => this.load(this.index()));
  }

  private async load(position: number) {
    this.section.set(null);
    this.error.set('');
    try {
      const s = await this.api.section(position);
      this.section.set(s);
      await this.store.markViewed(s.id);
    } catch {
      this.error.set('No se encontró la sección.');
    }
  }

  /** Botones internos del manual (data-go="N") navegan a otra sección. */
  onContentClick(ev: MouseEvent) {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-go]');
    const target = el ? Number.parseInt(el.dataset['go'] ?? '', 10) : NaN;
    if (Number.isInteger(target) && target >= 0) this.router.navigate(['/curso/seccion', target]);
  }
}
