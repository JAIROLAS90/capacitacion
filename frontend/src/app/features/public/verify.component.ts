import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';

@Component({
  selector: 'app-verify',
  imports: [FormsModule, RouterLink, DatePipe],
  template: `
    <div class="auth-page">
      <div class="auth-card">
        <img class="logo" src="assets/course/logo.png" alt="Vis Andes" />
        <h2>Verificar certificado</h2>
        <form class="row" (ngSubmit)="go()">
          <label class="sr-only" for="code">Código</label>
          <input id="code" class="input" style="flex:1;text-transform:uppercase" name="code" [(ngModel)]="value" maxlength="12"
                 placeholder="Código de 12 caracteres" autocomplete="off" />
          <button class="btn fill">Verificar</button>
        </form>
        @if (loading()) { <p class="muted" style="margin-top:14px">Verificando…</p> }
        @if (result(); as r) {
          <div class="alert info" style="margin-top:16px;border-color:var(--ok);background:var(--okbg)">
            <b style="color:var(--ok)">✓ Certificado válido</b><br />
            {{ r.fullName }} aprobó <b>{{ r.courseTitle }}</b> el {{ r.issuedAt | date: 'longDate' }}.
          </div>
        }
        @if (notFound()) { <div class="alert danger" style="margin-top:16px">No existe un certificado con ese código.</div> }
        <p class="hint" style="margin-top:16px"><a routerLink="/login">Ir a la plataforma</a></p>
      </div>
    </div>
  `
})
export class VerifyComponent {
  private api = inject(ApiService);
  private router = inject(Router);
  readonly code = input<string>();
  value = '';
  readonly loading = signal(false);
  readonly notFound = signal(false);
  readonly result = signal<{ fullName: string; courseTitle: string; issuedAt: string } | null>(null);

  constructor() {
    effect(() => {
      const c = this.code();
      if (c) {
        this.value = c;
        this.check(c);
      }
    });
  }

  go() {
    const c = this.value.trim().toUpperCase();
    if (/^[A-Z2-9]{12}$/.test(c)) this.router.navigate(['/verificar', c]);
    else this.notFound.set(true);
  }

  private async check(code: string) {
    this.loading.set(true);
    this.notFound.set(false);
    this.result.set(null);
    try {
      this.result.set(await this.api.verifyCertificate(code));
    } catch {
      this.notFound.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
