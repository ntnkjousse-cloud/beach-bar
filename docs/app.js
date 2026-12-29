import * as L from './logic.js';
import { firebaseConfig } from './config.js';

const { SUBS, CAT, fq, total, isLow, toOrder, hour, dShort } = L;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mem = { get: k => { try { return localStorage.getItem('bb.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('bb.' + k, v); } catch {} } };
const pl = (n, one, many = one + 's') => n + ' ' + (n > 1 ? many : one);

let db, me = mem.get('name') || '';
let P = new Map(), C = [], D = [], M = [], N = [], ready = false, net = { pending: 0, cached: false };
let ui = { v: 'vInv', cat: 'soft', sub: '', q: '' };
let run = null;     // comptage en cours sur ce téléphone
let sheet = null;   // fiche ouverte
let toastAct = null, toastT = 0;

const today = () => L.dayKey();
const all = () => L.sorted(P.values());
const countOf = k => C.find(c => c.id === k);
const stamp = () => ({ at: Date.now(), by: me });
const newId = s => (L.norm(s).replace(/ /g, '-').slice(0, 30) || 'x') + '-' + Math.random().toString(36).slice(2, 6);

/* ---------- Messages ---------- */
function toast(msg, label, act) {
  const t = $('toast'); t.firstElementChild.textContent = msg; t.lastElementChild.textContent = label || '';
  toastAct = act || null; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, act ? 7000 : 3200);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Copie refusée par le téléphone.'); }
}

/* ---------- Inventaire ---------- */
function rowHtml(p) {
  const low = isLow(p), o = +p.open || 0;
  const info = [p.format, p.place, p.by && p.at ? (L.dayKey(new Date(p.at)) === today() ? hour(p.at) : dShort(L.dayKey(new Date(p.at)))) + ', ' + p.by : ''].filter(Boolean).join(' · ');
  return `<div class="row${low ? ' low' : ''}" data-id="${esc(p.id)}"><button type="button" class="nm" data-a="edit">${esc(p.name)}${info ? `<span>${esc(info)}</span>` : ''}${low ? `<em>Commander ${toOrder(p)}</em>` : ''}</button>
  <div class="ctr"><button type="button" data-a="bump" data-v="-1" aria-label="Une de moins : ${esc(p.name)}">−</button><button type="button" class="val" data-a="edit" aria-label="Stock de ${esc(p.name)}">${fq(total(p))}</button><button type="button" data-a="bump" data-v="1" aria-label="Une de plus : ${esc(p.name)}">+</button></div></div>`;
}
const group = (items, key, row) => {
  const g = new Map(); for (const p of items) { const k = key(p); g.has(k) ? g.get(k).push(p) : g.set(k, [p]); }
  return [...g].map(([k, a]) => `<div class="grp"><h2>${esc(k)}</h2>${a.map(row).join('')}</div>`).join('');
};
function rInv() {
  const c = countOf(today()), n = P.size, left = L.remaining(P.values(), c, 'all').length, done = n - left;
  const who = c ? [...new Set(Object.values(c.entries || {}).map(e => e.by))].filter(Boolean).join(' et ') : '';
  $('morning').innerHTML = !n ? '' : c?.closedAt
    ? `<div class="morning done"><div><h2>Comptage du matin fait</h2><p>${hour(c.closedAt)}${who ? ', ' + esc(who) : ''}</p></div>${left ? `<button type="button" class="link" data-a="start">Compter ${left > 1 ? 'les ' + left + ' restants' : 'le dernier'}</button>` : ''}</div>`
    : `<div class="morning"><h2>${done ? pl(done, 'produit compté', 'produits comptés') + ' sur ' + n : 'Comptage du matin'}</h2><p>${done ? esc(who) + (who.includes(' et ') ? ' ont commencé.' : ' a commencé.') : n + ' produits, un par un. À deux, prenez chacun une moitié.'}</p>${done ? `<div class="bar"><i style="width:${done / n * 100}%"></i></div>` : ''}<button type="button" class="btn big" data-a="start">${done ? 'Continuer' : 'Commencer'}</button></div>`;
  document.querySelectorAll('.seg [data-a=cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === ui.cat));
  const low = s => all().some(p => p.cat === ui.cat && (!s || p.sub === s) && isLow(p));
  $('chips').innerHTML = ['', ...SUBS[ui.cat]].map(s => `<button type="button" data-a="sub" data-v="${esc(s)}" aria-pressed="${ui.sub === s}">${s || 'Tout'}${low(s) ? '<i aria-label="à commander">•</i>' : ''}</button>`).join('');
  const q = L.norm(ui.q);
  const items = all().filter(p => (q ? L.norm(p.name).includes(q) : p.cat === ui.cat && (!ui.sub || p.sub === ui.sub)));
  $('list').innerHTML = !ready ? '<p class="state">Chargement du stock…</p>'
    : items.length ? group(items, p => (q ? CAT[p.cat] + ', ' : '') + p.sub, rowHtml)
    : `<p class="state">${q ? 'Aucun produit ne correspond.' : 'Rien ici pour l’instant.'}</p>`;
}

/* ---------- À commander ---------- */
const proposals = () => all().map(p => ({ p, u: L.usage(p.id, C, D) })).map(x => ({ ...x, s: L.suggest(x.p, x.u) })).filter(x => x.s);
function rOrd() {
  const items = all().filter(isLow), unset = all().filter(p => !p.set).length, prop = proposals();
  const recent = [...D].sort((a, b) => b.at - a.at).slice(0, 3);
  $('nOrd').textContent = items.length || '';
  $('vOrd').innerHTML = `<div class="acts"><button type="button" class="btn full" data-a="copyOrd" ${items.length ? '' : 'disabled'}>Copier la commande</button><button type="button" class="btn" data-a="deliver">Livraison reçue</button></div>
  ${items.length ? group(items, p => CAT[p.cat], p => `<div class="row low" data-id="${esc(p.id)}"><button type="button" class="nm" data-a="edit">${esc(p.name)}<span>Reste ${fq(total(p))}, on remonte à ${fq(Math.max(+p.par || 0, +p.min))}${p.format ? ' · ' + esc(p.format) : ''}</span></button><div class="qty">${toOrder(p)}</div></div>`) : '<p class="state">Tout est au-dessus du seuil. Rien à commander.</p>'}
  ${unset ? `<div class="tip"><h3>${unset > 1 ? unset + ' seuils pas encore réglés' : 'Un seuil pas encore réglé'}</h3><p>Pour ces produits, la quantité vient d’un chiffre par défaut. L’appli te les demande pendant le comptage.</p></div>` : ''}
  ${prop.length ? `<div class="tip"><h3>${prop.length > 1 ? prop.length + ' seuils à ajuster' : 'Un seuil à ajuster'}</h3><p>D’après ce que vous consommez vraiment : 2 jours d’avance au minimum, 5 jours après commande.</p>${prop.slice(0, 6).map(({ p, u, s }) => `<div class="row" data-id="${esc(p.id)}"><div class="nm">${esc(p.name)}<span>${u.perDay.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par jour. Mini ${fq(p.min)} → ${s.min}, idéal ${fq(p.par)} → ${s.par}</span></div><button type="button" class="btn" data-a="adopt">Adopter</button></div>`).join('')}${prop.length > 1 ? `<button type="button" class="link" data-a="adoptAll">Adopter les ${prop.length}</button>` : ''}</div>` : ''}
  ${recent.length ? `<div class="grp"><h2>Dernières livraisons</h2>${recent.map(l => `<div class="row"><div class="nm">${dShort(l.day)}, ${hour(l.at)}<span>${esc(Object.entries(l.items).map(([id, q]) => fq(q) + ' ' + (P.get(id)?.name || '?')).join(', '))}. Noté par ${esc(l.by)}</span></div></div>`).join('')}</div>` : ''}`;
}

/* ---------- Historique ---------- */
const qAt = (c, id) => c.entries?.[id]?.q ?? c.totals?.[id] ?? null;
function rHist() {
  const ds = C.filter(c => c.closedAt != null).slice(-10).reverse();
  if (!ds.length) { $('vHist').innerHTML = '<p class="state">Aucun comptage terminé pour l’instant.</p>'; return; }
  const items = all(), use = new Map(items.map(p => [p.id, L.usage(p.id, C, D).perDay])), anyUse = [...use.values()].some(x => x != null);
  let cat = '';
  $('vHist').innerHTML = `<div class="acts"><button type="button" class="btn" data-a="xls">Exporter en Excel</button></div><div class="scroll"><table><thead><tr><th>Produit</th><th>Actuel</th>${anyUse ? '<th>Conso/jour</th>' : ''}${ds.map(c => `<th>${dShort(c.id)}</th>`).join('')}</tr></thead><tbody>${items.map(p => {
    const head = p.cat !== cat ? `<tr><td class="cat">${CAT[cat = p.cat]}</td><td colspan="${ds.length + 1 + anyUse}"></td></tr>` : '';
    return head + `<tr><td>${esc(p.name)}</td><td><b>${fq(total(p))}</b></td>${anyUse ? `<td>${use.get(p.id) == null ? '–' : use.get(p.id).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</td>` : ''}${ds.map((c, i) => { const v = qAt(c, p.id), w = ds[i + 1] ? qAt(ds[i + 1], p.id) : null; return v == null ? '<td>–</td>' : `<td class="${w == null || v === w ? '' : v < w ? 'dn' : 'up'}">${fq(v)}</td>`; }).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}

/* ---------- Mots à l'équipe ---------- */
const mineM = () => M.find(m => m.id === db.uid());
let seenAt = +mem.get('seen') || 0;
const unread = () => { const s = Math.max(seenAt, mineM()?.seen || 0); return N.filter(n => n.uid !== db.uid() && n.at > s); };
const when = t => (L.dayKey(new Date(t)) === today() ? hour(t) : dShort(L.dayKey(new Date(t))) + ' à ' + hour(t));
function rNote() {
  const u = db ? unread() : [], last = u.length ? u.reduce((a, b) => (a.at > b.at ? a : b)) : null;
  $('nNote').textContent = u.length || '';
  $('word').innerHTML = last ? `<button type="button" class="word" data-a="tab" data-v="vNote"><b>${esc(last.by)}</b><span>${esc(last.text)}</span></button>` : '';
  const box = $('notes'); if (!box) return;
  const list = [...N].sort((a, b) => b.at - a.at), own = !!mineM()?.owner;
  box.innerHTML = list.length ? list.map(n => {
    const by = M.filter(m => m.id !== n.uid && (m.seen || 0) >= n.at).map(m => m.name);
    return `<div class="msg" data-id="${esc(n.id)}"><p>${esc(n.text)}</p><div><span>${esc(n.by)}, ${when(n.at)}${by.length ? '. Vu par ' + esc(by.join(' et ')) : ''}</span>${n.uid === db.uid() || own ? '<button type="button" class="link" data-a="delNote">Effacer</button>' : ''}</div></div>`;
  }).join('') : '<p class="state">Aucun mot pour l’instant. Écris ici ce que le prochain doit savoir.</p>';
}
function readNotes() {
  if (ui.v !== 'vNote' || document.hidden || run || !unread().length) return;
  seenAt = Math.max(...N.map(n => n.at)); mem.set('seen', seenAt); db.seen(seenAt);
}
function sendNote() {
  const i = $('nt'), text = i.value.trim().slice(0, 500); if (!text) return toast('Écris ton mot d’abord.');
  const id = today() + '-' + Math.random().toString(36).slice(2, 8), n = { text, uid: db.uid(), ...stamp() };
  N.push({ ...n, id }); db.addNote(id, n); i.value = ''; rNote(); toast(navigator.onLine === false ? 'Ton mot partira au retour du réseau.' : 'Mot envoyé');
}

function render() {
  $('today').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  for (const v of ['vInv', 'vOrd', 'vNote', 'vHist']) $(v).hidden = v !== ui.v;
  document.querySelectorAll('.tabs button').forEach(b => (b.dataset.v === ui.v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const off = net.cached || navigator.onLine === false;
  $('net').hidden = !off;
  $('net').textContent = 'Hors ligne. ' + (net.pending ? pl(net.pending, 'changement en attente', 'changements en attente') + '.' : 'Tu peux continuer à compter.');
  rInv(); rOrd(); readNotes(); rNote(); if (ui.v === 'vHist') rHist();
}

/* ---------- Comptage du matin ---------- */
const lastQ = p => { for (let i = C.length - 1; i >= 0; i--) if (C[i].id < today()) { const q = qAt(C[i], p.id); if (q != null) return { q, day: C[i].id }; } return null; };
function openStart() {
  const c = countOf(today()), n = s => L.remaining(P.values(), c, s).length, soft = n('soft'), alc = n('alcool');
  const unset = all().filter(p => !p.set && !c?.entries?.[p.id]).length;
  const go = (scope, label, k) => (k ? `<button type="button" class="btn big${scope === 'all' ? ' full' : ''}" data-a="go" data-v="${scope}">${label}, ${k}</button>` : '');
  openSheet({ t: 'start', th: !!unset }, `<h2>Qu’est-ce que tu comptes ?</h2><div style="display:grid;gap:10px">${soft && alc ? go('all', 'Tout', soft + alc) : ''}${go('soft', 'Seulement les softs', soft)}${go('alcool', 'Seulement les alcools', alc)}</div>
  ${unset ? `<label style="display:flex;gap:12px;align-items:center;margin-top:16px;min-height:44px"><input type="checkbox" id="th" checked style="width:24px;min-height:24px;height:24px;flex:none;accent-color:var(--red)"><span>Régler aussi les seuils au passage<br><span class="mut sm">${unset > 1 ? unset + ' restent' : '1 reste'} à faire, une seule fois par produit</span></span></label>` : ''}`);
}
function go(scope) {
  const th = $('th')?.checked ?? false; closeSheet();
  run = { scope, th, day: today(), done: [], id: null, step: 'q', val: 0 }; next();
}
function next() {
  if (!toastAct) $('toast').hidden = true;
  const left = L.remaining(P.values(), countOf(run.day), run.scope).filter(p => !run.skipped?.has(p.id));
  if (!left.length) return finish();
  show(left[0].id);
}
function show(id, back) {
  const p = P.get(id), e = countOf(run.day)?.entries?.[id];
  Object.assign(run, { id, step: 'q', val: back && e ? e.q : total(p), base: total(p), touched: false }); rCount();
}
function rCount() {
  if (!run) return;
  const p = P.get(run.id); if (run.step !== 'end' && !p) return next();
  const el = $('count'); el.hidden = false; document.body.style.overflow = 'hidden';
  if (run.step === 'end') return rEnd();
  const c = countOf(run.day), pool = all().filter(x => run.scope === 'all' || x.cat === run.scope), n = pool.filter(x => c?.entries?.[x.id]).length;
  const other = c?.entries?.[run.id], theirs = other && other.by !== me && !run.done.includes(run.id);
  const l = lastQ(p), i = Math.floor(run.val), o = run.val - i;
  const head = `<div class="chead"><button type="button" class="round" data-a="stop" aria-label="Quitter le comptage">✕</button><div><b>${esc(p.sub)}</b>${n} sur ${pool.length}</div><span></span><div class="bar"><i style="width:${n / pool.length * 100}%"></i></div></div>`;
  el.innerHTML = run.step === 'q' ? `<div class="cnt">${head}<div class="cmid"><h2>${esc(p.name)}</h2><p class="mut">${[p.format, p.place, l ? `Le ${dShort(l.day)} : ${fq(l.q)}` : ''].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</p>
    ${theirs ? `<p class="note">${esc(other.by)} vient de le compter : ${fq(other.q)}</p>` : ''}
    <div class="bigstep"><button type="button" data-a="cq" data-v="-1" aria-label="Une de moins">−</button><input id="cv" inputmode="decimal" autocomplete="off" aria-label="Bouteilles pleines" value="${i}"><button type="button" data-a="cq" data-v="1" aria-label="Une de plus">+</button></div>
    <p class="lab" style="margin-bottom:8px">Bouteille entamée</p><div class="fracs">${[0, .25, .5, .75].map(f => `<button type="button" data-a="cf" data-v="${f}" aria-pressed="${f === o}">${f ? fq(f) : 'Non'}</button>`).join('')}</div></div>
    <div class="cfoot"><button type="button" class="btn big full" data-a="cok" id="cok">${okLabel(theirs)}</button><div class="duo"><button type="button" class="link" data-a="cback" ${run.done.length ? '' : 'disabled'}>Retour</button><button type="button" class="link" data-a="cskip">Passer</button></div></div></div>`
  : `<div class="cnt">${head}<div class="cmid"><h2>${esc(p.name)}</h2><p class="mut">Tu en as ${fq(total(p))}. Règle ses seuils une fois pour toutes.</p>
    <div class="pair"><div><p class="lab">En dessous de combien on commande ?</p>${stepper('tmin', run.min)}</div><div><p class="lab">On remonte à combien ?</p>${stepper('tpar', run.par)}</div></div></div>
    <div class="cfoot"><button type="button" class="btn big full" data-a="tok">C’est bon</button><div class="duo"><button type="button" class="link" data-a="tlater">Plus tard</button><button type="button" class="link" data-a="tnever">Seulement compter</button></div></div></div>`;
}
const okLabel = theirs => (theirs && !run.touched ? 'Suivant' : run.val === run.base ? `Pareil, ${fq(run.val)}` : `Valider ${fq(run.val)}`);
const stepper = (id, v) => `<div class="step"><button type="button" data-a="st" data-v="-1" data-for="${id}" aria-label="Moins">−</button><input id="${id}" inputmode="decimal" autocomplete="off" value="${v == null || v === '' ? '' : String(v).replace('.', ',')}"><button type="button" data-a="st" data-v="1" data-for="${id}" aria-label="Plus">+</button></div>`;
function readCv() {
  const v = L.parseQ($('cv')?.value); if (v == null) return;
  const i = Math.floor(v), o = v - i; run.val = i + (o || (run.val - Math.floor(run.val)));
}
function countOk() {
  readCv();
  const p = P.get(run.id), other = countOf(run.day)?.entries?.[run.id];
  if (other && other.by !== me && !run.done.includes(run.id) && !run.touched) return next();
  const s = stamp(), q = run.val;
  db.count(run.day, run.id, { q, ...s }, { ...L.split(q), ...s });
  Object.assign(p, L.split(q), s);
  let c = countOf(run.day); if (!c) { C.push(c = { id: run.day, date: run.day, entries: {} }); C.sort((a, b) => (a.id < b.id ? -1 : 1)); } (c.entries ??= {})[run.id] = { q, ...s };
  if (!run.done.includes(run.id)) run.done.push(run.id);
  if (run.th && !p.set) { Object.assign(run, { step: 't', min: p.min, par: p.par }); rCount(); } else next();
}
function thOk() {
  let min = L.parseQ($('tmin').value), par = L.parseQ($('tpar').value);
  if (min == null || par == null) return toast('Mets un chiffre dans les deux cases.');
  if (par < min) return toast('Le stock après commande doit être plus haut que le mini.');
  Object.assign(P.get(run.id), { min, par, set: true }); db.setProduct(run.id, { min, par, set: true }); next();
}
function finish() {
  run.step = 'end';
  const c = countOf(run.day), left = L.remaining(P.values(), c, 'all').length;
  if (!left && c && !c.closedAt) { const f = { closedAt: Date.now(), closedBy: me }; Object.assign(c, f); db.closeCount(run.day, f); }
  rCount();
}
function rEnd() {
  const c = countOf(run.day), left = L.remaining(P.values(), c, 'all'), e = Object.values(c?.entries || {}), low = all().filter(isLow).length;
  const t = e.length ? Math.max(1, Math.round((Math.max(...e.map(x => x.at)) - Math.min(...e.map(x => x.at))) / 6e4)) : 0;
  const s = left.filter(p => p.cat === 'soft').length, a = left.length - s;
  $('count').innerHTML = `<div class="cnt"><div class="chead"><button type="button" class="round" data-a="stop" aria-label="Fermer">✕</button></div><div class="cmid"><h2>${c?.closedAt ? 'Comptage fini' : left.length ? 'Ta partie est finie' : 'Comptage fini'}</h2>
    <p class="mut">${pl(e.length, 'produit compté', 'produits comptés')}${t && t < 120 ? ' en ' + t + ' min' : ''}. ${low ? low + ' à commander.' : 'Rien à commander.'}</p>
    ${left.length ? `<p class="note">Il reste ${[s && pl(s, 'soft'), a && pl(a, 'alcool')].filter(Boolean).join(' et ')} à compter.</p>` : ''}</div>
    <div class="cfoot">${left.length ? `<button type="button" class="btn big full" data-a="rest">Compter le reste</button>${c?.closedAt ? '' : '<button type="button" class="btn big" data-a="closeAnyway">Terminer sans les compter</button>'}` : low ? '<button type="button" class="btn big full" data-a="copyOrd">Copier la commande</button>' : ''}<button type="button" class="btn big" data-a="stop">${left.length && !c?.closedAt ? 'Laisser à un collègue' : 'Voir l’inventaire'}</button></div></div>`;
}
function stop() { run = null; $('count').hidden = true; $('count').innerHTML = ''; document.body.style.overflow = ''; render(); }

/* ---------- Fiches ---------- */
function openSheet(s, html) { sheet = s; $('sheet').innerHTML = html; $('sheet').hidden = $('veil').hidden = false; $('sheet').scrollTop = 0; $('toast').hidden = true; }
function closeSheet() { sheet = null; $('sheet').hidden = $('veil').hidden = true; $('sheet').innerHTML = ''; }
const opts = (a, v) => a.map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
function openProduct(id) {
  const p = id ? P.get(id) : { name: '', cat: ui.cat, sub: ui.sub || SUBS[ui.cat][0], full: 0, open: 0, min: 2, par: 4 };
  openSheet({ t: 'product', id }, `<h2>${id ? esc(p.name) : 'Nouveau produit'}</h2><form id="pf">
  <div class="f"><label for="pq">En stock (3,5 marche aussi)</label>${stepper('pq', total(p))}</div>
  <div class="two"><div class="f"><label for="pmin">Commander sous</label>${stepper('pmin', p.min)}</div><div class="f"><label for="ppar">Remonter à</label>${stepper('ppar', p.par)}</div></div>
  <div class="f"><label for="pn">Nom</label><input id="pn" value="${esc(p.name)}" autocomplete="off"></div>
  <div class="two"><div class="f"><label for="pc">Catégorie</label><select id="pc"><option value="soft">Soft</option><option value="alcool"${p.cat === 'alcool' ? ' selected' : ''}>Alcool</option></select></div><div class="f"><label for="ps">Famille</label><select id="ps">${opts(SUBS[p.cat], p.sub)}</select></div></div>
  <div class="two"><div class="f"><label for="pfo">Format</label><input id="pfo" value="${esc(p.format)}" placeholder="70 cl, 1 L" autocomplete="off"></div><div class="f"><label for="ppl">Emplacement</label><input id="ppl" value="${esc(p.place)}" placeholder="Frigo, réserve" autocomplete="off"></div></div>
  <button class="btn big full" type="submit">Enregistrer</button></form>${id ? '<p class="c"><button type="button" class="link" data-a="del">Supprimer ce produit</button></p>' : ''}`);
}
function saveProduct() {
  const name = $('pn').value.trim(), q = L.parseQ($('pq').value) ?? 0, min = L.parseQ($('pmin').value), par = L.parseQ($('ppar').value);
  if (!name) return toast('Il manque le nom.');
  if (min != null && par != null && par < min) return toast('« Remonter à » doit être plus haut que « Commander sous ».');
  const old = sheet.id && P.get(sheet.id);
  const f = { name, cat: $('pc').value, sub: $('ps').value, format: $('pfo').value.trim(), place: $('ppl').value.trim(), min, par };
  if (!old || min !== old.min || par !== old.par) f.set = true;
  if (!old || q !== total(old)) Object.assign(f, L.split(q), stamp());
  if (old) { Object.assign(old, f); db.setProduct(sheet.id, f); } else { const id = newId(name), p = { ...f, rank: 999 }; P.set(id, { ...p, id }); db.addProduct(id, p); }
  closeSheet(); render(); toast(name + ' enregistré');
}
function bump(id, d) {
  const p = P.get(id); if (!p) return; const s = stamp(), was = { full: +p.full || 0, open: +p.open || 0 };
  if (d < 0 && !was.full) { if (!was.open) return; Object.assign(p, { open: 0 }, s); db.setProduct(id, { open: 0, ...s }); } else { p.full = was.full + d; Object.assign(p, s); db.bump(id, d, s); }
  render(); toast(p.name + ' : ' + fq(total(p)), 'Annuler', () => { const q = P.get(id); if (!q) return; if (was.full === q.full) { q.open = was.open; db.setProduct(id, { open: was.open }); } else { q.full -= d; db.bump(id, -d, {}); } render(); });
}

/* Livraison : pré-remplie avec la commande en cours, ou collée depuis le bon */
function openDeliver() {
  const items = new Map(all().filter(isLow).map(p => [p.id, toOrder(p)]));
  openSheet({ t: 'deliver', items, bad: [] }, ''); rDeliver();
}
function rDeliver() {
  const s = sheet, ids = L.sorted([...s.items.keys()].map(i => P.get(i)).filter(Boolean));
  $('sheet').innerHTML = `<h2>Livraison reçue</h2><p class="c mut sm">${ids.length ? 'Corrige ce qui n’est pas arrivé, puis valide.' : 'Colle le bon ou ajoute les produits arrivés.'}</p>
  ${ids.map(p => `<div class="row" data-id="${esc(p.id)}"><div class="nm">${esc(p.name)}</div><div class="step" style="width:172px">${stepper('dl-' + p.id, s.items.get(p.id)).slice(18, -6)}</div></div>`).join('')}
  ${s.bad.map((b, i) => `<div class="row"><div class="nm">${esc(b.raw)}<em>Pas reconnu, ${fq(b.q)}</em></div><select data-bad="${i}" style="width:172px" aria-label="À quel produit correspond ${esc(b.raw)} ?"><option value="">Ignorer</option>${all().map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>`).join('')}
  <div class="f" style="margin-top:14px"><label for="dadd">Ajouter un produit</label><select id="dadd"><option value="">Choisir…</option>${all().filter(p => !s.items.has(p.id)).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>
  <div class="f"><label for="dpaste">Ou coller le bon lu par Claude</label><textarea id="dpaste" rows="3" placeholder="12 x Cranberry"></textarea></div>
  <button type="button" class="btn big full" data-a="dok" ${ids.length ? '' : 'disabled'}>Ajouter au stock</button>`;
}
const readDeliver = () => { for (const id of sheet.items.keys()) { const i = $('dl-' + id); if (i) sheet.items.set(id, L.parseQ(i.value) ?? 0); } };
function deliverOk() {
  readDeliver();
  const items = Object.fromEntries([...sheet.items].filter(([id, q]) => q > 0 && P.has(id))), n = Object.keys(items).length;
  if (!n) return toast('Aucune quantité à ajouter.');
  const id = today() + '-' + Math.random().toString(36).slice(2, 7), rec = { day: today(), items, ...stamp() };
  db.deliver(id, rec); closeSheet(); toast(pl(n, 'produit ajouté', 'produits ajoutés') + ' au stock', 'Annuler', () => db.undoDelivery(id, rec));
}

/* Réglages */
async function openSettings() {
  const mine = M.find(m => m.id === db.uid()), owner = !!mine?.owner;
  openSheet({ t: 'settings' }, `<h2>Réglages</h2><form id="nf"><div class="f"><label for="sn">Ton prénom</label><div class="tools" style="margin:0"><input id="sn" value="${esc(me)}" autocomplete="given-name"><button class="btn" type="submit">Changer</button></div></div></form>
  <h3>L’équipe</h3>${M.map(m => `<div class="row" data-id="${esc(m.id)}"><div class="nm">${esc(m.name)}${m.id === db.uid() ? '<span>C’est toi</span>' : ''}</div>${owner && m.id !== db.uid() ? '<button type="button" class="link" data-a="kick">Retirer</button>' : ''}</div>`).join('')}
  ${owner ? `<h3>Code d’équipe</h3><p class="code" id="code">…</p><div class="acts" style="margin-top:0"><button type="button" class="btn full" data-a="invite">Copier l’invitation</button><button type="button" class="btn" data-a="recode">Changer le code</button></div><p class="mut sm">Changer le code ne déconnecte personne. Pour quelqu’un qui part : retire-le, puis change le code.</p><h3>Ton code de responsable</h3><p class="code" id="acode">…</p><p class="mut sm">Garde-le pour toi. Si tu changes de téléphone, tape-le à la place du code d’équipe pour retrouver tes droits.</p>` : ''}
  <h3>Données</h3><button type="button" class="btn big" data-a="xls">Exporter en Excel</button><p class="c"><button type="button" class="link" data-a="close">Fermer</button></p>`);
  if (owner) { try { const c = await db.codes(); if ($('code')) { $('code').textContent = sheet.code = c.team; $('acode').textContent = c.admin; } } catch { if ($('code')) $('code').textContent = $('acode').textContent = 'Il faut du réseau'; } }
}
const invite = code => `Salut voici l'appli pour l'inventaire du bar.\n\n1. Ouvre ce lien : ${location.origin + location.pathname}\n2. Ajoute-la à ton écran d'accueil (Partager puis Sur l'écran d'accueil)\n3. Ouvre-la depuis l'icône et tape ce code : ${code}`;

async function exportXls() {
  toast('Préparation du fichier…');
  try {
    const X = await import('./vendor/xlsx.js'), wb = X.utils.book_new(), n = v => (v == null || v === '' ? '' : +v), done = C.filter(c => c.closedAt != null);
    const a = X.utils.aoa_to_sheet([['Catégorie', 'Famille', 'Produit', 'Format', 'Emplacement', 'Stock', 'Commander sous', 'Remonter à', 'À commander', 'Conso par jour'], ...all().map(p => [CAT[p.cat], p.sub, p.name, p.format || '', p.place || '', total(p), n(p.min), n(p.par), toOrder(p) || '', L.usage(p.id, C, D).perDay ?? ''])]);
    a['!cols'] = [9, 11, 27, 13, 16, 8, 15, 12, 13, 14].map(wch => ({ wch })); X.utils.book_append_sheet(wb, a, 'Inventaire');
    const b = X.utils.aoa_to_sheet([['Produit', ...done.map(c => c.id)], ...all().map(p => [p.name, ...done.map(c => qAt(c, p.id) ?? '')])]);
    b['!cols'] = [{ wch: 27 }, ...done.map(() => ({ wch: 11 }))]; X.utils.book_append_sheet(wb, b, 'Comptages');
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name = 'Inventaire Beach Bar ' + today() + '.xlsx';
    const file = new File([X.write(wb, { bookType: 'xlsx', type: 'array' })], name, { type });
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const l = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name }); l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5e3); toast('Fichier Excel prêt'); }
  } catch (e) { if (e?.name !== 'AbortError') toast('Export impossible ici.'); }
}

/* ---------- Événements ---------- */
const A = {
  tab: (b, v) => { ui.v = v; render(); scrollTo(0, 0); }, cat: (b, v) => { ui.cat = v; ui.sub = ''; rInv(); }, sub: (b, v) => { ui.sub = v; rInv(); },
  new: () => openProduct(null), edit: (b, v, id) => openProduct(id), bump: (b, v, id) => bump(id, +v),
  start: openStart, go: (b, v) => go(v), stop,
  cq: (b, v) => { readCv(); run.val = Math.max(0, run.val + +v); if (run.val < 0) run.val = 0; run.touched = true; $('cv').value = Math.floor(run.val); cSync(); },
  cf: (b, v) => { readCv(); run.val = Math.floor(run.val) + +v; run.touched = true; cSync(); },
  cok: countOk, cskip: () => { (run.skipped ??= new Set()).add(run.id); next(); },
  cback: () => { const id = run.done.pop(); if (id) { show(id, true); run.touched = true; rCount(); } },
  tok: thOk, tlater: next, tnever: () => { run.th = false; next(); },
  rest: () => { const s = L.remaining(P.values(), countOf(run.day), run.scope).length ? run.scope : 'all'; Object.assign(run, { scope: s, skipped: null, done: [] }); next(); },
  closeAnyway: () => { const f = { closedAt: Date.now(), closedBy: me }; const c = countOf(run.day); if (c) Object.assign(c, f); db.closeCount(run.day, { date: run.day, ...f }); stop(); toast('Comptage terminé'); },
  st: (b, v) => { const i = $(b.dataset.for); i.value = String(Math.max(0, (L.parseQ(i.value) ?? 0) + +v)).replace('.', ','); },
  copyOrd: () => copy(L.orderText(P.values()), 'Commande copiée'), deliver: openDeliver, dok: deliverOk,
  adopt: (b, v, id) => { const x = proposals().find(y => y.p.id === id); if (x) { db.setProduct(id, { ...x.s, set: true }); Object.assign(P.get(id), x.s, { set: true }); render(); } },
  adoptAll: () => { for (const { p, s } of proposals()) { db.setProduct(p.id, { ...s, set: true }); Object.assign(P.get(p.id), s, { set: true }); } render(); toast('Seuils ajustés'); },
  del: b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Toucher encore pour supprimer'; return; } const p = P.get(sheet.id); db.delProduct(sheet.id); P.delete(sheet.id); closeSheet(); render(); toast((p?.name || 'Produit') + ' supprimé', 'Annuler', () => { const { id, ...r } = p; db.addProduct(id, r); }); },
  settings: openSettings, close: closeSheet, xls: exportXls,
  delNote: (b, v, id) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Toucher encore'; return; } N = N.filter(n => n.id !== id); db.delNote(id); rNote(); },
  invite: () => sheet.code && copy(invite(sheet.code), 'Invitation copiée'),
  recode: async b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Toucher encore'; return; } const c = L.newCode(); try { await db.setCode(c); sheet.code = c; $('code').textContent = c; b.textContent = 'Changer le code'; b.dataset.sure = ''; toast('Nouveau code actif'); } catch { toast('Il faut du réseau pour changer le code.'); } },
  kick: (b, v, id) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Toucher encore'; return; } db.kick(id); b.closest('.row').remove(); },
  toast: () => { const f = toastAct; $('toast').hidden = true; toastAct = null; f?.(); },
};
function cSync() { document.querySelectorAll('.fracs button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === run.val - Math.floor(run.val))); $('cok').textContent = okLabel(false); }
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a]?.(b, b.dataset.v, b.closest('[data-id]')?.dataset.id); });
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'pf') saveProduct(); if (e.target.id === 'ntf') sendNote(); if (e.target.id === 'nf') { const n = $('sn').value.trim(); if (n) { me = n; mem.set('name', n); db.rename(n); closeSheet(); toast('Salut ' + n); } } });
document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; rInv(); } if (e.target.id === 'cv') { run.touched = true; readCv(); cSync(); } });
document.addEventListener('focusin', e => { if (e.target.id === 'cv' || e.target.closest('.step')) e.target.select?.(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet) closeSheet(); if (e.key === 'Enter' && e.target.id === 'cv') { e.preventDefault(); countOk(); } });
document.addEventListener('change', e => {
  if (e.target.id === 'pc') $('ps').innerHTML = opts(SUBS[e.target.value]);
  if (e.target.id === 'dadd' && e.target.value) { readDeliver(); sheet.items.set(e.target.value, 1); rDeliver(); }
  if (e.target.dataset.bad && e.target.value) { readDeliver(); const [b] = sheet.bad.splice(+e.target.dataset.bad, 1); sheet.items.set(e.target.value, (sheet.items.get(e.target.value) || 0) + b.q); rDeliver(); }
  if (e.target.id === 'dpaste') { const r = L.parseDelivery(e.target.value, P.values()); if (!r.length) return toast('Je n’ai pas trouvé de quantité dans ce texte.'); sheet.items = new Map(); for (const x of r) if (x.id) sheet.items.set(x.id, (sheet.items.get(x.id) || 0) + x.q); sheet.bad = r.filter(x => !x.id); rDeliver(); }
});
document.addEventListener('paste', e => { if (e.target.id === 'dpaste') setTimeout(() => e.target.dispatchEvent(new Event('change', { bubbles: true }))); });
addEventListener('online', () => ready && render()); addEventListener('offline', () => ready && render());
document.addEventListener('visibilitychange', () => { if (!document.hidden && ready && !run) render(); });

/* ---------- Ouverture ---------- */
const gate = html => { $('gate').innerHTML = `<div class="gate"><img src="icons/logo.svg" alt="" width="88" height="88"><h1>Beach Bar</h1>${html}</div>`; $('gate').hidden = false; $('app').hidden = true; };
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;

function enter() {
  $('gate').hidden = true; $('gate').innerHTML = ''; $('app').hidden = false; render();
  let t = 0; const soon = () => { clearTimeout(t); t = setTimeout(() => { if (run) { if (run.step === 'q' && !run.touched && document.activeElement?.id !== 'cv') { const p = P.get(run.id); if (p) { run.base = total(p); if (!run.done.includes(run.id)) run.val = total(p); } rCount(); } else if (run.step === 'end') rCount(); } render(); }, 30); };
  db.onError(e => toast(e?.code === 'permission-denied' ? 'Refusé : tu n’es plus dans l’équipe.' : 'Une modification n’a pas pu être enregistrée.'));
  db.listen({
    products: (a, cached) => { if (cached && !a.length && !ready) return; P = new Map(a.map(p => [p.id, p])); ready = true; soon(); },
    counts: a => { C = a.sort((x, y) => (x.id < y.id ? -1 : 1)); soon(); },
    deliveries: a => { D = a; soon(); }, notes: a => { N = a; soon(); }, members: a => { M = a; soon(); },
    status: s => { net = s; soon(); },
    lost: e => { if (e?.code === 'permission-denied') { mem.set('in', ''); boot('Tu n’es plus dans l’équipe. Demande le nouveau code.'); } },
  });
}
async function boot(msg) {
  if (!db.demo && !standalone() && /iPhone|iPad/.test(navigator.userAgent) && !boot.web) {
    gate(`<p>Installe l’appli d’abord, ça prend 10 secondes.</p><ol><li>Dans Safari, touche Partager (dans le menu ••• si tu ne le vois pas)</li><li>Choisis « Sur l’écran d’accueil » (« Add to Home Screen »), puis « Ajouter » (« Add »)</li><li>Ouvre Beach Bar depuis son icône</li></ol><button type="button" class="link" id="web">Continuer ici sans installer</button>`);
    $('web').onclick = () => { boot.web = true; boot(); }; return;
  }
  if (mem.get('in') && db.uid()) return enter();
  gate('<p class="mut">Connexion…</p>');
  let exists; try { exists = await db.teamExists(); } catch { gate('<p>Il faut du réseau pour la première connexion.</p><button type="button" class="btn big full" id="again">Réessayer</button>'); $('again').onclick = () => boot(); return; }
  gate(`<p>${esc(msg || (exists ? 'Tape le code que ton collègue t’a donné. Une seule fois.' : 'Première ouverture : crée l’équipe.'))}</p><form id="gf"><div class="f"><label for="gn">Ton prénom</label><input id="gn" value="${esc(me)}" autocomplete="given-name" required></div>
  ${exists ? '<div class="f"><label for="gc">Code d’équipe</label><input id="gc" class="up" autocomplete="off" autocapitalize="characters" spellcheck="false" required></div>' : '<div class="f"><label for="gs">Stock à reprendre (fichier)</label><input id="gs" type="file" accept=".json,application/json"></div>'}
  <button class="btn big full" type="submit">${exists ? 'Entrer' : 'Créer l’équipe'}</button><p class="err" id="ge" role="alert"></p></form>`);
  $('gf').onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector('[type=submit]'); b.disabled = true; $('ge').textContent = ''; me = $('gn').value.trim(); mem.set('name', me);
    try {
      if (exists) await db.join(me, L.cleanCode($('gc').value));
      else { const f = $('gs').files[0]; await db.create(me, { team: L.newCode(), admin: L.newCode(12) }, f ? JSON.parse(await f.text()) : null); }
      mem.set('in', '1'); navigator.storage?.persist?.(); enter();
    } catch (x) { b.disabled = false; $('ge').textContent = x?.code === 'permission-denied' ? 'Ce code n’est pas le bon.' : x instanceof SyntaxError ? 'Ce fichier n’est pas un stock Beach Bar.' : 'Pas de réseau, réessaie.'; }
  };
}

/* Mise à jour : l'appli se remplace toute seule quand on la quitte des yeux, jamais pendant un comptage. */
function updates() {
  if (!('serviceWorker' in navigator)) return;
  let fresh = null, going = false; const had = !!navigator.serviceWorker.controller;
  const apply = () => { if (fresh && document.hidden && !run && !sheet && !$('nt')?.value) fresh.postMessage('go'); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !going) { going = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(r => {
    const look = w => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { fresh = w; apply(); } });
    if (r.waiting && navigator.serviceWorker.controller) fresh = r.waiting;
    r.addEventListener('updatefound', () => look(r.installing));
    document.addEventListener('visibilitychange', () => { if (document.hidden) apply(); else r.update().catch(() => {}); });
  }).catch(() => {});
}

(async () => {
  try {
    if (self.BB_TEST) { db = await (await import('./demo.js')).open(self.BB_SEED ? await (await fetch('seed.json')).json() : null); }
    else { updates(); db = await (await import('./fire.js')).open(firebaseConfig); }
    self.BB = { db, get P() { return P; }, get C() { return C; }, get D() { return D; }, get N() { return N; }, get M() { return M; } }; // pour les tests
    await boot();
  } catch (e) {
    console.error(e);
    gate('<p>L’appli n’a pas pu s’ouvrir. Vérifie le réseau, puis réessaie.</p><button type="button" class="btn big full" id="again">Réessayer</button>'); $('again').onclick = () => location.reload();
  }
})();
