# Arquitectura

## Visión general

```mermaid
flowchart LR
  subgraph Navegador
    A[Angular SPA<br/>GitHub Pages]
  end
  subgraph Servidor
    B[API Express<br/>Render / Railway]
  end
  C[(PostgreSQL<br/>Neon / Supabase)]
  A -- HTTPS + JWT (Authorization)<br/>cookie HttpOnly solo para /api/auth --> B
  B -- SQL parametrizado, TLS --> C
```

- **SPA liviana:** ~104 kB comprimidos en la carga inicial. Cada área (colaborador, administración, acceso) se descarga
  solo cuando se usa. Imágenes con carga diferida (`loading="lazy"`).
- **API sin estado:** JWT de 15 minutos + token de refresco rotativo. Se puede escalar horizontalmente.
- **Rutas con hash** (`#/curso`): GitHub Pages no reescribe rutas, así que se evita el 404 al recargar.

## Estructura

```
backend/
  src/
    app.js              middleware de seguridad y montaje de rutas
    config.js           variables de entorno validadas al iniciar
    db.js               pool de PostgreSQL y transacciones
    middleware/         autenticación JWT, roles, anti-CSRF, manejo de errores
    lib/                contraseñas (Argon2id), tokens, saneamiento HTML, auditoría
    routes/             auth · learner · admin-users · admin-content · admin-stats · public
    services/course.js  consultas compartidas del curso
  scripts/db-init.js    esquema + contenido semilla + administrador inicial
  test/api.test.js      pruebas de integración y seguridad
database/
  schema.sql            esquema idempotente
  seed/course-content.json  contenido extraído del HTML original
frontend/src/app/
  core/                 API, autenticación, interceptor, guardas, saneamiento, CSV, backend demo
  features/auth         login, cambio de contraseña
  features/learner      contenedor del curso, sección, evaluación, certificado
    certificate/        diseño del certificado (lienzo 300 ppp), generador QR y PDF sin dependencias
  features/admin        estadísticas, usuarios, contenido, auditoría
  features/public       verificación de certificados
```

## Modelo de datos (3FN)

```mermaid
erDiagram
  roles ||--o{ users : asigna
  agencies ||--o{ users : agrupa
  users ||--o{ refresh_tokens : tiene
  courses ||--o{ course_sections : contiene
  courses ||--o{ quiz_games : contiene
  quiz_games ||--o{ quiz_questions : contiene
  quiz_questions ||--o{ quiz_options : ofrece
  course_sections |o--o{ quiz_questions : "se repasa en"
  users ||--o{ section_views : registra
  course_sections ||--o{ section_views : "vista por"
  users ||--o{ quiz_attempts : rinde
  quiz_attempts ||--o{ attempt_answers : contiene
  quiz_options ||--o{ attempt_answers : elegida
  quiz_attempts ||--o| certificates : emite
  users |o--o{ audit_log : actua
```

Decisiones clave:
- **Integridad en la base, no solo en el código:** `UNIQUE (attempt_id, question_id)` hace imposible cambiar una
  respuesta; índices únicos parciales impiden dos intentos en curso a la vez y dos intentos aprobados; otro impide dos
  opciones correctas por pregunta. El máximo de intentos (`courses.max_attempts`, 3 por defecto) se valida en una
  transacción que bloquea la fila del usuario, para que dos solicitudes simultáneas no creen un intento extra.
- **Reintentos:** al terminar un intento no aprobado se eliminan las `section_views` de las secciones vinculadas
  (`review_section_id`) a las preguntas falladas. El siguiente intento exige volver a tenerlas todas revisadas.
- **Histórico fiel:** `attempt_answers.is_correct` se congela al responder; editar una pregunta no altera notas pasadas.
  Las preguntas se dan de baja lógicamente (`is_active`).
- **Reinicio por el administrador:** los intentos pasan a `VOIDED` (quedan en el historial) y la persona recupera el
  total de intentos.
- **Tokens de refresco:** solo se guarda su hash SHA-256, agrupados por `family_id` para detectar reuso.
- **Vista `v_user_progress`:** concentra el reporte por persona para el tablero.
- **Mínimo privilegio:** la API se conecta con un usuario sin permisos de superusuario (ver
  [SEGURIDAD.md](SEGURIDAD.md#base-de-datos)).

## API REST

| Método y ruta | Rol | Descripción |
|---|---|---|
| `POST /api/auth/login` | público | Inicia sesión (límite de intentos y bloqueo de cuenta) |
| `POST /api/auth/refresh` · `logout` | cookie | Renueva o cierra sesión (exige `X-Requested-With`) |
| `POST /api/auth/change-password` · `GET /api/auth/me` | autenticado* | *Permitido también con clave temporal |
| `GET /api/course` · `GET /api/course/sections/:pos` · `POST …/:id/view` | autenticado | Curso y avance |
| `GET /api/evaluation` · `POST /api/evaluation/start` · `POST /api/evaluation/answers` | autenticado | Evaluación calificada en el servidor |
| `GET /api/certificate` | autenticado | Certificado propio |
| `GET /api/public/certificates/:code` | público | Verificación (datos mínimos) |
| `/api/admin/users…` · `/api/admin/agencies` | ADMIN | Usuarios, roles, claves, intentos |
| `/api/admin/content…` | ADMIN | Curso, secciones, juegos, preguntas |
| `GET /api/admin/stats` · `/stats/users/:id` · `/audit` | ADMIN | Estadísticas y auditoría |

## Certificado

El certificado se dibuja una sola vez en un lienzo A4 horizontal a 300 ppp (`certificate-art.ts`). Esa misma imagen
se muestra en pantalla, se descarga como PNG, se incrusta en un PDF de una página (`pdf.ts`, compresión sin pérdida)
y se imprime (mientras la pantalla está abierta, Ctrl+P imprime solo el certificado). Así no hay diferencias entre lo
que se ve y lo que se descarga. El QR (`qr.ts`, nivel M) apunta a `#/verificar/CÓDIGO`. No se agregan librerías ni
orígenes a la CSP: el logo es propio y las imágenes generadas son `data:`.

## Modo demo

`frontend/src/app/core/demo/demo-backend.ts` implementa el mismo contrato de la API dentro del navegador
(localStorage, PBKDF2 con WebCrypto). Se incluye **solo** en las configuraciones `demo` y `development-demo` mediante
`fileReplacements`. En las compilaciones de producción se reemplaza por un archivo vacío.

## Extender

- **Varios cursos:** el modelo ya tiene `courses`; habría que pasar `courseId` en las rutas del colaborador.
- **Correo:** enviar la contraseña temporal por correo en lugar de mostrarla (p. ej., con un proveedor SMTP).
- **SSO / Active Directory:** reemplazar `POST /auth/login` por OpenID Connect manteniendo los roles locales.
