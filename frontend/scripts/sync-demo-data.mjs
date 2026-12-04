// Copia el contenido semilla (fuente única: database/seed) para el modo demo.
import fs from 'node:fs';
fs.mkdirSync('src/demo-data', { recursive: true });
fs.copyFileSync('../database/seed/course-content.json', 'src/demo-data/course-content.json');
console.log('Contenido de la demo sincronizado.');
