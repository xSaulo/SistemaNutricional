// Compila la demo sin servidor en apps/web/dist-demo: la web real en modo «demo»
// más las respuestas grabadas (demo/fixtures) en demo-data.js.
// Uso: node demo/build-demo.mjs
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const web = path.resolve('apps/web');
const out = path.join(web, 'dist-demo');
execSync('npx vite build --mode demo', { cwd: web, stdio: 'inherit' });

const data = {};
for (const role of ['owner', 'nutritionist', 'trainer', 'client']) {
  const read = (name) => {
    const file = path.resolve('demo/fixtures', name);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  };
  data[role] = { ...read(`${role}.extra.json`), ...read(`${role}.json`) };
}
// El código del expediente de Carlos venía del seed básico.
const text = JSON.stringify(data).replace(/DEMO-[A-Z0-9]{6,}/g, '00013');
fs.writeFileSync(path.join(out, 'demo-data.js'), `window.__SN_DEMO__=${text};\n`);
for (const f of ['sw.js', 'manifest.webmanifest']) fs.rmSync(path.join(out, f), { force: true });

let html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
html = html
  .replace('<link rel="manifest" href="./manifest.webmanifest" />\n', '')
  .replace('<title>Sistema Nutricional</title>', `<title>Sistema Nutricional · demostración</title>
    <meta name="claude:search" content="Demostración navegable de una plataforma para nutricionistas, entrenadores y sus clientes. Se elige una vista (dueña, nutricionista, entrenador, cliente o sitio público) y se recorren las pantallas reales con datos de muestra: clientes, expediente, mediciones, planes, rutinas, agenda, chat y reportes. Diseño blanco y verde, pensado para el celular." />`)
  .replace(/ crossorigin/g, '')
  .replace('<script type="module"', '<script src="./demo-data.js"></script>\n    <script type="module"');
fs.writeFileSync(path.join(out, 'index.html'), html);
const size = (f) => (fs.statSync(path.join(out, f)).size / 1e6).toFixed(2);
console.log('demo-data.js', size('demo-data.js'), 'MB');
for (const f of fs.readdirSync(path.join(out, 'assets'))) console.log(f, size(`assets/${f}`), 'MB');
