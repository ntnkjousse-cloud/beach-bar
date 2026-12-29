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

export const total = p => quarter((+p.full || 0) + (+p.open || 0));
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
   s_ = enlevé, r_ = remis, c_ = compté. Tout le reste est une vraie livraison. */
export const kind = id => (/^[src]_/.test(id) ? id[0] : 'l');
// Du plus récent au plus ancien. Trois touches de suite sur « − » font une seule ligne.
export function feed(list) {
  const out = [];
  for (const l of [...list].sort((a, b) => b.at - a.at)) {
    const k = kind(l.id), one = { k, by: l.by, day: l.day, at: l.at, first: l.at, src: [l] };
    if (k === 'l') { out.push({ ...one, items: l.items }); continue; }
    const [pid, q] = Object.entries(l.items || {})[0] || []; if (!pid) continue;
    const g = out.find(x => x.k === k && x.by === l.by && x.pid === pid && x.day === l.day && x.first - l.at < 6e5);
    if (g) { g.q = quarter(g.q + q); g.first = l.at; g.src.push(l); } else out.push({ ...one, pid, q });
  }
  return out;
}
// Bouteilles enlevées par personne sur une journée
export function outBy(list, day) {
  const m = new Map();
  for (const l of list) if (l.day === day && kind(l.id) === 's') m.set(l.by, quarter((m.get(l.by) || 0) - Object.values(l.items)[0]));
  return m;
}
// Stock d'un produit à la fin de chaque jour noté. Un jour sans changement garde la valeur d'avant.
export function byDay(pid, counts) {
  let q = null; const m = new Map();
  for (const c of [...counts].sort((a, b) => (a.id < b.id ? -1 : 1))) { q = c.entries?.[pid]?.q ?? c.totals?.[pid] ?? q; m.set(c.id, q); }
  return m;
}
/* Consommation réelle : ce qui a été enlevé avec « − », sur les jours où l'équipe s'en est servie. */
export function usage(pid, counts, now = dayKey()) {
  const days = counts.filter(c => c.id < now && Object.values(c.entries || {}).some(e => e.out > 0));
  let used = 0, peak = 0;
  for (const c of days) { const o = Math.max(0, +c.entries[pid]?.out || 0); used += o; peak = Math.max(peak, o); }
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

/* Bon de livraison collé : « Cranberry : 12 », « 12 x Cranberry (1 L) »… */
const UNIT = /\b\d+([.,]\d+)?\s*(cl|ml|l|kg|g)\b/gi;
const SMALL = new Set(['d', 'de', 'du', 'l', 'la', 'le', 'bouteille', 'bouteilles', 'brique', 'briques']);
export function parseDelivery(text, products) {
  const list = [...products], out = [];
  for (const raw of String(text).split(/\r?\n|;/)) {
    const line = raw.replace(/^[\s•*–-]+/, '').trim();
    if (!line || /\d\s*\/\s*\d/.test(line)) continue;
    const bare = line.replace(/\([^)]*\)/g, ' ').replace(UNIT, ' ').replace(/\s+/g, ' ').trim();
    let m = bare.match(/^\+?\s*(\d+(?:[.,]\d+)?)\s*(?:[x×]\s*|\s)(.*[a-zA-ZÀ-ÿ].*)$/), qty, name;
    if (m) { qty = m[1]; name = m[2]; }
    else if ((m = bare.match(/^(.*[a-zA-ZÀ-ÿ].*?)[\s:=+x×]+(\d+(?:[.,]\d+)?)$/))) { name = m[1]; qty = m[2]; }
    else continue;
    const q = parseQ(qty); if (!q) continue;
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
