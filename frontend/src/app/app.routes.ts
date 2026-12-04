import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService } from './core/auth.service';
import { adminGuard, authGuard, guestGuard, passwordChangeGuard } from './core/guards';

// Carga diferida por área: el colaborador nunca descarga el código del panel de administración.
export const routes: Routes = [
  { path: '', pathMatch: 'full', canActivate: [() => inject(Router).parseUrl(inject(AuthService).home())], children: [] },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./features/auth/login.component').then(m => m.LoginComponent) },
  {
    path: 'cambiar-clave',
    canActivate: [passwordChangeGuard],
    loadComponent: () => import('./features/auth/change-password.component').then(m => m.ChangePasswordComponent)
  },
  { path: 'verificar', loadComponent: () => import('./features/public/verify.component').then(m => m.VerifyComponent) },
  { path: 'verificar/:code', loadComponent: () => import('./features/public/verify.component').then(m => m.VerifyComponent) },
  {
    path: 'curso',
    canActivate: [authGuard],
    loadChildren: () => import('./features/learner/learner.routes').then(m => m.LEARNER_ROUTES)
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadChildren: () => import('./features/admin/admin.routes').then(m => m.ADMIN_ROUTES)
  },
  { path: '**', redirectTo: '' }
];
