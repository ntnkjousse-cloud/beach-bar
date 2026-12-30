// Lien entre les téléphones : Firebase Firestore, avec copie sur l'appareil pour marcher sans réseau.
// Même interface que test/demo.js.
import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, signInAnonymously } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, query, orderBy, limit,
  onSnapshot, where, getDocFromServer, runTransaction, writeBatch, setDoc, updateDoc, deleteDoc, increment,
} from 'firebase/firestore';

const COLS = { products: null, counts: ['date', 45], deliveries: ['at', 800, () => where('at', '>=', new Date().setHours(-72, 0, 0, 0))], notes: ['at', 40], members: null };
const late = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), ms))]);

// Avec un wifi qui rame, la vérification de session peut bloquer l'ouverture une minute.
// Passé 4 secondes on ouvre avec la copie du téléphone, et la vérification se refait plus tard.
function impatient() {
  const f = self.fetch.bind(self);
  self.fetch = (u, o) => (String(u?.url || u).includes('accounts:lookup') ? Promise.race([f(u, o), new Promise((_, no) => setTimeout(() => no(new TypeError('timeout')), 4000))]) : f(u, o));
}

export async function open(config) {
  impatient();
  const app = initializeApp(config);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  const db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  await auth.authStateReady();

  const at = (...p) => doc(db, ...p);
  const uid = () => auth.currentUser?.uid || '';
  const sign = async () => { if (!auth.currentUser) await late(signInAnonymously(auth), 15000); return uid(); };
  let onErr = () => {};
  const send = p => { p.catch(e => onErr(e)); };
  const batch = f => { const b = writeBatch(db); f(b); send(b.commit()); };

  // Tout est en écart (increment) : deux téléphones qui changent le même produit s'additionnent au lieu de s'écraser.
  const touch = (b, day, pid, stock, inc, d, out) => {
    b.update(at('products', pid), inc ? { ...stock, full: increment(inc) } : stock);
    b.set(at('counts', day), { date: day, entries: { [pid]: { d: increment(d), ...(out ? { out: increment(out) } : {}) } } }, { merge: true });
  };

  async function seed(s) {
    const jobs = [...(s.products || []).map(x => ['products', x]), ...(s.counts || []).map(x => ['counts', x])];
    for (let i = 0; i < jobs.length; i += 100) {
      const b = writeBatch(db);
      for (const [n, { id, ...v }] of jobs.slice(i, i + 100)) b.set(at(n, id), v);
      await b.commit();
    }
  }

  return {
    uid, onError(f) { onErr = f; }, seed,
    async teamExists() { await sign(); return (await late(getDocFromServer(at('public', 'team')), 15000)).exists(); },
    // Un code de 12 caractères est celui d'un responsable : il voit les codes et change le mot de passe.
    async join(name, code) {
      const id = await sign();
      await late(runTransaction(db, async t => {
        t.set(at('joins', id), { code });
        t.set(at('members', id), { name, owner: code.length > 8, at: Date.now(), seen: 0 });
      }, { maxAttempts: 1 }), 15000);
    },
    async create(name, codes, s) {
      const id = await sign();
      await late(runTransaction(db, async t => {
        t.set(at('secret', 'codes'), codes);
        t.set(at('public', 'team'), { at: Date.now() });
        t.set(at('joins', id), { code: codes.admin });
        t.set(at('members', id), { name, owner: true, at: Date.now(), seen: 0 });
      }, { maxAttempts: 1 }), 15000);
      if (s) await seed(s);
    },

    listen(cb) {
      const meta = {}; let shown = null, slow = 0, off = false;
      const status = () => {
        const all = Object.values(meta), pending = (meta.deliveries?.pending || 0) + (meta.notes?.pending || 0) || (all.some(m => m.pending) ? 1 : 0), cached = all.some(m => m.cached);
        const tell = c => { off = c; const k = pending + '|' + c; if (k !== shown) { shown = k; cb.status({ pending, cached: c }); } };
        clearTimeout(slow);
        // À l'ouverture, la copie du téléphone s'affiche une seconde avant le réseau : pas d'alerte pour ça.
        if (cached && !off) { tell(false); slow = setTimeout(() => tell(true), 5000); } else tell(cached);
      };
      const stops = Object.entries(COLS).map(([n, o]) => onSnapshot(
        o ? query(collection(db, n), ...(o[2] ? [o[2]()] : []), orderBy(o[0], 'desc'), limit(o[1])) : collection(db, n),
        { includeMetadataChanges: true },
        s => {
          meta[n] = { cached: s.metadata.fromCache, pending: n === 'members' ? 0 : s.docs.filter(d => d.metadata.hasPendingWrites).length };
          const list = s.docs.filter(d => !d.id.startsWith('x_')).map(d => ({ ...d.data(), id: d.id }));
          if (n === 'members' && !s.metadata.fromCache && !list.some(m => m.id === uid())) return cb.lost({ code: 'permission-denied' });
          cb[n](list, s.metadata.fromCache); status();
        },
        e => cb.lost(e),
      ));
      return () => { clearTimeout(slow); stops.forEach(f => f()); };
    },

    addProduct: (id, p) => send(setDoc(at('products', id), p)),
    setProduct: (id, v) => send(updateDoc(at('products', id), v)),
    ranks: r => batch(b => { for (const id in r) b.update(at('products', id), { rank: r[id] }); }),
    addMany: m => batch(b => { for (const id in m) b.set(at('products', id), m[id]); }),
    delProduct: id => send(deleteDoc(at('products', id))),
    // Un mouvement : la trace, le stock et l'écart du jour partent ensemble ou pas du tout.
    // Annuler laisse un document « x_ » : la base refuse de le créer deux fois, donc deux annulations ne comptent qu'une fois.
    move: (id, rec, pid, stock, inc, d, out) => batch(b => { b.set(at('deliveries', id), rec); touch(b, rec.day, pid, stock, inc, d, out); }),
    unmove: (id, day, pid, stock, inc, d, out) => batch(b => { b.delete(at('deliveries', id)); b.set(at('deliveries', 'x_' + id), { day, items: {}, at: stock.at, by: stock.by }); touch(b, day, pid, stock, inc, d, out); }),
    // Livraison d'un bloc, pour Claude. Un lot par produit : un produit supprimé ne fait pas perdre les autres,
    // et un identifiant déjà utilisé est refusé par la base, donc un même bon ne compte pas deux fois.
    deliver: (id, r) => { for (const [pid, q] of Object.entries(r.items)) batch(b => { b.set(at('deliveries', id + '~' + pid), { ...r, items: { [pid]: q } }); touch(b, r.day, pid, { at: r.at, by: r.by }, q, q, 0); }); },
    delCount: day => send(deleteDoc(at('counts', day))),
    addNote: (id, n) => send(setDoc(at('notes', id), n)),
    delNote: id => send(deleteDoc(at('notes', id))),
    seen: t => send(updateDoc(at('members', uid()), { seen: t })),
    rename: name => send(updateDoc(at('members', uid()), { name })),
    codes: async () => (await late(getDocFromServer(at('secret', 'codes')), 8000)).data(),
    setCode: team => late(runTransaction(db, async t => { t.update(at('secret', 'codes'), { team }); }, { maxAttempts: 1 }), 15000),
    kick: id => send(deleteDoc(at('members', id))),
  };
}
