import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { CourseOverview } from '../../core/models';

/** Estado del curso para el colaborador (avance, secciones vistas, estado de la evaluación). */
@Injectable()
export class CourseStore {
  private api = inject(ApiService);
  readonly overview = signal<CourseOverview | null>(null);
  readonly error = signal('');

  readonly sections = computed(() => this.overview()?.sections ?? []);
  readonly progress = computed(() => {
    const s = this.sections();
    return s.length ? Math.round((s.filter(x => x.viewed).length / s.length) * 100) : 0;
  });
  readonly allViewed = computed(() => this.sections().length > 0 && this.sections().every(s => s.viewed));
  readonly passed = computed(() => this.overview()?.evaluation.passed === true);

  async load() {
    try {
      this.overview.set(await this.api.course());
    } catch {
      this.error.set('No se pudo cargar el curso.');
    }
  }

  async markViewed(id: number) {
    const ov = this.overview();
    if (!ov || ov.sections.find(s => s.id === id)?.viewed) return;
    await this.api.markViewed(id);
    this.overview.set({ ...ov, sections: ov.sections.map(s => (s.id === id ? { ...s, viewed: true } : s)) });
  }
}
