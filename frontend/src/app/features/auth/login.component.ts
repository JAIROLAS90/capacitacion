import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DEMO_ADMIN, isDemo, resetDemo } from '../../core/demo/demo-backend';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <form class="auth-card" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <img class="logo" src="assets/course/logo.png" alt="Vis Andes" />
        <div class="kick">Plataforma de capacitación</div>
        <h2>Iniciar sesión</h2>
        @if (expirada()) { <div class="alert info">Tu sesión expiró. Vuelve a ingresar.</div> }
        @if (demo) {
          <div class="alert warn">
            <b>Modo demostración</b> (sin servidor; los datos quedan solo en este navegador).<br />
            Administrador: <code>{{ demoAdmin.username }}</code> / <code>{{ demoAdmin.password }}</code>
          </div>
        }
        <div class="field">
          <label for="u">Usuario</label>
          <input id="u" formControlName="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" />
        </div>
        <div class="field">
          <label for="p">Contraseña</label>
          <div class="row" style="flex-wrap:nowrap">
            <input id="p" class="input" [type]="show() ? 'text' : 'password'" formControlName="password" autocomplete="current-password" maxlength="128" />
            <button type="button" class="btn ghost sm" (click)="show.set(!show())" [attr.aria-pressed]="show()">{{ show() ? 'Ocultar' : 'Ver' }}</button>
          </div>
        </div>
        <div class="error" role="alert">{{ error() }}</div>
        <button class="btn fill" style="width:100%" [disabled]="form.invalid || busy()">{{ busy() ? 'Ingresando…' : 'Ingresar' }}</button>
        <p class="hint" style="margin-top:16px">¿Olvidaste tu contraseña? Solicita a un administrador que la restablezca.</p>
        <p class="hint"><a routerLink="/verificar">Verificar un certificado</a>
          @if (demo) { · <button type="button" class="link" (click)="reset()">Reiniciar datos de la demo</button> }
        </p>
      </form>
    </div>
  `
})
export class LoginComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  readonly expirada = input<string>();
  readonly demo = isDemo;
  readonly demoAdmin = DEMO_ADMIN;
  readonly show = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly form = inject(FormBuilder).nonNullable.group({
    username: ['', [Validators.required, Validators.maxLength(40)]],
    password: ['', [Validators.required, Validators.maxLength(128)]]
  });

  async submit() {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const { username, password } = this.form.getRawValue();
      const user = await this.auth.login(username.trim(), password);
      await this.router.navigateByUrl(this.auth.home(user));
    } catch (e) {
      this.error.set(errorMessage(e, 'No se pudo iniciar sesión'));
      this.form.controls.password.reset();
    } finally {
      this.busy.set(false);
    }
  }

  reset() {
    if (confirm('¿Borrar todos los datos de la demostración y empezar de cero?')) {
      resetDemo();
      location.reload();
    }
  }
}
