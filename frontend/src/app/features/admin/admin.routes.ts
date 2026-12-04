import { Component } from '@angular/core';
import { RouterOutlet, Routes } from '@angular/router';
import { NavLink, TopbarComponent } from '../../shared/topbar.component';

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, TopbarComponent],
  template: `<app-topbar [links]="links" /><main class="admin-main"><router-outlet /></main>`
})
export class AdminShellComponent {
  readonly links: NavLink[] = [
    { path: '/admin', label: 'Estadísticas', exact: true },
    { path: '/admin/usuarios', label: 'Usuarios' },
    { path: '/admin/contenido', label: 'Contenido' },
    { path: '/admin/auditoria', label: 'Auditoría' },
    { path: '/curso', label: 'Ver curso' }
  ];
}

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    component: AdminShellComponent,
    children: [
      { path: '', loadComponent: () => import('./dashboard.component').then(m => m.DashboardComponent) },
      { path: 'usuarios', loadComponent: () => import('./users.component').then(m => m.UsersComponent) },
      { path: 'contenido', loadComponent: () => import('./content.component').then(m => m.ContentComponent) },
      { path: 'auditoria', loadComponent: () => import('./audit.component').then(m => m.AuditComponent) }
    ]
  }
];
