# Plataforma de Capacitación · Protocolo de Atención al Cliente

Convierte el manual HTML *«La experiencia que fideliza»* en una pequeña plataforma de capacitación con usuarios,
avance guardado, evaluación calificada en el servidor, certificado verificable y panel de administración.

| Capa | Tecnología | Carpeta |
|---|---|---|
| Frontend | Angular 21 (standalone, signals, zoneless, carga diferida) | [frontend/](frontend/) |
| Backend | Node.js 20+ · Express 5 · JWT · Argon2id · Zod | [backend/](backend/) |
| Base de datos | PostgreSQL 14+ (normalizada, 3FN) | [database/](database/) |
| Despliegue | GitHub Pages (frontend) · Render/Railway (API) · Neon/Supabase (BD) | [.github/workflows/](.github/workflows/) |

> El HTML original se conserva como referencia. Su contenido (10 secciones, 3 juegos y 27 preguntas) se extrajo a
> [database/seed/course-content.json](database/seed/course-content.json) y las 31 imágenes a
> [frontend/public/assets/course/](frontend/public/assets/course/).

## Pantallas

**Colaborador:** inicio de sesión → cambio obligatorio de contraseña (primer ingreso) → curso por secciones con avance
guardado → evaluación de 3 juegos (retroalimentación inmediata, hasta 3 intentos) → certificado profesional (A4 horizontal,
300 ppp) con sello, código y QR de verificación, descargable en PDF o PNG e imprimible en una sola hoja.
Si no aprueba, se reinicia el avance de las secciones vinculadas a las preguntas que falló; al repasarlas se habilita
automáticamente el siguiente intento. Al agotar los intentos, solo un administrador puede reiniciarlos.

**Administrador:** estadísticas (resumen, avance por agencia, preguntas con más errores, detalle por persona, exportación
CSV) · usuarios y roles (crear, cambiar rol o agencia, activar/desactivar, restablecer contraseña, reiniciar intentos,
eliminar) · editor de contenido (secciones HTML con vista previa, orden, preguntas y opciones) · registro de auditoría.

**Público:** verificación de certificados en `#/verificar/CODIGO`.

## Importante: GitHub Pages solo sirve archivos estáticos

GitHub Pages **no puede ejecutar Node.js ni una base de datos**. Por eso el proyecto ofrece dos modos de publicación:

| Modo | Qué se publica | Para qué sirve | ¿Seguro? |
|---|---|---|---|
| **Demo** (por defecto) | Solo el frontend; un backend simulado corre en el navegador (localStorage) | Probar pantallas y flujo en GitHub Pages sin servidor | **No.** Cada persona ve solo sus datos locales y puede manipularlos |
| **Producción** | Frontend en GitHub Pages + API Node en Render + PostgreSQL en Neon | Uso real con colaboradores | Sí: toda la seguridad se aplica en el servidor |

El código del modo demo y las respuestas del curso **no se incluyen** en la compilación de producción (se verificó).

## Inicio rápido

### 1. Probar el modo demo en tu equipo (sin base de datos)
```bash
cd frontend
npm install
npm run start:demo        # http://localhost:4200  ·  admin / Admin-Demo-2026
```

### 2. Ejecutar todo en local (API + PostgreSQL)
```bash
docker compose up -d                 # PostgreSQL 17 en 127.0.0.1:5433 (cámbialo con DB_PORT si está ocupado)

cd backend
cp .env.example .env                 # completa JWT_SECRET (instrucciones en el archivo)
npm install
npm run db:init                      # crea tablas, carga el curso e imprime la clave temporal del admin
npm run dev                          # http://localhost:3000
npm test                             # 13 pruebas de integración y seguridad

cd ../frontend
npm install
npm start                            # http://localhost:4200 (proxy /api → :3000)
```

### 3. Publicar en GitHub Pages (pre-producción)

> **Antes de subir:** con el plan gratuito de GitHub, Pages solo funciona en repositorios **públicos**. Todo lo que
> subas (manual, imágenes, preguntas) quedará visible. Si el contenido es interno, usa un plan de pago (Pages en
> repositorio privado) o publica solo una versión de prueba del contenido.

1. Instala [Git](https://git-scm.com/download/win) y crea un repositorio vacío en GitHub (p. ej. `capacitacion`), sin
   README ni `.gitignore`.
2. Desde la carpeta del proyecto:
   ```bash
   git init -b main
   git add .
   git status                 # comprueba que NO aparezcan backend/.env, node_modules ni dist
   git commit -m "Plataforma de capacitación"
   git remote add origin https://github.com/TU-USUARIO/capacitacion.git
   git push -u origin main
   ```
3. En GitHub: *Settings › Pages › Build and deployment › Source:* **GitHub Actions**.
4. En *Actions* verás el flujo **CI y GitHub Pages**: pruebas del backend con PostgreSQL real, auditoría de
   dependencias, compilación y publicación en `https://TU-USUARIO.github.io/capacitacion/` (unos 3 minutos).
   - Sin más configuración se publica el **modo demo**: entra con `admin / Admin-Demo-2026`. Los datos se guardan
     en el navegador de cada persona (sirve para validar pantallas, flujo, intentos y certificado).
   - Para pruebas con usuarios reales y datos compartidos, sigue el paso 4.
   - *Run workflow* permite volver a publicar a mano y forzar el modo demo aunque exista `API_URL`.

### 4. Pre-producción con la API real (gratuito)
1. **Base de datos:** crea un proyecto en [Neon](https://neon.tech) o [Supabase](https://supabase.com) y copia la cadena
   de conexión (`postgres://…?sslmode=require`).
2. **Cargar el esquema** desde tu equipo (Render gratuito no ofrece consola):
   ```powershell
   cd backend
   $env:DATABASE_URL = "postgres://usuario:clave@host/neondb?sslmode=require"
   $env:DATABASE_SSL = "true"
   npm run db:init            # guarda la contraseña temporal del admin: solo aparece esta vez
   ```
3. **API:** en [Render](https://render.com) › *New › Blueprint* › elige el repositorio (usa [render.yaml](render.yaml)).
   Completa `DATABASE_URL` y `CORS_ORIGINS=https://TU-USUARIO.github.io` (sin la ruta del repositorio).
   Comprueba `https://TU-API.onrender.com/api/health`.
4. En GitHub: *Settings › Secrets and variables › Actions › Variables* › crea `API_URL` con la URL de Render
   (p. ej. `https://capacitacion-api.onrender.com`) y ejecuta de nuevo el workflow. El flujo verifica que la
   compilación conectada a la API no incluya el código ni las respuestas del modo demo.
5. Ingresa con `admin` y la clave temporal, cámbiala, crea usuarios de prueba y recorre el curso.

> El plan gratuito de Render se suspende tras 15 minutos sin uso: la primera petición puede tardar ~1 minuto.

**Lista de pruebas sugerida (pre-producción):** primer ingreso con cambio de clave · recorrido de las 10 secciones ·
reprobar y comprobar el reinicio de secciones y el contador de intentos · aprobar · descargar el PDF del
certificado y escanear su QR con el celular · panel de administración (estadísticas, CSV, reinicio de intentos,
edición de contenido) · prueba en celular.

> **Recomendado:** usa un dominio propio para ambos (p. ej. `capacitacion.empresa.com` y `api.empresa.com`) y
> `COOKIE_SAMESITE=strict`. Con dominios distintos (github.io + onrender.com), Safari puede bloquear la cookie de
> sesión y pedir iniciar sesión otra vez cuando el token de 15 minutos expira.

## Flujo de usuarios y contraseñas
1. El administrador crea al usuario. El sistema genera una **contraseña temporal aleatoria** y la muestra **una sola vez**.
2. En el primer ingreso, la API solo permite cambiar la contraseña: cualquier otra ruta responde `403`.
3. Política: 12+ caracteres, mayúsculas, minúsculas y números, sin el nombre de usuario.
4. Si alguien olvida su clave, el administrador la restablece (genera otra temporal y cierra sus sesiones).

> Las contraseñas **no se cifran con JWT**: se guardan con **hash Argon2id** (irreversible). El **JWT** sirve para
> identificar la sesión en cada petición. Detalle en [docs/SEGURIDAD.md](docs/SEGURIDAD.md).

## Documentación
- [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md): componentes, modelo de datos, API y decisiones.
- [docs/SEGURIDAD.md](docs/SEGURIDAD.md): controles aplicados (OWASP Top 10), pruebas y lista para producción.
