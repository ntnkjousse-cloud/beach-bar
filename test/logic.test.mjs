import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../docs/logic.js';

const P = [
  { id: 'cran', name: 'Cranberry', cat: 'soft', sub: 'Jus', full: 2, open: 0, min: 3, par: 6, rank: 1, format: '1 L' },
  { id: 'or', name: 'Orange', cat: 'soft', sub: 'Jus', full: 5, open: 0.5, min: 3, par: 6, rank: 2 },
  { id: 'fraise', name: 'Fraise', cat: 'soft', sub: 'Purées', full: 3, open: 0, min: 3, par: 4, rank: 3 },
  { id: 'gren', name: 'Sirop de grenadine', cat: 'soft', sub: 'Sirops', full: 0, open: 0.25, min: 1, par: 2, rank: 4 },
  { id: 'tito', name: "Tito's", cat: 'alcool', sub: 'Vodka', full: 1, open: 0, min: 2, par: 4, rank: 5 },
];
const by = id => P.find(p => p.id === id);

test('quantités au quart, virgule ou point', () => {
  assert.equal(L.parseQ('3,5'), 3.5); assert.equal(L.parseQ('2.3'), 2.25); assert.equal(L.parseQ('-4'), 0);
  assert.equal(L.parseQ('abc'), null); assert.equal(L.parseQ(''), null);
  assert.equal(L.fq(3.5), '3 ½'); assert.equal(L.fq(0.25), '¼'); assert.equal(L.fq(0), '0');
  assert.deepEqual(L.split(3.75), { full: 3, open: 0.75 });
});
test('à commander sous le seuil seulement', () => {
  assert.equal(L.toOrder(by('cran')), 4); assert.equal(L.toOrder(by('or')), 0);
  assert.equal(L.toOrder(by('fraise')), 0); assert.equal(L.toOrder(by('gren')), 2); assert.equal(L.toOrder(by('tito')), 3);
});
test('texte de commande sans virgule', () => {
  const t = L.orderText(P, new Date(2026, 11, 29));
  assert.match(t, /^Commande Beach Bar mardi 29 décembre\n/); assert.ok(!t.includes(','));
  assert.match(t, /4 x Cranberry \(1 L\)/); assert.ok(!t.includes('Orange'));
});
test('bon collé', () => {
  const r = L.parseDelivery("12 x Cranberry (1 L)\n• Jus d'orange : 6\nTito's 2\nSirop fraise 3\n1 Orange\nBon du 29/12", P);
  assert.deepEqual(r.map(x => [x.id, x.q]), [['cran', 12], ['or', 6], ['tito', 2], [null, 3], ['or', 1]]);
});
test('reste à compter', () => {
  const c = { entries: { cran: { q: 1 }, tito: { q: 1 } } };
  assert.deepEqual(L.remaining(P, c, 'soft').map(p => p.id), ['or', 'fraise', 'gren']);
  assert.equal(L.remaining(P, c, 'alcool').length, 0); assert.equal(L.remaining(P, null, 'all').length, 5);
});
test('consommation réelle avec livraison', () => {
  const day = (id, q, at) => ({ id, closedAt: at, entries: { cran: { q, at } } });
  const c = [day('2026-12-01', 10, 100), day('2026-12-02', 6, 200), day('2026-12-04', 8, 400)];
  const u = L.usage('cran', c, [{ at: 300, items: { cran: 6 } }, { at: 50, items: { cran: 99 } }]);
  assert.equal(u.perDay, 8 / 3); assert.equal(u.days, 3); assert.equal(L.suggest(by('cran'), u), null);
  assert.deepEqual(L.suggest(by('cran'), { perDay: 2, peak: 5, days: 20, n: 15 }), { min: 5, par: 10 });
});
test('codes', () => {
  assert.match(L.newCode(), /^[A-Z2-9]{8}$/); assert.match(L.newCode(12), /^[A-Z2-9]{12}$/);
  assert.equal(L.cleanCode(' abcd-23 45 '), 'ABCD2345');
});
