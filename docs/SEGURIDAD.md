# Seguridad

## Controles aplicados (OWASP Top 10, 2021)

| Riesgo | Controles |
|---|---|
| **A01 Control de acceso** | Rol verificado en el servidor en cada petición (`requireRole`). El usuario se relee de la BD en cada petición: desactivar, cambiar rol o contraseña revoca sesiones al instante (`token_version`). La calificación ocurre solo en el servidor; las respuestas correctas nunca se envían al colaborador. Una opción se valida contra su pregunta y su curso. No es posible quitarse el rol de admin ni dejar el sistema sin administradores. |
| **A02 Fallos criptográficos** | Contraseñas con **Argon2id** (m=19 MiB, t=2, p=1, parámetros OWASP). JWT HS256 con secreto de 32+ caracteres, algoritmo fijado, `iss`/`aud` verificados, 15 min de vida. Tokens de refresco aleatorios de 384 bits, guardados como hash SHA-256. HSTS en producción. TLS a la base (`DATABASE_SSL`). |
| **A03 Inyección** | **SQL:** el 100 % de las consultas usan parámetros (`$1`, `$2`); no hay concatenación. **XSS:** el HTML que editan los administradores se sanea en el servidor (`sanitize-html` con lista blanca estricta: sin `<script>`, `on*`, `javascript:`, `data:`, `url()` en estilos) y otra vez en el navegador con DOMPurify antes de mostrarlo. El resto del texto lo escapa Angular. **CSV:** se neutraliza la inyección de fórmulas al exportar. |
| **A04 Diseño inseguro** | Máximo de intentos validado en el servidor dentro de una transacción con bloqueo; índices únicos impiden dos intentos en curso o dos aprobados. Respuesta inmutable (clave primaria). Contraseña temporal aleatoria, mostrada una vez, con cambio obligatorio forzado por la API. |
| **A05 Configuración** | `helmet` (CSP `default-src 'none'` en la API, `X-Content-Type-Options`, `frame-ancestors 'none'`…). CORS con lista blanca explícita. CSP en el frontend: solo scripts propios, `connect-src` limitado a la API. Errores genéricos, sin trazas. `x-powered-by` desactivado. Límite de 300 kB por petición. |
| **A06 Componentes vulnerables** | `npm audit` sin vulnerabilidades en backend y frontend; el workflow falla si aparece una alta. Pocas dependencias directas. |
| **A07 Autenticación** | Bloqueo tras 5 intentos fallidos (15 min) + límite de 10 intentos por IP y usuario. Mensaje genérico y tiempo constante (hash ficticio) para no revelar si un usuario existe. Rotación de refresco con **detección de reuso**: si se reutiliza un token robado, se revoca toda la familia. Cookie `HttpOnly`, `Secure` y `SameSite`. Token de acceso solo en memoria (no en `localStorage`). |
| **A08 Integridad de datos** | Validación con Zod de todo lo que entra. Transacciones con `SELECT … FOR UPDATE` en operaciones críticas. |
| **A09 Registro y monitoreo** | `audit_log` registra inicios de sesión (exitosos y fallidos), bloqueos, reuso de tokens y cada cambio administrativo, con IP. Nunca registra contraseñas ni tokens. Visible en *Administración › Auditoría*. |
| **A10 SSRF** | La API no hace peticiones salientes a URLs que envíe el usuario. |

**CSRF:** las rutas protegidas usan `Authorization: Bearer` (un sitio externo no puede enviarlo). Las únicas rutas
con cookie (`/auth/refresh` y `/auth/logout`) exigen la cabecera `X-Requested-With`, que obliga a pasar el preflight de
CORS con la lista blanca.

## Pruebas de seguridad automatizadas

`cd backend && npm test` (también en cada push mediante GitHub Actions, con PostgreSQL real):

- Credenciales incorrectas: mensaje idéntico exista o no el usuario.
- Inyección SQL en el login (`' OR '1'='1' --`).
- Cambio de contraseña obligatorio, política de contraseñas y revocación del token anterior.
- JWT con `alg: none` y JWT con `sub` alterado.
- Un colaborador no accede a `/api/admin/*`; sin token responde 401.
- XSS: `<script>`, `onerror`, `javascript:` y `url()` se eliminan al guardar contenido.
- Evaluación: requiere leer todo, no filtra respuestas, rechaza opciones de otra pregunta, no permite cambiar respuestas.
- Refresco: sin cabecera anti-CSRF → 403; rotación; reuso detectado → toda la familia revocada.
- Desactivar a un usuario invalida su sesión al instante.
- Bloqueo de la cuenta tras 5 intentos fallidos.
- Reintentos: al reprobar se reinician exactamente las secciones falladas, no se puede reintentar sin repasarlas, no
  existe un 4.º intento y el reinicio del administrador devuelve los 3 intentos conservando el historial.

Además se probó el flujo completo en el navegador (Edge), en modo demo y contra la API real con orígenes distintos:
el `<img onerror>` inyectado nunca se ejecutó y la CSP bloqueó el intento.

## Base de datos

En producción, la API no debe conectarse como superusuario. Ejecuta una vez como administrador de la base:

```sql
CREATE ROLE capacitacion_api LOGIN PASSWORD 'clave-larga-aleatoria';
GRANT CONNECT ON DATABASE capacitacion TO capacitacion_api;
GRANT USAGE ON SCHEMA public TO capacitacion_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO capacitacion_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO capacitacion_api;
REVOKE UPDATE, DELETE ON audit_log FROM capacitacion_api;   -- auditoría de solo inserción
```

Usa el usuario propietario (en Docker, `capacitacion_app`) solo para `npm run db:init` y el usuario `capacitacion_api` en `DATABASE_URL` de la API (verificado: las 12 pruebas pasan con este usuario y no puede borrar la auditoría ni modificar tablas).

## Lista para pasar a producción

- [ ] `NODE_ENV=production`, `JWT_SECRET` aleatorio de 48+ bytes, guardado en el gestor de secretos del proveedor.
- [ ] `CORS_ORIGINS` con el origen exacto del frontend (sin `*`).
- [ ] Mismo dominio para frontend y API si es posible → `COOKIE_SAMESITE=strict`.
- [ ] Usuario de base con privilegios mínimos (arriba) y `DATABASE_SSL=true`.
- [ ] `TRUST_PROXY=1` detrás del proxy de Render/Railway (para que el límite de intentos use la IP real).
- [ ] Cambiar la contraseña temporal del admin inicial y crear un segundo administrador.
- [ ] Respaldos automáticos de la base (Neon y Supabase los incluyen).
- [ ] Revisar *Auditoría* periódicamente, en especial «Reuso de sesión detectado» y «Cuenta bloqueada».

## Limitaciones conocidas

- **Modo demo:** no es seguro por diseño (los datos están en el navegador). Solo para probar la experiencia.
- **CSP con `style-src 'unsafe-inline'`:** necesario porque el contenido del manual usa estilos en línea; el riesgo se
  mitiga porque esos estilos se filtran (sin `url()` ni `expression`) y los scripts en línea siguen bloqueados.
- **GitHub Pages no permite cabeceras HTTP propias:** la CSP va en una etiqueta `<meta>` (no admite
  `frame-ancestors`). Con un dominio propio detrás de un CDN (p. ej., Cloudflare) se pueden agregar cabeceras reales.
