// Tests : tout reste dans la page. Deux onglets de la même adresse se parlent,
// pour jouer deux téléphones. Même interface que fire.js.
export async function open(seed) {
  const D = { products: new Map(), counts: new Map(), deliveries: new Map(), notes: new Map(), members: new Map(), code: null };
  const load = s => { for (const { id, ...p } of s.products) D.products.set(id, p); for (const { id, ...c } of s.counts) D.counts.set(id, c); };
  const uid = 'u' + Math.random().toString(36).slice(2, 8);
  let cb = null, online = true, queue = [];
  const bc = self.BroadcastChannel && self.BB_TEST ? new BroadcastChannel('bb') : null;
  const list = n => [...D[n]].filter(([id]) => !id.startsWith('x_')).map(([id, v]) => ({ ...structuredClone(v), id }));
  const names = ['products', 'counts', 'deliveries', 'notes'];
  const emit = () => cb && queueMicrotask(() => { cb.status({ pending: queue.length, cached: !online }); names.forEach(n => cb[n](list(n), !online)); cb.members(list('members')); });
  // Même contrôle que firestore.rules : ce que la vraie base refuse, celle-ci le refuse aussi, lot par lot.
  const KEYS = ['name', 'cat', 'sub', 'format', 'place', 'full', 'open', 'min', 'par', 'rank', 'set', 'at', 'by', 'updatedAt'];
  const num = (x, a, b) => typeof x === 'number' && x >= a && x <= b;
  const okP = p => Object.keys(p).every(k => KEYS.includes(k)) && typeof p.name === 'string' && p.name.length > 0 && p.name.length <= 80 && ['soft', 'alcool'].includes(p.cat) && typeof p.sub === 'string' && p.sub.length <= 40 && num(p.full, -999, 9999) && num(p.open, 0, 0.99);
  const after = o => ({ ...(o.t === 'up' ? D[o.n].get(o.id) : {}), ...o.v, ...(o.inc ? { full: (+D[o.n].get(o.id)?.full || 0) + o.inc } : {}) });
  const allowed = ops => ops.every(o => (o.t !== 'up' || D[o.n].has(o.id)) && (o.n !== 'products' || o.t === 'del' || okP(after(o))) && !(o.n === 'deliveries' && o.t === 'set' && D.deliveries.has(o.id)));
  let onErr = () => {}, inbox = []; self.BB_REFUSED = 0;
  const run = o => {
    const m = D[o.n];
    if (o.t === 'set') m.set(o.id, structuredClone(o.v));
    if (o.t === 'up') m.set(o.id, structuredClone(after(o)));
    if (o.t === 'day') { const c = m.get(o.id) || { date: o.id }, e = ((c.entries ??= {})[o.pid] ??= {}); e.d = (e.d || 0) + o.d; if (o.out) e.out = (e.out || 0) + o.out; m.set(o.id, c); }
    if (o.t === 'del') m.delete(o.id);
  };
  const play = ops => { if (!allowed(ops)) { self.BB_REFUSED++; if (self.BB_LOG) console.log('REFUS', JSON.stringify(ops)); return false; } ops.forEach(run); return true; };
  const go = (...ops) => { if (!play(ops)) { onErr({ code: 'permission-denied' }); return emit(); } if (online) bc?.postMessage(ops); else queue.push(ops); emit(); };
  if (bc) bc.onmessage = e => { if (!online) return inbox.push(e.data); play(e.data); emit(); };
  if (self.BB_TEST) self.BB_NET = v => { online = v; if (v) { queue.forEach(o => bc?.postMessage(o)); inbox.forEach(play); queue = []; inbox = []; } emit(); };
  const touch = (day, pid, stock, inc, d, out) => [{ t: 'up', n: 'products', id: pid, v: stock, inc }, { t: 'day', n: 'counts', id: day, pid, d, out }];
  if (seed) load(seed);
  return {
    demo: true, uid: () => uid, onError(f) { onErr = f; },
    teamExists: async () => D.code != null || !!self.BB_TEAM,
    async join(name, code) { if (code === 'RESPONSABLE2') return go({ t: 'set', n: 'members', id: uid, v: { name, owner: true, at: Date.now() } }); if (code !== (localStorage.getItem('t.team') || self.BB_TEAM || D.code)) throw { code: 'permission-denied' }; go({ t: 'set', n: 'members', id: uid, v: { name, owner: !!self.BB_OWNER, at: Date.now() } }); },
    async create(name, codes, s) { D.code = codes.team; if (s) load(s); go({ t: 'set', n: 'members', id: uid, v: { name, owner: true, at: Date.now() } }); },
    async seed(s) { load(s); emit(); },
    listen(c) { cb = c; emit(); return () => { cb = null; }; },
    addProduct: (id, p) => go({ t: 'set', n: 'products', id, v: p }),
    setProduct: (id, v) => go({ t: 'up', n: 'products', id, v }),
    ranks: r => go(...Object.entries(r).map(([id, rank]) => ({ t: 'up', n: 'products', id, v: { rank } }))),
    addMany: m => go(...Object.entries(m).map(([id, v]) => ({ t: 'set', n: 'products', id, v }))),
    delProduct: id => go({ t: 'del', n: 'products', id }),
    move: (id, rec, ...x) => go({ t: 'set', n: 'deliveries', id, v: rec }, ...touch(rec.day, ...x)),
    unmove: (id, day, ...x) => go({ t: 'del', n: 'deliveries', id }, { t: 'set', n: 'deliveries', id: 'x_' + id, v: { day, items: {}, at: x[1].at, by: x[1].by } }, ...touch(day, ...x)),
    deliver: (id, r) => { for (const [pid, q] of Object.entries(r.items)) go({ t: 'set', n: 'deliveries', id: id + '~' + pid, v: { ...r, items: { [pid]: q } } }, ...touch(r.day, pid, { at: r.at, by: r.by }, q, q, 0)); },
    rename: name => go({ t: 'up', n: 'members', id: uid, v: { name } }),
    addNote: (id, v) => go({ t: 'set', n: 'notes', id, v }), delNote: id => go({ t: 'del', n: 'notes', id }), seen: t => go({ t: 'up', n: 'members', id: uid, v: { seen: t } }),
    codes: async () => ({ team: D.code || self.BB_TEAM || 'DEMO2345', admin: 'RESPONSABLE2' }), setCode: async c => { D.code = self.BB_TEAM = c; localStorage.setItem('t.team', c); }, kick: id => go({ t: 'del', n: 'members', id }),
  };
}
