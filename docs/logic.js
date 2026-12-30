// Calculs purs, sans écran ni réseau : testés dans test/logic.test.mjs
export const SUBS = {
  soft: ['Jus', 'Purées', 'Laits', 'Sodas', 'Sirops', 'Condiments'],
  alcool: ['Tequila', 'Rhum', 'Vodka', 'Gin', 'Whisky', 'Liqueurs'],
};
export const CAT = { soft: 'Soft', alcool: 'Alcool', vin: 'Vins' };
SUBS.vin = ['Champagne', 'Prosecco', 'Rosé', 'Vin blanc', 'Vin rouge'];
// La base ne connaît que « soft » et « alcool » : un vin y est un alcool, sa famille dit que c'est un vin.
export const fromDb = p => (p.cat === 'alcool' && SUBS.vin.includes(p.sub) ? { ...p, cat: 'vin' } : p);
export const toDb = p => (p.cat === 'vin' ? { ...p, cat: 'alcool' } : p);
/* Liste collée : « # Famille », puis une ligne par produit « Nom | format ». */
export function parseList(text, products) {
  const seen = new Set(products.map(p => flat(p.name))), out = []; let cat = '', sub = '';
  for (const raw of String(text).split('\n')) {
    const l = raw.trim(); if (!l) continue;
    const h = flat(l.replace(/^#/, '')), c = Object.keys(SUBS).find(k => SUBS[k].some(x => flat(x) === h));
    if (c) { cat = c; sub = SUBS[c].find(x => flat(x) === h); continue; }
    if (l[0] === '#') { cat = sub = ''; continue; }
    const [name, format = ''] = l.split('|').map(x => x.trim()); if (!name) continue;
    const k = flat(name), dup = seen.has(k); seen.add(k);
    const [min, par] = cat === 'vin' ? [0, 0] : ['Jus', 'Laits', 'Sodas'].includes(sub) ? [3, 6] : [2, 4];
    out.push({ name: name.slice(0, 80), format, cat, sub, min, par, dup, ok: !!sub && !dup });
  }
  return out;
}

export const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Quantités au quart de bouteille
export const quarter = n => Math.round(n * 4) / 4;
export function parseQ(v) {
  const x = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(x) ? Math.min(999, Math.max(0, quarter(x))) : null;
}
const FR = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
export function fq(n) {
  const q = quarter(+n || 0), i = Math.floor(q), f = FR[q - i];
  return f ? (i ? i + ' ' + f : f) : String(i);
}
export const split = q => ({ full: Math.floor(q), open: quarter(q - Math.floor(q)) });

const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const dShort = k => k.slice(8, 10) + '/' + k.slice(5, 7);
export const hour = t => { const d = new Date(t); return d.getHours() + ' h ' + pad(d.getMinutes()); };
const dayNum = k => Math.round(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5);

// Le compte exact peut passer sous zéro si deux personnes prennent la même dernière bouteille sans réseau. On affiche alors 0.
export const raw = p => quarter((+p.full || 0) + (+p.open || 0));
export const total = p => Math.max(0, raw(p));
/* Un changement s'envoie en écart, jamais en chiffre absolu : ce que font les autres pendant ce temps n'est pas écrasé. */
export function shift(p, d) {
  const q = quarter(raw(p) + d), full = Math.floor(q), open = quarter(q - full);
  return { inc: full - (+p.full || 0), set: open === (+p.open || 0) ? {} : { open } };
}
export const isLow = p => p.min != null && total(p) < +p.min;
export function toOrder(p) {
  if (!isLow(p)) return 0;
  const target = p.par != null ? Math.max(+p.par, +p.min) : +p.min;
  return Math.max(1, Math.ceil(target - total(p)));
}
export function sorted(products) {
  const ci = c => ['soft', 'alcool', 'vin'].indexOf(c), si = p => { const i = (SUBS[p.cat] || []).indexOf(p.sub); return i < 0 ? 99 : i; };
  return [...products].sort((a, b) => ci(a.cat) - ci(b.cat) || si(a) - si(b)
    || (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name, 'fr'));
}

/* Mouvements de la journée. Ils sont rangés avec les livraisons et se reconnaissent à leur identifiant :
   s_ = enlevé, f_ = entamée finie, o_ = bouteille ouverte, r_ = ajouté, c_ = compté. Tout le reste est une livraison,
   rangée produit par produit : « identifiant~produit ». */
export const kind = id => (/^[srcof]_/.test(id) ? id[0] : 'l');
// Bouteilles consommées : une pleine qui part, ou une pleine qu'on ouvre. Finir l'entamée ne recompte pas.
export const outOf = (k, d) => (k === 's' && Number.isInteger(d) ? -d : k === 'o' ? 1 : 0);
// Du plus récent au plus ancien. Trois touches de suite sur « − » font une seule ligne.
export function feed(list, who = l => l.by) {
  const out = [];
  for (const l of [...list].sort((a, b) => b.at - a.at)) {
    const k = kind(l.id), one = { k, by: who(l), day: l.day, at: l.at, first: l.at, src: [l] };
    if (k === 'l') {
      const base = l.id.split('~')[0], g = out.find(x => x.base === base);
      if (g) { Object.assign(g.items, l.items); g.src.push(l); } else out.push({ ...one, base, items: { ...l.items } });
      continue;
    }
    const [pid, q] = Object.entries(l.items || {})[0] || []; if (!pid) continue;
    const g = out.find(x => x.k === k && x.by === one.by && x.pid === pid && x.day === l.day && x.first - l.at < 6e5);
    if (g) { g.q = quarter(g.q + q); g.first = l.at; g.src.push(l); } else out.push({ ...one, pid, q });
  }
  return out;
}
// Bouteilles enlevées par personne sur une journée
export function outBy(list, day, who = l => l.by) {
  const m = new Map();
  for (const l of list) if (l.day === day) { const o = outOf(kind(l.id), Object.values(l.items || {})[0]); if (o) m.set(who(l), (m.get(who(l)) || 0) + o); }
  return m;
}
export const born = p => (p.updatedAt ? dayKey(new Date(p.updatedAt)) : ''); // jour de création, noté depuis le 30 décembre 2026
/* Stock à la fin de chaque jour noté. Depuis NET, on remonte le temps à partir du stock actuel en retirant les écarts
   de chaque jour : le tableau ne peut plus se fâcher avec le stock. Avant, on lit le chiffre écrit ce jour-là. */
export const NET = '2026-12-30';
export function byDay(p, counts) {
  const days = [...counts].sort((a, b) => (a.id < b.id ? -1 : 1)), m = new Map(); let q = null, v = raw(p);
  for (const c of days) { q = c.entries?.[p.id]?.q ?? c.totals?.[p.id] ?? q; m.set(c.id, q); }
  for (const c of days.reverse()) {
    if (c.id < NET) break;
    const e = c.entries?.[p.id]; if (e?.q != null && e.d == null) v = e.q;
    m.set(c.id, c.id < born(p) ? null : Math.max(0, quarter(v))); v -= e?.d || 0;
  }
  return m;
}
/* Consommation réelle, sur les jours où l'équipe s'est servie de « − » et où le produit existait déjà. */
export function usage(p, counts, now = dayKey()) {
  const days = counts.filter(c => c.id < now && c.id >= born(p) && Object.values(c.entries || {}).some(e => e.out > 0));
  let used = 0, peak = 0;
  for (const c of days) { const o = Math.max(0, +c.entries[p.id]?.out || 0); used += o; peak = Math.max(peak, o); }
  return { perDay: days.length ? used / days.length : null, peak, days: days.length };
}
export const MIN_DAYS = 10;
// Seuil : 2 jours de conso (ou la plus grosse journée). Idéal : 5 jours.
export function suggest(p, u) {
  if (!u.perDay || u.days < MIN_DAYS) return null;
  const e = 1e-9;
  const min = Math.max(1, Math.ceil(u.perDay * 2 - e), Math.ceil(u.peak - e));
  const par = Math.max(min + 1, Math.ceil(u.perDay * 5 - e));
  return min === +p.min && par === +p.par ? null : { min, par };
}

/* Bon de livraison collé : « Cranberry : 12 », « 12 x Cranberry (1 L) »…
   Dans le doute on ne devine pas : la ligne va dans « skipped » et s'affiche à l'écran. */
const UNIT = /\b\d+([.,]\d+)?\s*(cl|ml|l|kg|g)\b/gi;
const PIECE = /\b(bt|bts|btl|btls|blles?|bouteilles?|briques?|unit[eé]s?|pi[eè]ces?|pcs?)\b\.?/gi;
const SMALL = new Set(['d', 'de', 'du', 'l', 'la', 'le']);
export function parseDelivery(text, products) {
  const list = [...products], out = []; out.skipped = [];
  for (const row of String(text).split(/\r?\n|;/)) {
    const line = row.replace(/^[\s•*–-]+/, '').trim();
    if (!/[a-zA-ZÀ-ÿ]/.test(line)) continue;
    if (/\d\s*\/\s*\d/.test(line)) { if (!/^(bon|livraison|requis|date|le|du|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/i.test(line)) out.skipped.push(line); continue; }
    const bare = line.replace(/\([^)]*\)/g, ' ').replace(/(\d+)\s*[x×]\s*\d+([.,]\d+)?\s*(cl|ml|l)\b/gi, '$1 ').replace(UNIT, ' ').replace(PIECE, ' ').replace(/\s+/g, ' ').trim();
    const whole = norm(bare), tokens = whole.split(' ');
    let m = bare.match(/^\+?\s*(\d+(?:[.,]\d+)?)\s*(?:[x×]\s*|\s)(.*[a-zA-ZÀ-ÿ].*)$/), qty, name;
    if (m) { qty = m[1]; name = m[2]; }
    else if ((m = bare.match(/^(.*[a-zA-ZÀ-ÿ].*?)[\s:=+x×]+(\d+(?:[.,]\d+)?)$/))) { name = m[1]; qty = m[2]; }
    name = name?.replace(/\s*[x×]\s*$/i, '');
    const q = parseQ(qty);
    // Le nombre fait partie du nom (« Minuty 281 »), ressemble à un millésime, ou compte des cartons : on ne devine pas.
    const inName = qty && list.some(p => { const w = norm(p.name).split(' '); return w.includes(qty) && tokens.length <= w.length && tokens.every(t => w.includes(t)); });
    if (!q || q > 200 || inName || /\b(cartons?|caisses?|packs?|colis|cs)\b/i.test(line)) { if (/\d/.test(line) || list.some(p => norm(p.name) === whole)) out.skipped.push(line); continue; }
    const k = norm(name);
    let hit = list.filter(p => norm(p.name) === k);
    if (!hit.length) {
      const w = k.split(' ');
      // Un mot en trop n'est accepté que s'il répète la famille : « Jus d'orange » oui, « Sirop fraise » non.
      hit = list.filter(p => {
        const pw = norm(p.name).split(' '), fam = norm(p.sub);
        return w.every(x => pw.includes(x))
          || pw.every(x => w.includes(x)) && w.every(x => pw.includes(x) || SMALL.has(x) || x === fam || x + 's' === fam);
      });
    }
    out.push({ raw: name.trim(), q, id: hit.length === 1 ? hit[0].id : null });
  }
  return out;
}

export function orderText(products, date = new Date()) {
  const items = sorted(products).filter(isLow);
  const block = c => { const a = items.filter(p => p.cat === c); return a.length ? '\n' + CAT[c].toUpperCase() + '\n' + a.map(p => `${toOrder(p)} x ${p.name}${p.format ? ' (' + p.format + ')' : ''}`).join('\n') + '\n' : ''; };
  return ('Commande Beach Bar ' + date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '\n' + block('soft') + block('alcool') + block('vin')).trim();
}

export const newCode = (n = 8) => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint32Array(n));
  return [...r].map(n => A[n % A.length]).join('');
};
// Un mot de passe choisi (majuscules, accents et espaces ignorés) devient un code de 8 caractères : c'est lui que la base compare.
export const flat = s => norm(s).replace(/ /g, '');
export async function phraseCode(s) {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('beach-bar:' + flat(s))));
  return Array.from({ length: 8 }, (_, i) => A[(h[2 * i] * 256 + h[2 * i + 1]) % A.length]).join('');
}
// Ce que quelqu'un tape peut être un code tiré au hasard, un code de responsable ou un mot de passe choisi.
export async function codeTries(s) {
  const c = cleanCode(s); return [...(c.length === 8 || c.length === 12 ? [c] : []), await phraseCode(s)];
}
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
