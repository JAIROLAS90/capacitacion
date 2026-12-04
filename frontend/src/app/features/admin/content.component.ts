import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/api.service';
import { AdminContent, AdminGame, AdminOption, Course } from '../../core/models';
import { SafeHtmlPipe } from '../../core/safe-html.pipe';

interface QuestionDraft {
  id: number | null;
  gameId: number;
  prompt: string;
  explanation: string;
  reviewSectionId: number | null;
  options: AdminOption[];
}

@Component({
  selector: 'app-content',
  imports: [FormsModule, SafeHtmlPipe],
  template: `
    <div class="row" style="margin-bottom:16px">
      <div><div class="kick">Panel de administración</div><h2 style="margin:0">Contenido del curso</h2></div>
      <span class="spacer"></span>
      <div class="row" role="tablist">
        @for (t of tabs; track t.key) {
          <button class="btn sm" role="tab" [class.fill]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="tab.set(t.key)">{{ t.label }}</button>
        }
      </div>
    </div>
    <div class="error" role="alert">{{ error() }}</div>
    @if (msg()) { <p class="success" role="status">{{ msg() }}</p> }

    @if (data(); as d) {
      @switch (tab()) {
        @case ('curso') {
          <form class="card" style="max-width:760px" (ngSubmit)="saveCourse()">
            <div class="field"><label for="ct">Título del curso</label><input id="ct" name="t" [(ngModel)]="course.title" maxlength="150" required /></div>
            <div class="field"><label for="ch">Titular (portada)</label><input id="ch" name="h" [(ngModel)]="course.headline" maxlength="150" /></div>
            <div class="field"><label for="cs">Subtítulo</label><input id="cs" name="s" [(ngModel)]="course.subtitle" maxlength="200" /></div>
            <div class="field"><label for="ck">Antetítulo</label><input id="ck" name="k" [(ngModel)]="course.kicker" maxlength="150" /></div>
            <div class="field"><label for="co">Organización (aparece en el certificado)</label><input id="co" name="o" [(ngModel)]="course.organization" maxlength="150" /></div>
            <div class="row" style="align-items:start">
              <div class="field" style="max-width:240px"><label for="cp">% mínimo para aprobar</label><input id="cp" name="p" type="number" min="1" max="100" [(ngModel)]="course.passPercentage" /></div>
              <div class="field" style="max-width:240px"><label for="cm">Intentos permitidos</label><input id="cm" name="m" type="number" min="1" max="10" [(ngModel)]="course.maxAttempts" />
                <span class="hint">Al reprobar se reinician las secciones de las preguntas falladas.</span></div>
            </div>
            <button class="btn fill">Guardar</button>
          </form>
        }

        @case ('secciones') {
          <div class="grid-editor">
            <div>
              @for (s of d.sections; track s.id; let i = $index; let last = $last) {
                <div class="list-item" [class.sel]="sel()?.id === s.id">
                  <button class="link" style="flex:1;text-align:left;color:var(--ink);text-decoration:none" (click)="pickSection(s.id)">{{ i + 1 }}. {{ s.title }}</button>
                  <button class="btn sm ghost" [disabled]="i === 0" (click)="moveSection(i, -1)" aria-label="Subir">↑</button>
                  <button class="btn sm ghost" [disabled]="last" (click)="moveSection(i, 1)" aria-label="Bajar">↓</button>
                </div>
              }
              <button class="btn sm fill" style="margin-top:6px" (click)="newSection()">+ Nueva sección</button>
              <p class="hint" style="margin-top:12px">Los botones internos del manual usan <code>data-go="N"</code> (N = número de sección menos 1). Si reordenas, revisa esos enlaces.</p>
            </div>
            @if (sel(); as s) {
              <div class="card">
                <div class="field"><label for="st">Título de la sección</label><input id="st" [(ngModel)]="secTitle" maxlength="120" /></div>
                <div class="row" style="margin-bottom:8px">
                  <span class="lbl">Contenido (HTML)</span><span class="spacer"></span>
                  <button class="btn sm" [class.fill]="!preview()" (click)="preview.set(false)">Editar</button>
                  <button class="btn sm" [class.fill]="preview()" (click)="preview.set(true)">Vista previa</button>
                </div>
                @if (preview()) {
                  <div class="preview" [innerHTML]="secHtml | safeHtml"></div>
                } @else {
                  <textarea class="input code" [(ngModel)]="secHtml" spellcheck="false" aria-label="Contenido HTML"></textarea>
                }
                <p class="hint">Por seguridad se eliminan scripts, eventos (onclick…), iframes, formularios y enlaces no seguros. Usa las clases del manual: card, soft, redb, orgb, g2, g3, ck, ok, nok, pill… Imágenes: <code>assets/course/…</code> o URLs https.</p>
                <div class="row">
                  <button class="btn fill" (click)="saveSection(s.id)">Guardar sección</button>
                  <span class="spacer"></span>
                  <button class="btn danger" (click)="deleteSection(s.id)">Eliminar sección</button>
                </div>
              </div>
            } @else { <p class="muted">Selecciona una sección para editarla.</p> }
          </div>
        }

        @case ('evaluacion') {
          <div class="grid-editor">
            <div>
              @for (g of d.games; track g.id) {
                <h4 style="margin-top:10px">Juego {{ g.position + 1 }} · {{ g.title }}</h4>
                <button class="btn sm ghost" style="margin-bottom:6px" (click)="pickGame(g)">Editar datos del juego</button>
                @for (q of g.questions; track q.id; let j = $index) {
                  <div class="list-item" [class.sel]="draft()?.id === q.id">
                    <button class="link" style="flex:1;text-align:left;color:var(--ink);text-decoration:none;font-weight:500" (click)="pickQuestion(g, q.id)">{{ j + 1 }}. {{ q.prompt }}</button>
                  </div>
                }
                <button class="btn sm fill" (click)="newQuestion(g)">+ Pregunta</button>
              }
            </div>
            <div>
              @if (gameEdit(); as ge) {
                <form class="card" style="margin-bottom:16px" (ngSubmit)="saveGame()">
                  <h4>Datos del juego</h4>
                  <div class="field"><label for="gt">Título</label><input id="gt" name="gt" [(ngModel)]="ge.title" maxlength="120" /></div>
                  <div class="field"><label for="gs">Subtítulo</label><input id="gs" name="gs" [(ngModel)]="ge.subtitle" maxlength="150" /></div>
                  <div class="field"><label for="gd">Instrucciones</label><textarea id="gd" name="gd" [(ngModel)]="ge.description" maxlength="500"></textarea></div>
                  <div class="row"><button class="btn fill">Guardar juego</button><button type="button" class="btn ghost" (click)="gameEdit.set(null)">Cerrar</button></div>
                </form>
              }
              @if (draft(); as q) {
                <div class="card">
                  <h4>{{ q.id ? 'Editar pregunta' : 'Nueva pregunta' }}</h4>
                  <div class="field"><label for="qp">Enunciado</label><textarea id="qp" [(ngModel)]="q.prompt" maxlength="500"></textarea></div>
                  <span class="lbl">Opciones (marca la correcta)</span>
                  @for (o of q.options; track $index; let k = $index) {
                    <div class="row" style="margin:6px 0;flex-wrap:nowrap">
                      <input type="radio" name="correct" [checked]="o.isCorrect" (change)="setCorrect(k)" [attr.aria-label]="'Correcta: opción ' + (k + 1)" />
                      <input class="input" [(ngModel)]="o.text" maxlength="300" [attr.aria-label]="'Texto de la opción ' + (k + 1)" />
                      <button class="btn sm ghost" [disabled]="q.options.length <= 2" (click)="q.options.splice(k, 1)" aria-label="Quitar opción">✕</button>
                    </div>
                  }
                  @if (q.options.length < 6) { <button class="btn sm ghost" (click)="q.options.push({ text: '', isCorrect: false })">+ Opción</button> }
                  <div class="field" style="margin-top:12px"><label for="qe">Explicación (se muestra al responder)</label><textarea id="qe" [(ngModel)]="q.explanation" maxlength="800"></textarea></div>
                  <div class="field"><label for="qr">Sección para repasar</label>
                    <select id="qr" [(ngModel)]="q.reviewSectionId"><option [ngValue]="null">—</option>
                      @for (s of d.sections; track s.id) { <option [ngValue]="s.id">{{ s.position + 1 }}. {{ s.title }}</option> }</select></div>
                  <p class="hint">Cambiar la respuesta correcta no altera las notas ya registradas (se conservan tal como se calificaron).</p>
                  <div class="row">
                    <button class="btn fill" (click)="saveQuestion()">Guardar pregunta</button>
                    <span class="spacer"></span>
                    @if (q.id) { <button class="btn danger" (click)="deleteQuestion(q.id)">Eliminar pregunta</button> }
                  </div>
                </div>
              } @else if (!gameEdit()) { <p class="muted">Selecciona una pregunta para editarla.</p> }
            </div>
          </div>
        }
      }
    } @else if (!error()) { <p class="muted">Cargando…</p> }
  `
})
export class ContentComponent {
  private api = inject(ApiService);
  readonly tabs = [
    { key: 'secciones', label: 'Secciones' },
    { key: 'evaluacion', label: 'Evaluación' },
    { key: 'curso', label: 'Datos del curso' }
  ] as const;
  readonly tab = signal<'secciones' | 'evaluacion' | 'curso'>('secciones');
  readonly data = signal<AdminContent | null>(null);
  readonly error = signal('');
  readonly msg = signal('');
  readonly selId = signal<number | null>(null);
  readonly sel = computed(() => this.data()?.sections.find(s => s.id === this.selId()) ?? null);
  readonly preview = signal(false);
  readonly draft = signal<QuestionDraft | null>(null);
  readonly gameEdit = signal<{ id: number; title: string; subtitle: string | null; description: string | null } | null>(null);
  course: Course = {} as Course;
  secTitle = '';
  secHtml = '';

  constructor() {
    this.load();
  }

  private flash(text: string) {
    this.msg.set(text);
    this.error.set('');
    setTimeout(() => this.msg.set(''), 3000);
  }
  private fail(e: unknown) {
    this.error.set(errorMessage(e));
    this.msg.set('');
  }

  async load() {
    try {
      const d = await this.api.content();
      this.data.set(d);
      this.course = { ...d.course };
    } catch (e) {
      this.fail(e);
    }
  }

  async saveCourse() {
    try {
      const { title, headline, subtitle, kicker, organization, passPercentage, maxAttempts } = this.course;
      await this.api.updateCourse({ title, headline: headline ?? '', subtitle: subtitle ?? '', kicker: kicker ?? '', organization: organization ?? '',
        passPercentage: Number(passPercentage), maxAttempts: Number(maxAttempts) });
      await this.load();
      this.flash('Datos del curso guardados.');
    } catch (e) {
      this.fail(e);
    }
  }

  // ---- secciones
  pickSection(id: number) {
    const s = this.data()?.sections.find(x => x.id === id);
    if (!s) return;
    this.selId.set(id);
    this.secTitle = s.title;
    this.secHtml = s.contentHtml;
    this.preview.set(false);
  }

  async saveSection(id: number) {
    try {
      const r = await this.api.updateSection(id, { title: this.secTitle.trim(), contentHtml: this.secHtml });
      this.secHtml = r.contentHtml; // muestra exactamente lo que guardó el servidor tras sanear
      await this.load();
      this.flash('Sección guardada.');
    } catch (e) {
      this.fail(e);
    }
  }

  async newSection() {
    try {
      const r = await this.api.createSection({ title: 'Nueva sección', contentHtml: '<div class="kick">Nueva sección</div><h2>Título</h2><p>Escribe aquí el contenido.</p>' });
      await this.load();
      this.pickSection(r.id);
    } catch (e) {
      this.fail(e);
    }
  }

  async deleteSection(id: number) {
    if (!confirm('¿Eliminar esta sección? Se perderá el registro de quién la revisó.')) return;
    try {
      await this.api.deleteSection(id);
      this.selId.set(null);
      await this.load();
      this.flash('Sección eliminada.');
    } catch (e) {
      this.fail(e);
    }
  }

  async moveSection(i: number, delta: number) {
    const ids = this.data()!.sections.map(s => s.id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    try {
      await this.api.reorderSections(ids);
      await this.load();
    } catch (e) {
      this.fail(e);
    }
  }

  // ---- evaluación
  pickGame(g: AdminGame) {
    this.gameEdit.set({ id: g.id, title: g.title, subtitle: g.subtitle, description: g.description });
  }

  async saveGame() {
    const g = this.gameEdit();
    if (!g) return;
    try {
      await this.api.updateGame(g.id, { title: g.title.trim(), subtitle: g.subtitle, description: g.description });
      this.gameEdit.set(null);
      await this.load();
      this.flash('Juego guardado.');
    } catch (e) {
      this.fail(e);
    }
  }

  pickQuestion(g: AdminGame, id: number) {
    const q = g.questions.find(x => x.id === id)!;
    this.draft.set({ id: q.id, gameId: g.id, prompt: q.prompt, explanation: q.explanation, reviewSectionId: q.reviewSectionId, options: q.options.map(o => ({ ...o })) });
  }

  newQuestion(g: AdminGame) {
    const template = g.questions[0]?.options.length && g.layoutRow ? g.questions[0].options.map(o => ({ text: o.text, isCorrect: false })) : [{ text: '', isCorrect: false }, { text: '', isCorrect: false }];
    template[0].isCorrect = true;
    this.draft.set({ id: null, gameId: g.id, prompt: '', explanation: '', reviewSectionId: null, options: template });
  }

  setCorrect(k: number) {
    this.draft()!.options.forEach((o, i) => (o.isCorrect = i === k));
  }

  async saveQuestion() {
    const q = this.draft();
    if (!q) return;
    const body = { prompt: q.prompt.trim(), explanation: q.explanation.trim(), reviewSectionId: q.reviewSectionId, options: q.options.map(o => ({ text: o.text.trim(), isCorrect: o.isCorrect })) };
    try {
      if (q.id) await this.api.updateQuestion(q.id, body);
      else q.id = (await this.api.createQuestion(q.gameId, body)).id;
      await this.load();
      this.flash('Pregunta guardada.');
    } catch (e) {
      this.fail(e);
    }
  }

  async deleteQuestion(id: number) {
    if (!confirm('¿Eliminar esta pregunta? Las respuestas históricas se conservan.')) return;
    try {
      await this.api.deleteQuestion(id);
      this.draft.set(null);
      await this.load();
      this.flash('Pregunta eliminada.');
    } catch (e) {
      this.fail(e);
    }
  }
}
