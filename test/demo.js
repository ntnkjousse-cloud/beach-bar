// Tests : tout reste dans la page. Deux onglets de la même adresse se parlent,
// pour jouer deux téléphones. Même interface que fire.js.
export async function open(seed) {
  const D = { products: new Map(), counts: new Map(), deliveries: new Map(), notes: new Map(), members: new Map(), code: null };
  const load = s => { for (const { id, ...p } of s.products) D.products.set(id, p); for (const { id, ...c } of s.counts) D.counts.set(id, c); };
  const uid = 'u' + Math.random().toString(36).slice(2, 8);
  let cb = null, online = true, queue = [];
  const bc = self.BroadcastChannel && self.BB_TEST ? new BroadcastChannel('bb') : null;
  const list = n => [...D[n]].map(([id, v]) => ({ ...structuredClone(v), id }));
  const names = ['products', 'counts', 'deliveries', 'notes'];
  const emit = () => cb && queueMicrotask(() => { cb.status({ pending: queue.length, cached: !online }); names.forEach(n => cb[n](list(n), !online)); cb.members(list('members')); });
  const merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? merge(a[k] || {}, b[k]) : b[k]; return a; };
  const run = o => {
    const m = D[o.n];
    if (o.t === 'set') m.set(o.id, structuredClone(o.v));
    if (o.t === 'merge') m.set(o.id, merge(m.get(o.id) || {}, structuredClone(o.v)));
    if (o.t === 'up' && m.has(o.id)) { const p = m.get(o.id); Object.assign(p, o.v); if (o.inc) p.full = (+p.full || 0) + o.inc; }
    if (o.t === 'del') m.delete(o.id);
  };
  const go = (...ops) => { ops.forEach(run); if (online) bc?.postMessage(ops); else queue.push(ops); emit(); };
  if (bc) bc.onmessage = e => { if (!online) return; e.data.forEach(run); emit(); };
  if (self.BB_TEST) self.BB_NET = v => { online = v; if (v) { queue.forEach(o => bc?.postMessage(o)); queue = []; } emit(); };
  const touch = (day, pid, stock, inc, entry, out) => { const o = (D.counts.get(day)?.entries?.[pid]?.out || 0) + out; return [{ t: 'up', n: 'products', id: pid, v: stock, inc }, { t: 'merge', n: 'counts', id: day, v: { date: day, entries: { [pid]: out ? { ...entry, out: o } : entry } } }]; };
  if (seed) load(seed);
  return {
    demo: true, uid: () => uid, onError() {},
    teamExists: async () => D.code != null || !!self.BB_TEAM,
    async join(name, code) { if (code !== (localStorage.getItem('t.team') || self.BB_TEAM || D.code)) throw { code: 'permission-denied' }; go({ t: 'set', n: 'members', id: uid, v: { name, owner: !!self.BB_OWNER, at: Date.now() } }); },
    async create(name, codes, s) { D.code = codes.team; if (s) load(s); go({ t: 'set', n: 'members', id: uid, v: { name, owner: true, at: Date.now() } }); },
    async seed(s) { load(s); emit(); },
    listen(c) { cb = c; emit(); return () => { cb = null; }; },
    addProduct: (id, p) => go({ t: 'set', n: 'products', id, v: p }),
    setProduct: (id, v) => go({ t: 'up', n: 'products', id, v }),
    ranks: r => go(...Object.entries(r).map(([id, rank]) => ({ t: 'up', n: 'products', id, v: { rank } }))),
    addMany: m => go(...Object.entries(m).map(([id, v]) => ({ t: 'set', n: 'products', id, v }))),
    delProduct: id => go({ t: 'del', n: 'products', id }),
    move: (id, rec, ...x) => go({ t: 'set', n: 'deliveries', id, v: rec }, ...touch(rec.day, ...x)),
    unmove: (id, day, ...x) => go({ t: 'del', n: 'deliveries', id }, ...touch(day, ...x)),
    deliver: (id, r, entries) => go({ t: 'set', n: 'deliveries', id, v: r }, ...Object.entries(r.items).map(([pid, inc]) => ({ t: 'up', n: 'products', id: pid, v: { at: r.at, by: r.by }, inc })), ...(entries ? [{ t: 'merge', n: 'counts', id: r.day, v: { date: r.day, entries } }] : [])),
    undoDelivery: (id, r) => go({ t: 'del', n: 'deliveries', id }, ...Object.entries(r.items).map(([pid, q]) => ({ t: 'up', n: 'products', id: pid, v: {}, inc: -q }))),
    rename: name => go({ t: 'up', n: 'members', id: uid, v: { name } }),
    addNote: (id, v) => go({ t: 'set', n: 'notes', id, v }), delNote: id => go({ t: 'del', n: 'notes', id }), seen: t => go({ t: 'up', n: 'members', id: uid, v: { seen: t } }),
    codes: async () => ({ team: D.code || self.BB_TEAM || 'DEMO2345', admin: 'RESPONSABLE2' }), setCode: async c => { D.code = self.BB_TEAM = c; localStorage.setItem('t.team', c); }, kick: id => go({ t: 'del', n: 'members', id }),
  };
}
