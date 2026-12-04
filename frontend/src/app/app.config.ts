import { ApplicationConfig, inject, LOCALE_ID, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsEc from '@angular/common/locales/es-EC';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withHashLocation, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth.interceptor';
import { AuthService } from './core/auth.service';
import { demoInterceptors } from './core/demo/demo-backend';

registerLocaleData(localeEsEc);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Fechas en español (Ecuador): «4 de diciembre de 2026».
    { provide: LOCALE_ID, useValue: 'es-EC' },
    // Rutas con hash (#/curso): GitHub Pages no admite reescrituras del lado del servidor.
    provideRouter(routes, withHashLocation(), withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, ...demoInterceptors])),
    // Antes de mostrar cualquier pantalla se intenta recuperar la sesión (cookie de refresco).
    provideAppInitializer(() => inject(AuthService).restore())
  ]
};
