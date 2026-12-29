// Test sur la vraie appli : deux téléphones, coupure de réseau, codes, intrus.
import { chromium } from '/tmp/bbtest/node_modules/playwright-core/index.mjs';
const URL = process.env.BB_URL || 'https://ntnkjousse-cloud.github.io/beach-bar/', CODE = process.env.CODE;
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const w = ms => new Promise(r => setTimeout(r, ms)), ok = (c, m, x = '') => console.log(c ? 'OK  ' : 'KO  ', m, c ? '' : x);
const errs = [];
async function phone(name, code) {
  const ctx = await b.newContext({ viewport: { width: 393, height: 800 }, deviceScaleFactor: 2, locale: 'fr-FR' });
  const p = await ctx.newPage(); p.nom = name; p.ctx = ctx;
  p.on('pageerror', e => errs.push(name + ' ' + e.message)); p.on('console', m => m.type() === 'error' && errs.push(name + ' ' + m.text().slice(0, 160)));
  await p.goto(URL); await p.waitForSelector('#gn', { timeout: 20000 });
  await p.fill('#gn', name); await p.fill('#gc', code); await p.click('#gf button'); return p;
}
const until = async (p, f, a, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(f, a).catch(() => false)) return Date.now() - t; await w(100); } return null; };
const val = (p, id) => p.evaluate(i => document.querySelector(`#list [data-id="${i}"] .val`)?.textContent, id);
const isVal = ([i, v]) => document.querySelector(`#list [data-id="${i}"] .val`)?.textContent === v;

const intrus = await phone('Intrus', 'ABCDEFGH'); await until(intrus, () => document.getElementById('ge')?.textContent);
ok((await intrus.textContent('#ge')).includes('pas le bon'), 'un mauvais code est refusé', await intrus.textContent('#ge'));
const A = await phone('Test A', CODE), B = await phone('Test B', CODE);
for (const p of [A, B]) ok(await until(p, () => document.querySelectorAll('#list .row').length === 28) != null, p.nom + ' voit le stock');
await w(1500); ok(!(await A.isVisible('#net')), 'pas d’alerte réseau');
// partage en direct
let t = Date.now(); await A.click('#list [data-id=orange] [data-a=bump][data-v="1"]'); let d = await until(B, isVal, ['orange', '7']); ok(d != null, 'un + chez A arrive chez B'); console.log('     délai', d, 'ms');
// mots
await A.click('.tabs [data-v=vNote]'); await A.fill('#nt', 'Test : on se parle ?'); await A.click('#ntf button');
ok(await until(B, () => document.getElementById('nNote').textContent === '1') != null, 'mot reçu chez B'); await B.click('#word button');
ok(await until(A, () => document.getElementById('notes').textContent.includes('Vu par Test B')) != null, 'A voit que B a lu', await A.textContent('#notes')); await A.click('.tabs [data-v=vInv]'); await B.click('.tabs [data-v=vInv]');
// deux + en même temps
await Promise.all([A, B].map(p => p.click('#list [data-id=pomme] [data-a=bump][data-v="1"]'))); ok(await until(A, isVal, ['pomme', '8']) != null && await until(B, isVal, ['pomme', '8']) != null, 'deux + simultanés font bien +2', await val(A, 'pomme'));
// coupure
await w(1500); console.log('     mode hors ligne prêt :', await A.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active));
await A.ctx.setOffline(true); await A.click('#list [data-id=ananas] [data-a=bump][data-v="1"]'); await A.click('#list [data-id=ananas] [data-a=bump][data-v="1"]');
ok(await until(A, () => !document.getElementById('net').hidden, null, 15000) != null, 'A affiche hors ligne'); await w(500); console.log('    ', await A.textContent('#net'));
await A.close(); const A2 = await A.ctx.newPage(); A2.ctx = A.ctx; A2.on('pageerror', e => errs.push('A2 ' + e.message)); t = Date.now(); await A2.goto(URL).catch(e => ok(false, 'ouverture hors ligne', e.message));
ok(await until(A2, isVal, ['ananas', '10'], 15000) != null, 'appli fermée puis rouverte sans réseau : le stock et les + sont là', await val(A2, 'ananas')); console.log('     ouverte en', Date.now() - t, 'ms');
await A2.click('[data-a=start]'); await A2.click('[data-a=go][data-v=soft]'); await A2.click('#cok'); await A2.waitForSelector('[data-a=tok]'); await A2.click('[data-a=tok]'); await w(300); await A2.click('[data-a=stop]');
ok((await A2.textContent('#morning')).includes('1 produit compté'), 'comptage possible sans réseau', await A2.textContent('#morning'));
ok(await val(B, 'ananas') === '8', 'B n’a encore rien reçu');
await A2.ctx.setOffline(false); d = await until(B, isVal, ['ananas', '10'], 40000); ok(d != null, 'au retour du réseau tout part chez B'); console.log('     délai', d, 'ms'); ok(await until(B, () => document.getElementById('morning').textContent.includes('Test A a commencé')) != null, 'B voit le comptage de A');
// livraison
await B.click('.tabs [data-v=vOrd]'); await B.click('[data-a=deliver]'); await B.evaluate(() => { const i = document.getElementById('dpaste'); i.value = 'Aperol : 6\nCranberry : 12'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await B.click('[data-a=dok]');
ok(await until(A2, isVal, ['cranberry', '36']) != null, 'livraison de B reçue chez A', await val(A2, 'cranberry')); await B.click('#toast button'); ok(await until(A2, isVal, ['cranberry', '24']) != null, 'livraison annulée');
// wifi qui rame : la vérification de session ne répond pas
await A2.ctx.route(/accounts:lookup/, () => {}); const A3 = await A2.ctx.newPage(); t = Date.now(); await A3.goto(URL); ok(await until(A3, () => document.querySelectorAll('#list .row').length === 28, null, 20000) != null, 'ouverture avec un wifi qui rame'); console.log('     ouverte en', Date.now() - t, 'ms');
await B.click('[data-a=settings]'); await w(500); ok(!(await B.textContent('#sheet')).includes('Code d’équipe'), 'un collègue ne voit pas les codes');
await B.screenshot({ path: '/tmp/bbtest/b.png' }); await A3.screenshot({ path: '/tmp/bbtest/a.png' });
console.log('erreurs', [...new Set(errs)]);
await b.close();
