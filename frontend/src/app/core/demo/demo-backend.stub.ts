// Sustituye a demo-backend.ts en las compilaciones conectadas a la API real:
// así el código y los datos del modo demo no llegan al paquete de producción.
import { HttpInterceptorFn } from '@angular/common/http';

export const DEMO_ADMIN = { username: '', password: '' };
export const demoInterceptors: HttpInterceptorFn[] = [];
export const isDemo = false;
export function resetDemo() {}
