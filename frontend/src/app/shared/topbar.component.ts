import { Component, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { isDemo } from '../core/demo/demo-backend';

export interface NavLink {
  path: string;
  label: string;
  exact?: boolean;
}

@Component({
  selector: 'app-topbar',
  imports: [RouterLink, RouterLinkActive],
  template: `
    @if (demo) { <div class="demo-banner">Modo demostración · los datos se guardan solo en este navegador y no son seguros</div> }
    <header class="topbar">
      <div class="in">
        <a routerLink="/"><img src="assets/course/logo.png" alt="Inicio" /></a>
        <nav class="links" aria-label="Principal">
          @for (l of links(); track l.path) {
            <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!l.exact }">{{ l.label }}</a>
          }
        </nav>
        <span class="spacer"></span>
        @if (auth.user(); as u) {
          <div class="who"><b>{{ u.fullName }}</b><span class="muted">{{ u.role === 'ADMIN' ? 'Administrador' : u.agency || 'Colaborador' }}</span></div>
          <a class="btn ghost sm" routerLink="/cambiar-clave" title="Cambiar contraseña">Clave</a>
          <button class="btn sm" (click)="auth.logout()">Salir</button>
        }
      </div>
    </header>
  `
})
export class TopbarComponent {
  protected auth = inject(AuthService);
  readonly links = input<NavLink[]>([]);
  readonly demo = isDemo;
}
