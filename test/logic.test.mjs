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
const mv = (id, by, pid, q, at, day = '2026-12-29') => ({ id, by, day, at, items: { [pid]: q } });
test('la journée regroupe les touches de suite', () => {
  const m = 6e4, D = [mv('s_1', 'Alex', 'cran', -1, 0), mv('s_2', 'Alex', 'cran', -1, m), mv('s_3', 'Léa', 'cran', -1, 2 * m), mv('s_4', 'Alex', 'cran', -1, 3 * m), mv('c_1', 'Alex', 'or', 4, 4 * m), mv('s_5', 'Alex', 'cran', -1, 30 * m), { id: 'bon-1', by: 'Claude', day: '2026-12-29', at: 5 * m, items: { cran: 12, or: 2 } }];
  assert.deepEqual(L.feed(D).map(g => [g.k, g.by, g.q ?? null, g.src.length]), [['s', 'Alex', -1, 1], ['l', 'Claude', null, 1], ['c', 'Alex', 4, 1], ['s', 'Alex', -3, 3], ['s', 'Léa', -1, 1]]);
  assert.deepEqual([...L.outBy(D, '2026-12-29')], [['Alex', 4], ['Léa', 1]]); assert.equal(L.outBy(D, '2026-12-30').size, 0);
});
test('stock jour par jour, déduit du stock actuel', () => {
  const p = { id: 'x', full: 5, open: 0 };
  const C = [{ id: '2026-12-17', totals: { x: 6 } }, { id: '2026-12-29', entries: { x: { q: 4, out: 2 } } }, { id: '2026-12-30', entries: { x: { d: 12, out: 1 } } }, { id: '2026-12-31', entries: { y: { d: -1, out: 1 } } }, { id: '2027-01-01', entries: { x: { d: -3, out: 3 } } }];
  assert.deepEqual([...L.byDay(p, C)].map(x => x.join(' ')).sort(), ['2026-12-17 6', '2026-12-29 4', '2026-12-30 8', '2026-12-31 8', '2027-01-01 5']);
  const neuf = { ...p, updatedAt: new Date(2026, 11, 31, 12).getTime() }; assert.equal(L.byDay(neuf, C).get('2026-12-30'), null);
});
test('un changement ne touche que ce qui change', () => {
  assert.deepEqual(L.shift({ full: 6, open: 0 }, -1), { inc: -1, set: {} }); assert.deepEqual(L.shift({ full: 0, open: 0.5 }, -0.5), { inc: 0, set: { open: 0 } });
  assert.deepEqual(L.shift({ full: 3, open: 0 }, -0.5), { inc: -1, set: { open: 0.5 } }); assert.deepEqual(L.shift({ full: 2, open: 0.75 }, 0.5), { inc: 1, set: { open: 0.25 } });
  assert.equal(L.total({ full: -1, open: 0 }), 0); assert.equal(L.toOrder({ full: -1, open: 0, min: 2, par: 6 }), 6);
});
test('consommation', () => {
  assert.equal(L.outOf('s', -1) + L.outOf('c', 0.5) + L.outOf('f', -0.5), 1); assert.equal(L.outOf('o', -0.5) + L.outOf('f', -0.5), 1);
  const C = Array.from({ length: 12 }, (_, i) => ({ id: '2027-01-' + (10 + i), entries: { cran: { out: i % 2 ? 4 : 2 }, ...(i > 9 ? { neuf: { out: 4 } } : {}) } })), id = { id: 'cran' }, neuf = { id: 'neuf', updatedAt: new Date(2027, 0, 20, 9).getTime() };
  const u = L.usage(id, C, '2027-01-20'); assert.equal(u.days, 10); assert.equal(u.perDay, 3); assert.equal(u.peak, 4);
  assert.deepEqual(L.suggest(by('cran'), u), { min: 6, par: 15 });
  const n = L.usage(neuf, C, '2027-01-22'); assert.equal(n.perDay, 4); assert.equal(n.days, 2); assert.equal(L.suggest(neuf, n), null);
});
test('bon collé : dans le doute, la ligne est montrée et pas devinée', () => {
  const Q = [...P, { id: 'm281', name: 'Minuty 281', cat: 'vin', sub: 'Rosé' }, { id: 'tom', name: 'Tomate', cat: 'soft', sub: 'Jus' }];
  const r = L.parseDelivery('Orange x 6 bouteilles\nTomate 6 x 1L\nCranberry 12 bt\n6 Minuty 281\nMinuty 281 : 3\nMinuty 281\nBarra VU de Bandol 2023\nCranberry 2 cartons\nCranberry 10/12\nCranberry (carton) 2\nBon du 29/12\nLivraison plage', Q);
  assert.deepEqual(r.map(x => [x.id, x.q]), [['or', 6], ['tom', 6], ['cran', 12], ['m281', 6], ['m281', 3]]);
  assert.deepEqual(r.skipped, ['Minuty 281', 'Barra VU de Bandol 2023', 'Cranberry 2 cartons', 'Cranberry 10/12', 'Cranberry (carton) 2']);
});
test('codes', () => {
  assert.match(L.newCode(), /^[A-Z2-9]{8}$/); assert.match(L.newCode(12), /^[A-Z2-9]{12}$/);
  assert.equal(L.cleanCode(' abcd-23 45 '), 'ABCD2345');
});

test('mot de passe choisi', async () => {
  const c = await L.phraseCode('motdepassetest'); assert.match(c, /^[A-Z2-9]{8}$/);
  assert.equal(await L.phraseCode('Mot de Passé  test'), c); assert.notEqual(await L.phraseCode('motdepassetesu'), c);
  assert.deepEqual(await L.codeTries('abcd-2345'), ['ABCD2345', await L.phraseCode('abcd2345')]);
  assert.equal((await L.codeTries('douzelettres')).length, 2); assert.deepEqual(await L.codeTries('motdepassetest'), [c]);
});
test('liste collée et vins', () => {
  const r = L.parseList('# Rosé\nRosé Test | 75 cl\ncranberry | 1 L\nVin rouge\nRouge Test\n# Inconnu\nX', P);
  assert.deepEqual(r.map(x => [x.name, x.sub, x.format, x.ok]), [['Rosé Test', 'Rosé', '75 cl', true], ['cranberry', 'Rosé', '1 L', false], ['Rouge Test', 'Vin rouge', '', true], ['X', '', '', false]]);
  assert.equal(L.toOrder({ full: 0, open: 0, min: 0, par: 0 }), 0);
  assert.equal(L.toDb(L.fromDb({ cat: 'alcool', sub: 'Rosé' })).cat, 'alcool'); assert.equal(L.fromDb({ cat: 'alcool', sub: 'Rosé' }).cat, 'vin'); assert.equal(L.fromDb({ cat: 'alcool', sub: 'Gin' }).cat, 'alcool');
});
