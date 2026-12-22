// Runs before every hosting deploy (firebase.json "predeploy").
// 1. Lists every module in index.html as a preload, so the browser fetches them all at once.
// 2. Stamps index.html with a hash of the site. sw.js keeps files on the device until it changes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUB = join(ROOT, 'public');

/** Every own module reachable from app.js, plus firebase.js and its config. */
export function modules() {
  const seen = new Set();
  const walk = (file) => {
    const rel = relative(PUB, file);
    if (seen.has(rel)) return;
    seen.add(rel);
    if (!existsSync(file)) return; // firebase-config.js is not in git
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:^import\s[^'"]*|^\}?\s*from\s*|\bimport\()['"](\.{1,2}\/[^'"]+\.js)['"]/gm)) walk(join(dirname(file), m[1]));
  };
  walk(join(PUB, 'js/app.js'));
  return [...seen];
}

export function preloads() {
  const V = readFileSync(join(PUB, 'js/firebase.js'), 'utf8').match(/const V = '([\d.]+)'/)[1];
  return [
    ...modules().map((f) => `<link rel="modulepreload" href="/${f}">`),
    ...['app', 'auth', 'firestore'].map((m) => `<link rel="modulepreload" crossorigin href="https://www.gstatic.com/firebasejs/${V}/firebase-${m}.js">`),
  ].join('\n');
}

const BLOCK = /<!-- preload:start -->[\s\S]*?<!-- preload:end -->/;
const BUILD = /(<meta name="build" content=")[^"]*/;
export const withPreloads = (html) => html.replace(BLOCK, `<!-- preload:start -->\n${preloads()}\n<!-- preload:end -->`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const page = join(PUB, 'index.html');
  const html = withPreloads(readFileSync(page, 'utf8'));
  if (!BLOCK.test(html) || !BUILD.test(html)) throw new Error('index.html lost its preload or build marker');
  const h = createHash('sha256').update(html.replace(BUILD, '$1')).update(readFileSync(join(ROOT, 'firebase.json')));
  for (const f of readdirSync(PUB, { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.')).map((d) => join(d.parentPath, d.name)).sort()) {
    if (f !== page) h.update(relative(PUB, f)).update(readFileSync(f));
  }
  const build = h.digest('hex').slice(0, 12);
  writeFileSync(page, html.replace(BUILD, `$1${build}`));
  console.log('build', build);
}
