// Test sur la VRAIE base avec un faux produit, effacé à la fin. Jamais pendant que l'équipe travaille.
// CODE=… DOSSIER=docs node test/live.mjs   (CODE : code d'équipe de 8 caractères)
import http from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { extname } from 'node:path';
const { chromium } = await import(process.env.PW || 'playwright-core');
const T = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }, DIR = process.env.DOSSIER || 'docs';
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = DIR + p; if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[extname(f)] || 'text/plain' }); r.end(readFileSync(f)); }).listen(8124);
const URL = process.env.ADRESSE || 'http://localhost:8124/', b = await chromium.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const w = ms => new Promise(r => setTimeout(r, ms)), errs = []; let ko = 0; const ok = (c, m, x = '') => { if (!c) ko++; console.log(c ? 'OK  ' : 'KO  ', m, c ? '' : x); };
const X = 'zz-test', V = 'zz-vin', day = new Date().toLocaleDateString('fr-CA');
async function phone(name) {
  const ctx = await b.newContext({ viewport: { width: 393, height: 800 }, locale: 'fr-FR', timezoneId: 'America/St_Barthelemy' }), p = await ctx.newPage(); p.ctx = ctx; p.nom = name;
  p.on('pageerror', e => errs.push(name + ' ' + e.message)); await p.goto(URL); await p.waitForSelector('#gn', { timeout: 20000 }); await p.fill('#gn', name); await p.fill('#gc', process.env.CODE); await p.click('#gf button'); await p.waitForSelector('#list .row', { timeout: 20000 });
  await p.evaluate(() => { self.REFUS = []; const t = document.getElementById('toast'); new MutationObserver(() => { const s = t.textContent; if (/refusée|enregistrée/.test(s)) REFUS.push(s); }).observe(t, { childList: true, subtree: true, characterData: true }); }); return p;
}
const q = (p, i = X) => p.evaluate(i => { const x = BB.P.get(i); return x ? x.full + x.open : null; }, i), until = async (p, v, i = X, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await q(p, i) === v) return Date.now() - t; await w(80); } return null; };
const R = `#list [data-id="${X}"]`, find = async p => { await p.click('.tabs [data-v=vInv]'); await p.fill('#q', 'zz'); await p.waitForSelector(R); };
let A, B; try {
  A = await phone('Test A'); B = await phone('Test B'); ok(true, 'deux téléphones entrés avec le code');
  await A.evaluate(([x, v]) => { const n = { cat: 'soft', sub: 'Jus', format: '', place: '', full: 6, open: 0, min: 0, par: 0, rank: 999, set: false, updatedAt: Date.now() }; BB.db.addProduct(x, { ...n, name: 'ZZ Test' }); BB.db.addProduct(v, { ...n, cat: 'alcool', sub: 'Champagne', name: 'ZZ Vin', full: 3 }); }, [X, V]);
  ok(await until(B, 6) != null, 'produit reçu'); await find(A); await find(B);
  await B.click(R + ' .out'); ok(await until(A, 5) != null, '− vu chez l’autre'); await w(300); ok((await A.textContent('#toast')).includes('Test B a enlevé 1 ZZ Test'), 'prévenu', await A.textContent('#toast'));
  await Promise.all([A.click(R + ' .out'), B.click(R + ' .out')]); ok(await until(A, 3) != null && await until(B, 3) != null, 'deux − en même temps = −2', await q(A));
  await A.click(R + ' .val'); await A.fill('#cv', '4,5'); await A.click('#pok'); ok(await until(B, 4.5) != null, 'correction à 4 ½');
  await A.click(R + ' .val'); await B.click(R + ' .out'); await until(A, 3.5); await w(200); await A.click('#pok'); await w(800); ok(await q(B) === 3.5, 'pavé ouvert puis validé sans toucher : rien d’écrasé', await q(B));
  await A.ctx.setOffline(true); await w(300); await A.click(R + ' .val'); await A.fill('#cv', '3'); await A.click('[data-a=pf][data-v="0"]'); await A.click('#pok');
  await B.evaluate(([x, day]) => BB.db.deliver('test-bon', { day, items: { [x]: 12 }, at: Date.now(), by: 'Test B' }), [X, day]); ok(await until(B, 15.5) != null, 'livraison de 12'); await w(800);
  await A.ctx.setOffline(false); ok(await until(B, 15, X, 45000) != null && await until(A, 15) != null, 'correction hors ligne −½ + livraison 12 = 15', await q(A) + '|' + await q(B));
  await B.evaluate(([x, day]) => BB.db.deliver('test-bon', { day, items: { [x]: 12 }, at: Date.now(), by: 'Test B' }), [X, day]); await w(2500); ok(await q(A) === 15, 'même bon une deuxième fois : refusé', await q(A)); ok((await B.evaluate(() => REFUS)).length > 0, 'et le refus s’affiche'); await B.evaluate(() => { REFUS = []; });
  await A.fill('#q', 'zz vin'); await A.click(`#list [data-id="${V}"] .nm`); await A.click('[data-a=del]'); await A.click('[data-a=del]'); await w(500); await A.click('#toast button'); await w(1500); ok(await q(B, V) === 3, 'vin supprimé puis « Annuler » : revenu', await q(B, V));
  { const u = await A.evaluate(x => BB.D.find(l => l.id === 'test-bon~' + x)?.id, X), un = p => p.evaluate(([u, x, day]) => BB.db.unmove(u, day, x, { at: Date.now(), by: 'Test' }, -12, -12, 0), [u, X, day]); await un(A); await until(B, 3); await un(B); await w(2500); ok(await q(A) === 3 && await q(B) === 3, 'livraison annulée deux fois : ne compte qu’une fois', await q(A)); await A.evaluate(() => { REFUS = []; }); await B.evaluate(() => { REFUS = []; }); }
  const n = await A.evaluate(([x, day]) => BB.C.find(c => c.id === day)?.entries?.[x], [X, day]); ok(n?.d === -3 && n?.out === 4, 'écart du jour juste (−3, 4 sorties)', JSON.stringify(n));
  await A.click('.tabs [data-v=vHist]'); for (let i = 0; i < 12; i++) { const k = A.locator('.ev:has-text("ZZ Test") [data-a=back]').first(); if (!await k.count()) break; await k.click(); await w(250); if (await k.count() && (await k.textContent()) === 'Toucher encore') await k.click(); await w(250); }
  ok(!(await A.evaluate(() => REFUS)).length && !(await B.evaluate(() => REFUS)).length, 'aucune écriture refusée', JSON.stringify([await A.evaluate(() => REFUS), await B.evaluate(() => REFUS)]));
} catch (e) { ko++; console.log('ARRÊT', e.message.slice(0, 400)); }
const p = B || A; if (p) { await p.evaluate(([x, v]) => { for (const l of BB.D) if (Object.keys(l.items).some(i => i === x || i === v)) BB.db.unmove(l.id, l.day, x, { at: Date.now(), by: 'Test' }, 0, 0, 0); }, [X, V]).catch(() => {}); await w(1500); await p.evaluate(([x, v]) => { BB.db.delProduct(x); BB.db.delProduct(v); }, [X, V]); await w(2000); console.log('restes', await p.evaluate(([x, v]) => [BB.P.has(x), BB.P.has(v), BB.D.filter(l => l.items[x] || l.items[v]).length], [X, V])); }
console.log(ko + ' échec(s)', errs); await b.close(); srv.close();
