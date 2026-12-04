import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

const match = (g: AbstractControl): ValidationErrors | null =>
  g.get('newPassword')?.value === g.get('confirm')?.value ? null : { mismatch: true };

@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule],
  template: `
    <div class="auth-page">
      <form class="auth-card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <img class="logo" src="assets/course/logo.png" alt="Vis Andes" />
        <h2>Cambia tu contraseña</h2>
        @if (auth.user()?.mustChangePassword) {
          <div class="alert warn">Es tu primer ingreso o tu contraseña fue restablecida. Por seguridad, define una contraseña personal.</div>
        }
        <div class="field">
          <label for="c">Contraseña actual (temporal)</label>
          <input id="c" type="password" formControlName="currentPassword" autocomplete="current-password" maxlength="128" />
        </div>
        <div class="field">
          <label for="n">Nueva contraseña</label>
          <input id="n" type="password" formControlName="newPassword" autocomplete="new-password" maxlength="128" />
        </div>
        <ul class="hint" style="margin:-6px 0 12px">
          @for (r of rules(); track r.text) {
            <li [style.color]="r.ok ? 'var(--ok)' : null">{{ r.ok ? '✓' : '•' }} {{ r.text }}</li>
          }
        </ul>
        <div class="field">
          <label for="r">Repite la nueva contraseña</label>
          <input id="r" type="password" formControlName="confirm" autocomplete="new-password" maxlength="128" />
        </div>
        <div class="error" role="alert">{{ error() || (form.errors?.['mismatch'] && form.get('confirm')?.dirty ? 'Las contraseñas no coinciden' : '') }}</div>
        <div class="row">
          <button class="btn fill" [disabled]="form.invalid || !allOk() || busy()">{{ busy() ? 'Guardando…' : 'Guardar contraseña' }}</button>
          <span class="spacer"></span>
          <button type="button" class="btn ghost" (click)="auth.logout()">Salir</button>
        </div>
      </form>
    </div>
  `
})
export class ChangePasswordComponent {
  protected auth = inject(AuthService);
  private router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly form = inject(FormBuilder).nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
      confirm: ['', Validators.required]
    },
    { validators: match }
  );
  private pwd = toSignal(this.form.controls.newPassword.valueChanges, { initialValue: '' });

  // Retroalimentación inmediata; la política real se valida en el servidor.
  readonly rules = computed(() => {
    const p = this.pwd();
    const user = this.auth.user()?.username?.toLowerCase() ?? '';
    return [
      { text: 'Al menos 12 caracteres', ok: p.length >= 12 },
      { text: 'Mayúsculas y minúsculas', ok: /[A-ZÁÉÍÓÚÑ]/.test(p) && /[a-záéíóúñ]/.test(p) },
      { text: 'Al menos un número', ok: /\d/.test(p) },
      { text: 'No contiene tu usuario', ok: !!p && !(user && p.toLowerCase().includes(user)) }
    ];
  });
  readonly allOk = computed(() => this.rules().every(r => r.ok));

  async submit() {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { currentPassword, newPassword } = this.form.getRawValue();
      await this.auth.changePassword(currentPassword, newPassword);
      await this.router.navigateByUrl(this.auth.home());
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
