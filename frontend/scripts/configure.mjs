// Prepara la compilación de producción con la URL de la API.
// Uso: API_URL=https://mi-api.onrender.com node scripts/configure.mjs
// Sin API_URL no hace nada (se compila el modo demo).
import fs from 'node:fs';

const raw = (process.env.API_URL || '').trim().replace(/\/+$/, '');
if (!raw) {
  console.log('API_URL vacío: no se modifica la configuración.');
  process.exit(0);
}
const url = new URL(raw);
if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
  console.error('API_URL debe usar https://');
  process.exit(1);
}

fs.writeFileSync(
  'src/environments/environment.prod.ts',
  `// Generado por scripts/configure.mjs\nexport const environment = {\n  mode: 'api' as 'api' | 'demo',\n  apiUrl: ${JSON.stringify(url.origin + url.pathname.replace(/\/$/, ''))}\n};\n`
);

const original = fs.readFileSync('src/index.prod.html', 'utf8');
const html = original.replace(
  /(http-equiv="Content-Security-Policy" content="[^"]*?connect-src )[^;"]*/,
  `$1'self' ${url.origin}`
);
if (html === original) {
  console.error('No se encontró la directiva connect-src en la CSP de src/index.prod.html');
  process.exit(1);
}
fs.writeFileSync('src/index.prod.html', html);
console.log(`Configurado para la API ${url.origin}`);
