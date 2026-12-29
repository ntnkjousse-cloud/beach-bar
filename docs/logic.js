// Calculs purs, sans écran ni réseau : testés dans test/logic.test.mjs
export const SUBS = {
  soft: ['Jus', 'Purées', 'Laits', 'Sodas', 'Sirops', 'Condiments'],
  alcool: ['Tequila', 'Rhum', 'Vodka', 'Gin', 'Whisky', 'Liqueurs'],
};
export const CAT = { soft: 'Soft', alcool: 'Alcool' };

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
  const ci = c => (c === 'soft' ? 0 : 1), si = p => { const i = (SUBS[p.cat] || []).indexOf(p.sub); return i < 0 ? 99 : i; };
  return [...products].sort((a, b) => ci(a.cat) - ci(b.cat) || si(a) - si(b)
    || (a.rank ?? 999) - (b.rank ?? 999) || a.name.localeCompare(b.name, 'fr'));
}

// Ce qui reste à compter aujourd'hui, dans l'ordre des étagères
export const remaining = (products, count, scope) => sorted(products)
  .filter(p => (scope === 'all' || p.cat === scope) && !count?.entries?.[p.id]);

/* Consommation réelle : stock compté + livraisons − stock compté ensuite.
   Seuls les comptages faits produit par produit (entries) sont utilisés. */
export function usage(pid, counts, deliveries) {
  const c = counts.filter(x => x.closedAt && x.entries?.[pid]).sort((a, b) => (a.id < b.id ? -1 : 1));
  let used = 0, days = 0, n = 0, peak = 0;
  for (let i = 1; i < c.length; i++) {
    const a = c[i - 1].entries[pid], b = c[i].entries[pid];
    const d = dayNum(c[i].id) - dayNum(c[i - 1].id);
    if (d <= 0) continue;
    const got = deliveries.reduce((s, l) => s + (l.at > a.at && l.at <= b.at ? +l.items?.[pid] || 0 : 0), 0);
    const u = a.q + got - b.q;
    if (u < 0) continue; // livraison pas notée : on ne devine pas
    used += u; days += d; n++; peak = Math.max(peak, u / d);
  }
  return { perDay: days ? used / days : null, peak, days, n };
}
export const MIN_DAYS = 14, MIN_COUNTS = 8;
// Seuil : 2 jours de conso (ou la plus grosse journée). Idéal : 5 jours.
export function suggest(p, u) {
  if (u.perDay == null || u.days < MIN_DAYS || u.n < MIN_COUNTS) return null;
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
  return ('Commande Beach Bar ' + date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + '\n' + block('soft') + block('alcool')).trim();
}

export const newCode = (n = 8) => {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint32Array(n));
  return [...r].map(n => A[n % A.length]).join('');
};
export const cleanCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
