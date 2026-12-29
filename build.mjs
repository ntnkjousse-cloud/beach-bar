// Fabrique docs/fire.js, docs/vendor/xlsx.js et docs/sw.js. À lancer après chaque changement : node build.mjs
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
const o = { bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', logLevel: 'warning' };
await build({ ...o, entryPoints: ['src/fire.js'], outfile: 'docs/fire.js' });
await build({ ...o, stdin: { contents: "export { utils, write } from 'xlsx/xlsx.mjs'", resolveDir: '.' }, outfile: 'docs/vendor/xlsx.js' });
const walk = d => readdirSync(d).flatMap(f => (statSync(d + '/' + f).isDirectory() ? walk(d + '/' + f) : [d + '/' + f]));
const files = walk('docs').filter(f => !/\/(sw\.js|\.nojekyll)$/.test(f)).sort();
const h = createHash('sha256'); for (const f of files) h.update(f).update(readFileSync(f));
const src = readFileSync('src/sw.js', 'utf8'); h.update(src);
const v = h.digest('hex').slice(0, 10);
const list = ['./', ...files.map(f => './' + f.slice(5)).filter(f => f !== './index.html')];
writeFileSync('docs/sw.js', src.replace('__VERSION__', v).replace('__FILES__', JSON.stringify(list)));
console.log('version', v, files.length, 'fichiers');
