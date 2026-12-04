import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Evaluation, Feedback } from '../../core/models';
import { CourseStore } from './course.store';

@Component({
  selector: 'app-evaluation',
  imports: [RouterLink],
  template: `
    <div class="kick">Evaluación del aprendizaje</div>
    <h2>Pon a prueba lo aprendido</h2>
    @if (ev(); as e) {
      <div class="g2" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">
        <div>
          <p>Son <b>{{ e.total }} preguntas en {{ e.games.length }} juegos</b>. Tienes hasta <b>{{ e.maxAttempts }} {{ e.maxAttempts === 1 ? 'intento' : 'intentos' }}</b>:
            en cada uno, al elegir una respuesta queda registrada y no se puede cambiar. Apruebas con al menos el
            <b>{{ e.passPercentage }} %</b> ({{ e.needed }} aciertos).</p>
          @if (mode() === 'test') {
            <p><span class="chip warn">Intento {{ e.attemptsUsed }} de {{ e.maxAttempts }} en curso</span></p>
          }

          @if (mode() === 'start' || mode() === 'failed') {
            @if (e.canStart) {
              <p class="muted">Rendirás como <b>{{ auth.user()?.fullName }}</b>{{ auth.user()?.agency ? ' · ' + auth.user()?.agency : '' }}.</p>
              <button class="btn fill" (click)="start()" [disabled]="busy()">
                {{ e.attemptsUsed === 0 ? 'Comenzar evaluación' : 'Comenzar intento ' + (e.attemptsUsed + 1) + ' de ' + e.maxAttempts }}
              </button>
            } @else if (e.blockedReason === 'NO_ATTEMPTS_LEFT') {
              <div class="alert danger">Usaste los <b>{{ e.maxAttempts }} intentos</b> sin alcanzar el puntaje mínimo.
                Comunícate con un administrador para que te habilite nuevos intentos.</div>
            } @else if (e.blockedReason === 'SECTIONS_PENDING') {
              @if (mode() === 'failed' && e.reviewSections.length) {
                <div class="alert warn">
                  Para el intento {{ e.attemptsUsed + 1 }} de {{ e.maxAttempts }}, vuelve a revisar las secciones de las preguntas que fallaste
                  (su avance se reinició):
                  <ul class="ck" style="margin-top:8px">
                    @for (s of e.reviewSections; track s.id) {
                      <li><a [routerLink]="['/curso/seccion', s.position]">{{ s.title }}</a> {{ s.viewed ? '✓ revisada' : '' }}</li>
                    }
                  </ul>
                  @if (e.pendingSections > reviewPending()) { <p style="margin:6px 0 0">Además tienes otras {{ e.pendingSections - reviewPending() }} secciones sin revisar.</p> }
                </div>
              } @else {
                <div class="alert warn">Te faltan <b>{{ e.pendingSections }}</b> secciones por revisar. Recórrelas para habilitar la evaluación.</div>
              }
            }
          }
          <div class="error" role="alert">{{ error() }}</div>
        </div>
        <div class="soft" aria-live="polite">
          <div class="num">{{ score().ok }} / {{ e.total }}</div>
          <div style="font-size:14px;color:#666">
            {{ mode() === 'failed' ? 'Resultado del intento ' + e.attemptsUsed : 'Respondidas ' + score().done + ' de ' + e.total }} · apruebas con {{ e.needed }}
          </div>
          <div style="font-size:14px;color:#666;margin-top:4px">Intentos usados: {{ e.attemptsUsed }} de {{ e.maxAttempts }}</div>
        </div>
      </div>

      @if (mode() === 'failed' || mode() === 'passed') {
        <div id="res" [class]="mode() === 'passed' ? 'redb' : 'card'" style="margin-top:22px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px">
          @if (e.attempt; as a) {
            <div>
              <h2 [style.color]="a.passed ? '#fff' : 'var(--red)'">{{ a.passed ? '¡Evaluación aprobada!' : 'Evaluación no aprobada' }}</h2>
              <p style="font:700 22px Poppins">{{ a.score }} de {{ a.total }} aciertos · {{ pct() }} %</p>
              @if (a.passed) {
                <p>Dominas el protocolo. Gracias por tu compromiso con cada socio.</p>
                <a class="btn" routerLink="/curso/certificado">Ver y descargar mi certificado</a>
              } @else if (e.attemptsLeft > 0) {
                <p>Te {{ e.attemptsLeft === 1 ? 'queda 1 intento' : 'quedan ' + e.attemptsLeft + ' intentos' }}. Repasa las secciones indicadas y vuelve a intentarlo.</p>
              } @else {
                <p>No te quedan intentos. Un administrador puede habilitarte nuevos.</p>
              }
            </div>
            <div>
              @for (g of e.games; track g.id; let k = $index) {
                <p style="margin:0 0 4px"><b>Juego {{ k + 1 }}:</b> {{ g.title }} · {{ okIn(k) }}/{{ g.questions.length }}</p>
              }
              @if (mode() === 'failed') { <p class="hint" style="margin-top:10px">Abajo puedes revisar tus respuestas de este intento.</p> }
            </div>
          }
        </div>
      }

      <div class="gtabs" role="tablist">
        @for (g of e.games; track g.id; let k = $index) {
          <button class="gtab" role="tab" [class.active]="mode() !== 'start' && tab() === k" [attr.aria-selected]="tab() === k"
                  [disabled]="mode() === 'start'" (click)="tab.set(k)">
            <b>Juego {{ k + 1 }} · {{ g.title }}</b><span>{{ g.subtitle }} · {{ answeredIn(k) }}/{{ g.questions.length }}</span>
          </button>
        }
      </div>

      @if (mode() === 'start') {
        <div class="card">
          <h3>Antes de empezar</h3>
          <ul class="ck">
            <li>Lee con calma: cada respuesta queda registrada al elegirla.</li>
            <li>Si te equivocas, verás la respuesta correcta y la sección del manual que debes repasar.</li>
            <li>Si no apruebas, se reinicia el avance de las secciones que fallaste: repásalas y podrás volver a intentarlo
              (hasta {{ e.maxAttempts }} intentos en total).</li>
            <li>Puedes salir y continuar después: tu avance queda guardado.</li>
          </ul>
        </div>
      } @else if (game(); as g) {
        @if (question(); as q) {
          <div class="game">
            <div class="case">
              @if (fb(); as f) { <span class="stamp" [class.ok]="f.isCorrect" [class.no]="!f.isCorrect">{{ f.isCorrect ? 'Correcto' : 'Incorrecto' }}</span> }
              <div class="meta"><span>Juego {{ tab() + 1 }} · Caso {{ cur() + 1 }} de {{ g.questions.length }}</span><span>{{ okIn(tab()) }} aciertos</span></div>
              <p class="q">{{ g.quote ? '“' + q.prompt + '”' : q.prompt }}</p>
              <div class="opts" [class.row]="g.layoutRow">
                @for (o of q.options; track o.id) {
                  <button class="opt" [class.right]="fb()?.correctOptionId === o.id" [class.wrong]="fb()?.optionId === o.id && !fb()?.isCorrect"
                          [disabled]="!!fb() || mode() !== 'test' || busy()" (click)="choose(q.id, o.id)">{{ o.text }}</button>
                }
              </div>
              @if (fb(); as f) {
                <div class="why">
                  <b>{{ f.isCorrect ? 'Bien. ' : 'Respuesta correcta: ' + correctText() + '. ' }}</b>{{ f.explanation }}
                  @if (f.reviewPosition !== null) {
                    <a class="link" [routerLink]="['/curso/seccion', f.reviewPosition]">Repasar «{{ f.reviewTitle }}»</a>
                  }
                </div>
              }
              <div class="pager" style="margin-top:18px;padding-top:0;border:0">
                <button class="btn" [disabled]="cur() === 0" (click)="move(-1)">Anterior</button>
                <button class="btn fill" [disabled]="(!fb() && mode() === 'test') || busy()" (click)="move(1)">{{ nextLabel() }}</button>
              </div>
            </div>
            <div class="soft">
              <h3>{{ g.title }}</h3>
              <p style="font-size:15px;color:#555">{{ g.description }}</p>
              <div class="dots">
                @for (qq of g.questions; track qq.id; let j = $index) {
                  <button class="dot" [class.cur]="j === cur()" [class.ok]="answers().get(qq.id)?.isCorrect === true"
                          [class.no]="answers().get(qq.id)?.isCorrect === false" (click)="setCur(j)" [attr.aria-label]="'Caso ' + (j + 1)">{{ j + 1 }}</button>
                }
              </div>
            </div>
          </div>
        }
      }
    } @else {
      <p class="muted">{{ error() || 'Cargando evaluación…' }}</p>
    }
  `
})
export class EvaluationComponent {
  private api = inject(ApiService);
  private store = inject(CourseStore);
  protected auth = inject(AuthService);

  readonly ev = signal<Evaluation | null>(null);
  readonly answers = signal(new Map<number, Feedback>());
  readonly tab = signal(0);
  readonly curs = signal<number[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');

  /** start: sin intentos · test: intento en curso · passed / failed: último intento terminado. */
  readonly mode = computed(() => {
    const a = this.ev()?.attempt;
    if (!a) return 'start';
    if (a.status === 'IN_PROGRESS') return 'test';
    return a.passed ? 'passed' : 'failed';
  });
  readonly game = computed(() => this.ev()?.games[this.tab()] ?? null);
  readonly cur = computed(() => this.curs()[this.tab()] ?? 0);
  readonly question = computed(() => this.game()?.questions[this.cur()] ?? null);
  readonly fb = computed(() => {
    const q = this.question();
    return q ? this.answers().get(q.id) ?? null : null;
  });
  readonly correctText = computed(() => this.question()?.options.find(o => o.id === this.fb()?.correctOptionId)?.text ?? '');
  readonly score = computed(() => {
    const list = [...this.answers().values()];
    return { ok: list.filter(a => a.isCorrect).length, done: list.length };
  });
  readonly reviewPending = computed(() => this.ev()?.reviewSections.filter(s => !s.viewed).length ?? 0);
  readonly pct = computed(() => {
    const a = this.ev()?.attempt;
    return a?.total ? Math.round(((a.score ?? 0) / a.total) * 100) : 0;
  });
  readonly nextLabel = computed(() => {
    const g = this.game();
    const games = this.ev()?.games.length ?? 0;
    if (!g || this.cur() < g.questions.length - 1) return 'Siguiente';
    return this.tab() < games - 1 ? `Ir al juego ${this.tab() + 2}` : 'Ver resultado';
  });

  constructor() {
    this.load(true);
  }

  answeredIn = (k: number) => this.ev()?.games[k].questions.filter(q => this.answers().has(q.id)).length ?? 0;
  okIn = (k: number) => this.ev()?.games[k].questions.filter(q => this.answers().get(q.id)?.isCorrect).length ?? 0;

  /** @param reposition ubica a la persona en la primera pregunta sin responder. */
  private async load(reposition: boolean) {
    try {
      const e = await this.api.evaluation();
      this.ev.set(e);
      this.answers.set(new Map(e.answers.map(a => [a.questionId, a])));
      if (reposition) {
        this.curs.set(e.games.map(g => Math.max(0, g.questions.findIndex(q => !this.answers().has(q.id)))));
        const firstOpen = e.games.findIndex(g => g.questions.some(q => !this.answers().has(q.id)));
        this.tab.set(firstOpen < 0 ? 0 : firstOpen);
      }
    } catch (err) {
      this.error.set(errorMessage(err, 'No se pudo cargar la evaluación.'));
    }
  }

  async start() {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.startEvaluation();
      await this.load(true);
      await this.store.load();
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  async choose(questionId: number, optionId: number) {
    if (this.busy() || this.answers().has(questionId)) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await this.api.answer(questionId, optionId);
      this.answers.update(m => new Map(m).set(questionId, r.feedback));
      this.ev.update(e => (e ? { ...e, attempt: r.attempt } : e));
      if (r.attempt.status === 'FINISHED') {
        // Recarga intentos restantes y secciones a repasar; el menú lateral refleja el avance reiniciado.
        await Promise.all([this.load(false), this.store.load()]);
        setTimeout(() => document.getElementById('res')?.scrollIntoView({ behavior: 'smooth' }));
      }
    } catch (err) {
      this.error.set(errorMessage(err));
      await this.load(true);
    } finally {
      this.busy.set(false);
    }
  }

  setCur(j: number) {
    this.curs.update(c => c.map((v, i) => (i === this.tab() ? j : v)));
  }

  move(delta: number) {
    const g = this.game();
    if (!g) return;
    const next = this.cur() + delta;
    if (next >= g.questions.length) {
      const games = this.ev()!.games;
      if (this.tab() < games.length - 1) this.tab.set(this.tab() + 1);
      else document.getElementById('res')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    this.setCur(Math.max(0, next));
  }
}
