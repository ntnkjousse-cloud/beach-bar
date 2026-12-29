// Vérifie qu'un inconnu et un simple collègue ne peuvent pas passer outre les règles.
import { chromium } from '/tmp/bbtest/node_modules/playwright-core/index.mjs';
const K = 'AIzaSyB6V11Mh-7sUm0Qc53QvKzLGe4JG0EO2XE', R = 'https://firestore.googleapis.com/v1/projects/beach-bar-5369e/databases/(default)/documents/';
const ok = (c, m, x = '') => console.log(c ? 'OK  ' : 'KO  ', m, c ? '' : x), w = ms => new Promise(r => setTimeout(r, ms));
ok((await fetch(R + 'products')).status === 403, 'sans connexion : stock illisible');
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await (await b.newContext()).newPage(); let tok = '';
p.on('request', r => { const a = r.headers().authorization; if (a) tok = a; });
p.on('response', async r => { if (/accounts:signUp/.test(r.url())) try { tok = 'Bearer ' + (await r.json()).idToken; } catch {} });
await p.goto('https://ntnkjousse-cloud.github.io/beach-bar/'); await p.waitForSelector('#gn'); await w(500);
const go = async (m, path, fields) => (await fetch(R + path, { method: m, headers: { authorization: tok, 'content-type': 'application/json' }, body: fields ? JSON.stringify({ fields }) : undefined })).status;
const S = v => ({ stringValue: v }), I = v => ({ integerValue: String(v) }), B = v => ({ booleanValue: v }), uid = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url')).user_id;
ok(tok.length > 100, 'jeton d’inconnu obtenu');
for (const c of ['products', 'members', 'notes', 'counts', 'secret/codes', 'joins/' + uid]) { const s = await go('GET', c); ok(s === 403, 'inconnu : ' + c + ' refusé', s); }
let s = await go('PATCH', 'members/' + uid, { name: S('X'), owner: B(true), at: I(1), seen: I(0) }); ok(s === 403, 'inconnu : ne peut pas se nommer responsable', s);
s = await go('PATCH', 'secret/codes', { team: S('AAAAAAAA'), admin: S('AAAAAAAAAAAA') }); ok(s === 403, 'inconnu : ne peut pas changer les codes', s);
s = await go('PATCH', 'products/orange', { name: S('X') }); ok(s === 403, 'inconnu : ne peut pas écrire le stock', s);
await p.fill('#gn', 'Test C'); await p.fill('#gc', process.env.CODE); await p.click('#gf button'); await p.waitForSelector('#list .row', { timeout: 15000 });
ok(await go('GET', 'products') === 200, 'collègue : lit le stock');
s = await go('GET', 'secret/codes'); ok(s === 403, 'collègue : ne lit pas les codes', s);
s = await go('PATCH', 'members/' + uid, { name: S('Test C'), owner: B(true), at: I(1), seen: I(0) }); ok(s === 403, 'collègue : ne peut pas se nommer responsable', s);
s = await go('DELETE', 'counts/2026-12-17'); ok(s === 403, 'collègue : ne peut pas effacer un comptage', s);
console.log('ATTENTE retrait'); const t = Date.now(); while (Date.now() - t < 60000 && !(await p.isVisible('#gate'))) await w(300);
ok((await p.textContent('#gate')).includes('plus dans l’équipe'), 'collègue retiré : renvoyé à l’entrée', await p.textContent('#gate')); ok(await go('GET', 'products') === 403, 'collègue retiré : plus aucun accès');
await b.close(); console.log('TERMINE');
