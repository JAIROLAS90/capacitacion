import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { API } from './api.service';
import { AuthService } from './auth.service';

const AUTH_ROUTES = ['/auth/login', '/auth/refresh', '/auth/logout'];

/**
 * Adjunta el JWT, envía la cookie de refresco (withCredentials) y la cabecera anti-CSRF.
 * Ante un 401 intenta renovar la sesión una sola vez; si falla, vuelve al login.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(API)) return next(req);
  const auth = inject(AuthService);
  const router = inject(Router);
  const isAuthRoute = AUTH_ROUTES.some(r => req.url.startsWith(API + r));

  const withAuth = () => {
    const token = auth.accessToken;
    return req.clone({
      withCredentials: true,
      setHeaders: { 'X-Requested-With': 'fetch', ...(token && !isAuthRoute ? { Authorization: `Bearer ${token}` } : {}) }
    });
  };

  return next(withAuth()).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !isAuthRoute && auth.accessToken) {
        return from(auth.refresh()).pipe(
          switchMap(ok => {
            if (ok) return next(withAuth());
            router.navigate(['/login'], { queryParams: { expirada: 1 } });
            return throwError(() => err);
          })
        );
      }
      if (err.status === 403 && err.error?.code === 'PASSWORD_CHANGE_REQUIRED') {
        router.navigate(['/cambiar-clave']);
      }
      return throwError(() => err);
    })
  );
};
