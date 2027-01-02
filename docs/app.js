import * as L from './logic.js';
import { firebaseConfig } from './config.js';
import * as F from './face.js';

const { SUBS, CAT, fq, total, isLow, toOrder, hour, dShort } = L;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mem = { get: k => { try { return localStorage.getItem('bb.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('bb.' + k, v); } catch {} } };
const pl = (n, one, many = one + 's') => n + ' ' + (n > 1 ? many : one);

let db, me = mem.get('name') || '';
let P = new Map(), C = [], D = [], M = [], N = [], ready = false, net = { pending: 0, cached: false };
let ui = { v: 'vInv', cat: 'soft', sub: '', q: '' };
let sheet = null;   // fiche ouverte
let toastAct = null, toastT = 0;

const today = () => L.dayKey();
const all = () => L.sorted(P.values());
const stamp = () => ({ at: Date.now(), by: me });
const newId = s => (L.norm(s).replace(/ /g, '-').slice(0, 30) || 'x') + '-' + Math.random().toString(36).slice(2, 6);

/* ---------- Messages ---------- */
function toast(msg, label, act) {
  const t = $('toast'); t.firstElementChild.textContent = msg; t.lastElementChild.textContent = label || '';
  toastAct = act || null; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, act ? 6000 : 3200);
}
// N'écrit que si le contenu a changé : un écran immobile ne perd pas l'appui en cours.
const put = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; } };
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Copie refusée par le téléphone.'); }
}

/* ---------- Personnes ---------- */
const TONES = ['#B3253B', '#27304A', '#2F6B4F', '#1F6478', '#6B3E75', '#87560F'];
const tone = name => { const i = [...M].sort((a, b) => a.at - b.at).findIndex(m => m.name === name); return TONES[(i < 0 ? [...String(name)].reduce((n, c) => n + c.charCodeAt(0), 0) : i) % TONES.length]; };
const av = name => `<i class="av" style="background:${tone(name)}" aria-hidden="true">${esc([...String(name || '?')].slice(0, 2).join(''))}</i>`;
// L'identifiant d'un mouvement finit par « .début-du-compte » : on retrouve la personne même si elle change de prénom.
const tag = () => '.' + db.uid().slice(0, 6);
const who = l => { const t = /\.(\w{4,6})(?:~|$)/.exec(l.id)?.[1]; return (t && M.find(m => m.id.startsWith(t))?.name) || l.by; };
const btl = n => fq(n) + (n >= 2 ? ' bouteilles' : ' bouteille');

/* ---------- Mouvements : tout ce qui change le stock laisse une trace visible par l'équipe ---------- */
const own = new Set();
function apply(pid, d, out, s) { // copie locale, sans attendre la base ; renvoie ce qu'il faut envoyer
  const p = P.get(pid), { inc, set } = L.shift(p, d), stock = { ...set, ...s }; p.full = (+p.full || 0) + inc; Object.assign(p, stock);
  let c = C.find(x => x.id === today()); if (!c) C.push(c = { id: today(), date: today(), entries: {} });
  const e = (c.entries ??= {})[pid] ??= {}; e.d = (e.d || 0) + d; if (out) e.out = (e.out || 0) + out;
  return [pid, stock, inc, d, out];
}
const freshId = k => (k ? k + '_' : '') + today() + '-' + Math.random().toString(36).slice(2, 8) + tag();
function move(pid, d, k, id = freshId(k)) {
  const s = stamp(), rec = { day: today(), items: { [pid]: d }, ...s };
  own.add(id); D.push({ ...rec, id }); db.move(id, rec, ...apply(pid, d, L.outOf(k, d), s)); return id;
}
function undo(ids) {
  let last = null;
  for (const id of ids) {
    const l = D.find(x => x.id === id); if (!l || l.day !== today()) continue; D = D.filter(x => x !== l);
    for (const [pid, d] of Object.entries(l.items)) { const p = P.get(pid); if (!p) continue; last = p; db.unmove(id, l.day, ...apply(pid, -d, -L.outOf(L.kind(id), d), stamp())); }
  }
  render(); return last;
}
// Mettre un produit à une valeur : l'écart se calcule sur le stock du moment, pas sur celui d'il y a cinq minutes.
function setTo(pid, q) {
  const p = P.get(pid), d = L.quarter(q - L.raw(p)); if (!d) return null;
  return move(pid, d, d < 0 && d > -1 && !+p.open ? 'o' : 'c');
}
function bump(id, d) {
  const p = P.get(id); if (!p) return;
  if (d < 0) {
    if (total(p) <= 0) return toast('Il n’en reste plus.');
    const m = +p.full >= 1 ? move(id, -1, 's') : move(id, -L.raw(p), 'f'); render();
    return toast(`${p.name} : reste ${fq(total(p))}`, 'Annuler', () => undo([m]));
  }
  // Un « + » juste après son propre « − » annule l'erreur au lieu d'ajouter une ligne.
  const slip = D.filter(l => own.has(l.id) && l.day === today() && (L.kind(l.id) === 'f' || l.items[id] === -1 && L.kind(l.id) === 's') && l.items[id] && Date.now() - l.at < 6e5).sort((a, b) => b.at - a.at)[0];
  const m = slip ? null : move(id, total(p) + 1 - L.raw(p), 'r'); if (slip) undo([slip.id]); else render();
  toast(`${p.name} : ${fq(total(P.get(id)))}`, m ? 'Annuler' : '', m ? () => undo([m]) : null);
}
const saying = g => {
  const n = P.get(g.pid)?.name || 'un produit supprimé';
  return g.k === 's' ? `a enlevé ${fq(-g.q)} ${n}` : g.k === 'r' ? `a ajouté ${fq(g.q)} ${n}` : g.k === 'f' ? `a fini la bouteille entamée de ${n}` : g.k === 'o' ? `a ouvert une bouteille de ${n}`
    : g.k === 'c' ? `a compté ${n}${g.q ? ` (${g.q > 0 ? '+' : '−'}${fq(Math.abs(g.q))})` : ''}`
    : 'a noté une livraison : ' + Object.entries(g.items).map(([id, q]) => fq(q) + ' ' + (P.get(id)?.name || 'produit supprimé')).join(', ');
};
/* Ce que les autres viennent de faire : la ligne s'allume et un message passe. */
let known = null; const flash = new Map();
function news(a) {
  const live = known ? a.filter(l => !known.has(l.id) && !own.has(l.id) && Date.now() - l.at < 3e5) : [];
  known = new Set([...(known || []), ...a.map(l => l.id)]); if (!live.length) return;
  for (const l of live) for (const pid in l.items) flash.set(pid, Date.now() + 2600);
  setTimeout(() => { for (const [k, t] of flash) if (t <= Date.now()) flash.delete(k); }, 2700);
  return L.feed(a, who).find(g => g.src.some(l => live.includes(l)));
}

/* ---------- Stock ---------- */
function rowHtml(p) {
  const low = isLow(p), fresh = p.by && p.at && L.dayKey(new Date(p.at)) === today();
  const info = [p.format, p.place, p.by && p.at ? (fresh ? hour(p.at) : dShort(L.dayKey(new Date(p.at)))) + ', ' + p.by : ''].filter(Boolean).join(' · ');
  return `<div class="row${low ? ' low' : ''}${flash.has(p.id) ? ' flash' : ''}" data-id="${esc(p.id)}"><button type="button" class="nm" data-a="edit">${esc(p.name)}${info ? `<span>${esc(info)}</span>` : ''}${L.raw(p) < 0 ? '<em>À recompter</em>' : low ? `<em>Commander ${toOrder(p)}</em>` : ''}</button>
  <div class="ctr"><button type="button" class="out" data-a="bump" data-v="-1" aria-label="Enlever une bouteille : ${esc(p.name)}">−</button><button type="button" class="val" data-a="pad" aria-label="${esc(p.name)} : ${fq(total(p))}. Toucher pour corriger">${fq(total(p))}</button><button type="button" data-a="bump" data-v="1" aria-label="Ajouter une bouteille : ${esc(p.name)}">+</button></div></div>`;
}
const group = (items, key, row) => {
  const g = new Map(); for (const p of items) { const k = key(p); g.has(k) ? g.get(k).push(p) : g.set(k, [p]); }
  return [...g].map(([k, a]) => `<div class="grp" data-g="${esc(k)}"><h2>${esc(k)}</h2>${a.map(row).join('')}</div>`).join('');
};
function rInv() {
  const outs = [...L.outBy(D, today(), who)].sort((a, b) => b[1] - a[1]);
  put($('day'), ui.sort ? '' : `<button type="button" class="day" data-a="tab" data-v="vHist"><span>Enlevé aujourd’hui</span>${outs.slice(0, 3).map(([n, q]) => `<b>${av(n)}${fq(q)}</b>`).join('') || '<b>0</b>'}</button>`);
  document.querySelectorAll('.seg [data-a=cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === ui.cat));
  const low = s => all().some(p => p.cat === ui.cat && (!s || p.sub === s) && isLow(p));
  put($('chips'), ['', ...SUBS[ui.cat]].map(s => `<button type="button" data-a="sub" data-v="${esc(s)}" aria-pressed="${ui.sub === s}">${s || 'Tout'}${low(s) ? '<i aria-label="à commander">•</i>' : ''}</button>`).join(''));
  const q = L.norm(ui.q);
  const items = all().filter(p => (q ? L.norm(p.name).includes(q) : p.cat === ui.cat && (!ui.sub || p.sub === ui.sub)));
  put($('sortbar'), ui.sort ? '<p>Tiens la poignée et glisse le produit à sa place.</p><button type="button" class="btn full" data-a="sort">Terminé</button>'
    : items.length > 1 && !q ? '<button type="button" class="link" data-a="sort">Changer l’ordre</button>' : '');
  put($('list'), !ready ? '<p class="state">Chargement du stock…</p>'
    : items.length ? group(items, p => (q ? CAT[p.cat] + ', ' : '') + p.sub, ui.sort ? p => `<div class="row drag" data-id="${esc(p.id)}"><div class="nm">${esc(p.name)}</div><button type="button" class="grip" aria-label="Déplacer ${esc(p.name)}. Flèches haut et bas au clavier"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button></div>` : rowHtml)
    : `<p class="state">${q ? 'Aucun produit ne correspond.' : 'Rien ici pour l’instant.'}</p>`);
}

/* ---------- Ordre de la liste : on glisse, et l'équipe voit le même ordre ---------- */
function saveOrder() {
  const r = {};
  document.querySelectorAll('#list .grp').forEach(g => g.querySelectorAll('.row').forEach((el, i) => { const p = P.get(el.dataset.id); if (p && p.rank !== i + 1) r[p.id] = p.rank = i + 1; }));
  if (Object.keys(r).length) db.ranks(r);
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest?.('.grip'); if (!h) return; e.preventDefault();
  const el = h.closest('.row'), box = el.parentElement; let y = e.clientY, from = y, sy = scrollY, raf = 0;
  h.setPointerCapture(e.pointerId); el.classList.add('lift');
  const step = () => {
    if (y < 130) scrollBy(0, -9); else if (y > innerHeight - 130) scrollBy(0, 9);
    let d = y - from + scrollY - sy; el.style.transform = `translateY(${d}px)`;
    const mid = el.getBoundingClientRect().top + el.offsetHeight / 2, up = el.previousElementSibling, dn = el.nextElementSibling, was = el.offsetTop;
    if (up?.matches('.row') && mid < up.getBoundingClientRect().top + up.offsetHeight / 2) box.insertBefore(el, up);
    else if (dn?.matches('.row') && mid > dn.getBoundingClientRect().top + dn.offsetHeight / 2) box.insertBefore(dn, el);
    if (el.offsetTop !== was) { from += el.offsetTop - was; el.style.transform = `translateY(${y - from + scrollY - sy}px)`; }
    raf = requestAnimationFrame(step);
  };
  const mv = ev => { y = ev.clientY; }, end = () => { cancelAnimationFrame(raf); h.removeEventListener('pointermove', mv); el.classList.remove('lift'); el.style.transform = ''; saveOrder(); };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', end, { once: true }); h.addEventListener('pointercancel', end, { once: true }); raf = requestAnimationFrame(step);
});
document.addEventListener('keydown', e => {
  const h = e.target.closest?.('.grip'), up = e.key === 'ArrowUp'; if (!h || !up && e.key !== 'ArrowDown') return; e.preventDefault();
  const el = h.closest('.row'), o = up ? el.previousElementSibling : el.nextElementSibling; if (!o?.matches('.row')) return;
  up ? o.before(el) : o.after(el); h.focus(); saveOrder();
});

/* ---------- À commander ---------- */
const proposals = () => all().map(p => ({ p, u: L.usage(p, C) })).map(x => ({ ...x, s: L.suggest(x.p, x.u) })).filter(x => x.s);
function rOrd() {
  const items = all().filter(isLow), unset = all().filter(p => !p.set && +p.min > 0).length, prop = proposals(), zero = all().filter(p => total(p) <= 0 && !(+p.min > 0));
  const recent = L.feed(D, who).filter(g => g.k === 'l').slice(0, 3);
  $('nOrd').textContent = items.length || '';
  put($('vOrd'), `<div class="acts"><button type="button" class="btn full" data-a="copyOrd" ${items.length ? '' : 'disabled'}>Copier la commande</button><button type="button" class="btn" data-a="deliver">Livraison reçue</button></div>
  ${items.length ? group(items, p => CAT[p.cat], p => `<div class="row low" data-id="${esc(p.id)}"><button type="button" class="nm" data-a="edit">${esc(p.name)}<span>Reste ${fq(total(p))}, on remonte à ${fq(Math.max(+p.par || 0, +p.min))}${p.format ? ' · ' + esc(p.format) : ''}</span></button><div class="qty">${toOrder(p)}</div></div>`) : `<p class="state">${zero.length ? 'Rien sous un seuil, mais regarde les produits à 0 ci-dessous.' : 'Tout est au-dessus du seuil. Rien à commander.'}</p>`}
  ${zero.length ? `<div class="tip"><h3>${pl(zero.length, 'produit', 'produits')} à 0, sans seuil</h3><p>Ils ne passeront jamais en commande tout seuls. Touche un produit pour mettre « Commander sous ».</p><details><summary>Voir la liste</summary>${zero.map(p => `<div class="row" data-id="${esc(p.id)}"><button type="button" class="nm" data-a="edit">${esc(p.name)}<span>${esc(p.sub)}</span></button></div>`).join('')}</details></div>` : ''}
  ${unset ? `<div class="tip"><h3>${unset > 1 ? unset + ' seuils pas encore réglés' : 'Un seuil pas encore réglé'}</h3><p>Pour ces produits, la quantité vient d’un chiffre par défaut. Touche un produit pour mettre le tien.</p></div>` : ''}
  ${prop.length ? `<div class="tip"><h3>${prop.length > 1 ? prop.length + ' seuils à ajuster' : 'Un seuil à ajuster'}</h3><p>D’après ce que vous consommez vraiment : 2 jours d’avance au minimum, 5 jours après commande.</p>${prop.slice(0, 6).map(({ p, u, s }) => `<div class="row" data-id="${esc(p.id)}"><div class="nm">${esc(p.name)}<span>${u.perDay.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par jour. Mini ${fq(p.min)} → ${s.min}, idéal ${fq(p.par)} → ${s.par}</span></div><button type="button" class="btn" data-a="adopt">Adopter</button></div>`).join('')}${prop.length > 1 ? `<button type="button" class="link" data-a="adoptAll">Adopter les ${prop.length}</button>` : ''}</div>` : ''}
  ${recent.length ? `<div class="grp"><h2>Dernières livraisons</h2>${recent.map(l => `<div class="row"><div class="nm">${dShort(l.day)}, ${hour(l.at)}<span>${esc(Object.entries(l.items).map(([id, q]) => fq(q) + ' ' + (P.get(id)?.name || 'produit supprimé')).join(', '))}. Noté par ${esc(l.by)}</span></div></div>`).join('')}</div>` : ''}`);
}

/* ---------- Journée ---------- */
const evHtml = (g, who = true) => `<div class="ev" data-ids="${esc(g.src.map(l => l.id).join(' '))}">${who ? av(g.by) : ''}<p>${who ? `<b>${esc(g.by)}</b> ` : ''}${esc(who ? saying(g) : saying(g).replace(/^a /, '').replace(/^./, c => c.toUpperCase()))}<span>${hour(g.at)}</span></p>${g.day === today() && (g.by === me || mineM()?.owner) ? '<button type="button" class="link" data-a="back"' + (g.k === 'l' ? ' data-ask="1"' : '') + '>Annuler</button>' : ''}</div>`;
const dayName = k => (k === today() ? 'Aujourd’hui' : new Date(k + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
function rHist() {
  const f = L.feed(D, who), days = [...new Set(f.map(g => g.day))].slice(0, 2);
  const ds = C.filter(c => c.id < today()).slice(-10).reverse(), items = all(), use = new Map(items.map(p => [p.id, L.usage(p, C).perDay])), anyUse = [...use.values()].some(x => x != null);
  let cat = '';
  put($('vHist'), (days.length ? days.map(k => `<div class="grp"><h2>${esc(dayName(k))}</h2>${f.filter(g => g.day === k).map(g => evHtml(g)).join('')}</div>`).join('') : '<p class="state">Rien n’a bougé aujourd’hui.</p>')
  + (ds.length ? `<div class="grp"><h2>Stock jour par jour</h2></div><div class="scroll"><table><thead><tr><th>Produit</th><th>Actuel</th>${anyUse ? '<th>Conso/jour</th>' : ''}${ds.map(c => `<th>${dShort(c.id)}</th>`).join('')}</tr></thead><tbody>${items.map(p => {
    const v = L.byDay(p, C), head = p.cat !== cat ? `<tr><td class="cat">${CAT[cat = p.cat]}</td><td colspan="${ds.length + 1 + anyUse}"></td></tr>` : '';
    return head + `<tr><td>${esc(p.name)}</td><td><b>${fq(total(p))}</b></td>${anyUse ? `<td>${use.get(p.id)?.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) ?? '–'}</td>` : ''}${ds.map((c, i) => { const q = v.get(c.id), w = ds[i + 1] ? v.get(ds[i + 1].id) : null; return q == null ? '<td>–</td>' : `<td class="${w == null || q === w ? '' : q < w ? 'dn' : 'up'}">${fq(q)}</td>`; }).join('')}</tr>`;
  }).join('')}</tbody></table></div><div class="acts"><button type="button" class="btn" data-a="xls">Exporter en Excel</button></div>` : ''));
}

/* ---------- Mots à l'équipe ---------- */
const mineM = () => M.find(m => m.id === db.uid());
let seenAt = +mem.get('seen') || 0;
const unread = () => { const s = Math.max(seenAt, mineM()?.seen || 0); return N.filter(n => n.uid !== db.uid() && n.at > s); };
const when = t => (L.dayKey(new Date(t)) === today() ? hour(t) : dShort(L.dayKey(new Date(t))) + ' à ' + hour(t));
function rNote() {
  const u = db ? unread() : [], last = u.length ? u.reduce((a, b) => (a.at > b.at ? a : b)) : null;
  $('nNote').textContent = u.length || '';
  put($('word'), last ? `<button type="button" class="word" data-a="tab" data-v="vNote"><b>${esc(last.by)}</b><span>${esc(last.text)}</span></button>` : '');
  const box = $('notes'); if (!box) return;
  const list = [...N].sort((a, b) => b.at - a.at), own = !!mineM()?.owner;
  put(box, list.length ? list.map(n => {
    const by = M.filter(m => m.id !== n.uid && (m.seen || 0) >= n.at).map(m => m.name);
    return `<div class="msg" data-id="${esc(n.id)}"><p>${esc(n.text)}</p><div><span>${esc(n.by)}, ${when(n.at)}${by.length ? '. Vu par ' + esc([...new Set(by)].join(' et ')) : ''}</span>${n.uid === db.uid() || own ? '<button type="button" class="link" data-a="delNote">Effacer</button>' : ''}</div></div>`;
  }).join('') : '<p class="state">Aucun mot pour l’instant. Écris ici ce que le prochain doit savoir.</p>');
}
function readNotes() {
  if (ui.v !== 'vNote' || document.hidden || !unread().length) return;
  seenAt = Math.max(...N.map(n => n.at)); mem.set('seen', seenAt); db.seen(seenAt);
}
function sendNote() {
  const i = $('nt'), text = i.value.trim().slice(0, 500); if (!text) return toast('Écris ton mot d’abord.');
  const id = today() + '-' + Math.random().toString(36).slice(2, 8), n = { text, uid: db.uid(), ...stamp() };
  N.push({ ...n, id }); db.addNote(id, n); i.value = ''; rNote(); toast(navigator.onLine === false ? 'Ton mot partira au retour du réseau.' : 'Mot envoyé');
}

let shown = '';
function render() {
  const top = shown === ui.v && ui.v === 'vInv' ? $('list').getBoundingClientRect().top : null; shown = ui.v;
  $('today').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  for (const v of ['vInv', 'vOrd', 'vNote', 'vHist']) $(v).hidden = v !== ui.v;
  document.querySelectorAll('.tabs button').forEach(b => (b.dataset.v === ui.v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const off = net.cached || navigator.onLine === false;
  $('net').hidden = !off && !net.slow;
  $('net').textContent = !off ? pl(net.pending, 'changement pas encore envoyé', 'changements pas encore envoyés') + '. Garde l’appli ouverte.' : 'Hors ligne. ' + (net.pending ? pl(net.pending, 'changement en attente', 'changements en attente') + '.' : 'Tu peux continuer à compter.');
  $('meAv').innerHTML = av(me); if (!ui.sort) rInv(); rOrd(); readNotes(); rNote(); if (ui.v === 'vHist') rHist(); padLive();
  if (top != null) { const d = $('list').getBoundingClientRect().top - top; if (d) scrollBy(0, d); } // un bandeau qui arrive ne décale pas la liste sous le doigt
}

/* ---------- Fiches ---------- */
function openSheet(s, html) { sheet = s; $('sheet').innerHTML = html; $('sheet').hidden = $('veil').hidden = false; $('sheet').scrollTop = 0; $('toast').hidden = true; }
const stepper = (id, v) => `<div class="step"><button type="button" data-a="st" data-v="-1" data-for="${id}" aria-label="Moins">−</button><input id="${id}" inputmode="decimal" autocomplete="off" value="${v == null || v === '' ? '' : String(v).replace('.', ',')}"><button type="button" data-a="st" data-v="1" data-for="${id}" aria-label="Plus">+</button></div>`;
function closeSheet() { sheet = null; $('sheet').hidden = $('veil').hidden = true; $('sheet').innerHTML = ''; if (mem.get('who')) setTimeout(sameName); }
const opts = (a, v) => a.map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
function openProduct(id) {
  const p = id ? P.get(id) : { name: '', cat: ui.cat, sub: ui.sub || SUBS[ui.cat][0], full: 0, open: 0, min: 2, par: 4 };
  openSheet({ t: 'product', id, open: +p.open || 0, base: total(p), was: { ...p } }, `<h2>${id ? esc(p.name) : 'Nouveau produit'}</h2><form id="pf">
  <div class="f"><label for="pq">Bouteilles pleines</label>${stepper('pq', Math.floor(total(p)))}</div>
  <div class="f"><p class="lab">Et une entamée ? Il lui reste environ</p>${levels('po', +p.open || 0)}</div>
  <div class="two"><div class="f"><label for="pmin">Commander sous</label>${stepper('pmin', p.min)}</div><div class="f"><label for="ppar">Remonter à</label>${stepper('ppar', p.par)}</div></div>
  <div class="f"><label for="pn">Nom</label><input id="pn" value="${esc(p.name)}" maxlength="80" autocomplete="off"></div>
  <div class="two"><div class="f"><label for="pc">Catégorie</label><select id="pc">${Object.keys(CAT).map(k => `<option value="${k}"${p.cat === k ? ' selected' : ''}>${CAT[k]}</option>`).join('')}</select></div><div class="f"><label for="ps">Famille</label><select id="ps">${opts(SUBS[p.cat], p.sub)}</select></div></div>
  <div class="two"><div class="f"><label for="pfo">Format</label><input id="pfo" value="${esc(p.format)}" placeholder="70 cl, 1 L" autocomplete="off"></div><div class="f"><label for="ppl">Emplacement</label><input id="ppl" value="${esc(p.place)}" placeholder="Frigo, réserve" autocomplete="off"></div></div>
  <button class="btn big full" type="submit">Enregistrer</button></form>${id ? '<p class="c"><button type="button" class="link" data-a="del">Supprimer ce produit</button></p>' : '<p class="c"><button type="button" class="link" data-a="list">Coller une liste de produits</button></p>'}`);
}
function saveProduct() {
  const name = $('pn').value.trim(), v = L.parseQ($('pq').value) ?? 0, q = v % 1 ? v : v + sheet.open, min = L.parseQ($('pmin').value), par = L.parseQ($('ppar').value);
  if (!name) return toast('Il manque le nom.');
  if (min != null && par != null && par < min) return toast('« Remonter à » doit être plus haut que « Commander sous ».');
  const old = sheet.id && P.get(sheet.id); if (sheet.id && !old) { closeSheet(); return toast('Ce produit vient d’être supprimé.'); }
  if (all().some(p => p.id !== sheet.id && L.flat(p.name) === L.flat(name))) return toast(name + ' existe déjà.');
  if (old && total(old) !== sheet.base && q !== sheet.base) {
    sheet.base = total(old); return toast(`${old.by || 'Quelqu’un'} vient de changer ce produit : ${fq(sheet.base)} dans le stock. Vérifie ton chiffre et enregistre.`);
  }
  const f = { name, cat: $('pc').value, sub: $('ps').value, format: $('pfo').value.trim(), place: $('ppl').value.trim(), min, par };
  if (!old || min !== sheet.was.min || par !== sheet.was.par) f.set = true;
  if (old) {
    // On n'envoie que ce qui a été changé ici, pour ne pas défaire ce que les autres ont fait pendant ce temps.
    const id = sheet.id, v = Object.fromEntries(Object.entries(f).filter(([k, x]) => (x ?? '') !== (sheet.was[k] ?? ''))); if (v.sub) v.cat = f.cat;
    if (Object.keys(v).length) { Object.assign(old, v); db.setProduct(id, L.toDb(v)); }
    if (q !== sheet.base || L.raw(old) < 0) setTo(id, q);
  } else { const id = newId(name), p = { ...f, ...L.split(q), ...stamp(), updatedAt: Date.now(), rank: 999 }; P.set(id, { ...p, id }); db.addProduct(id, L.toDb(p)); }
  closeSheet(); render(); toast(name + ' enregistré');
}
/* Ajouter plusieurs produits d'un coup : on colle une liste, rien n'est écrit avant d'avoir vu le résultat */
function openList() {
  openSheet({ t: 'list', items: [] }, `<h2>Coller une liste</h2><button type="button" class="btn big full" data-a="lpaste">Coller ce que j’ai copié</button>
  <textarea id="lt" rows="4" aria-label="Liste à ajouter" placeholder="# Rosé&#10;Nom du vin | 75 cl" style="margin-top:12px"></textarea><div id="lp"></div><p class="c"><button type="button" class="link" data-a="close">Fermer</button></p>`);
}
function listSync() {
  const a = sheet.items = L.parseList($('lt').value, all()), n = a.filter(x => x.ok), dup = a.filter(x => x.dup), lost = a.filter(x => !x.sub && !x.dup);
  $('lp').innerHTML = !a.length ? '' : `${n.length ? `<button type="button" class="btn full big" data-a="ladd">Ajouter ${n.length} produit${n.length > 1 ? 's' : ''}</button>` : ''}${group(n, x => x.sub, x => `<div class="li">${esc(x.name)}<span>${esc(x.format)}</span></div>`)}
  ${dup.length ? `<p class="mut sm">Déjà dans le stock, je n’y touche pas : ${esc(dup.map(x => x.name).join(', '))}.</p>` : ''}${lost.length ? `<p class="mut sm">Famille inconnue, laissés de côté : ${esc(lost.map(x => x.name).join(', '))}.</p>` : ''}`;
}
function listAdd() {
  const n = sheet.items.filter(x => x.ok), made = {}; let rank = 100;
  for (const { name, format, cat, sub, min, par } of n) { const id = newId(name), p = { name, format, cat, sub, min, par, place: '', full: 0, open: 0, rank: rank++, set: false, updatedAt: Date.now() }; P.set(id, { ...p, id }); made[id] = L.toDb(p); }
  db.addMany(made); closeSheet(); ui.cat = n[0].cat; ui.sub = ui.q = $('q').value = ''; ui.v = 'vInv'; render(); scrollTo(0, 0);
  toast(`${n.length} produits ajoutés à 0`, 'Annuler', () => { for (const id in made) { P.delete(id); db.delProduct(id); } render(); });
}

/* Bouteille entamée : on touche le niveau qui ressemble le plus */
const SHAPE = 'M9.5 2h5v8.5c0 2.6 4 4.2 4 8.5V35a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3V19c0-4.3 4-5.9 4-8.5z';
const LEVEL = { 0: 'Aucune', 0.25: 'Un quart', 0.5: 'La moitié', 0.75: 'Presque pleine' };
const bottle = f => `<svg viewBox="0 0 24 40" width="27" height="45" aria-hidden="true"><clipPath id="b${f * 4}"><path d="${SHAPE}"/></clipPath>${f ? `<rect x="0" y="${38 - 27 * f}" width="24" height="40" fill="currentColor" opacity=".55" clip-path="url(#b${f * 4})"/>` : ''}<path d="${SHAPE}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"${f ? '' : ' stroke-dasharray="2.5 2.5" opacity=".6"'}/></svg>`;
const levels = (act, v) => `<div class="fracs" role="group" aria-label="Bouteille entamée">${[0, .25, .5, .75].map(f => `<button type="button" data-a="${act}" data-v="${f}" aria-pressed="${f === v}">${bottle(f)}<span>${LEVEL[f]}</span></button>`).join('')}</div>`;

/* Corriger un chiffre, dans l'ordre qu'on veut */
function openPad(id) {
  const p = P.get(id); if (!p) return; const v = total(p); openSheet({ t: 'pad', id, val: v, base: v, touched: false }, `<h2>${esc(p.name)}</h2><p class="c mut sm">Combien de bouteilles pleines ?</p>
  <div class="bigstep"><button type="button" data-a="pq" data-v="-1" aria-label="Une de moins">−</button><input id="cv" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label="Bouteilles pleines" value="${Math.floor(v)}"><button type="button" data-a="pq" data-v="1" aria-label="Une de plus">+</button></div>
  <p class="lab c" style="margin-bottom:8px">Et une entamée ? Il lui reste environ</p>${levels('pf', v - Math.floor(v))}
  <p class="c sm red" id="pw" role="status"></p><button type="button" class="btn big full" data-a="pok" id="pok" style="margin-top:18px"></button><p class="c"><button type="button" class="link" data-a="edit">Modifier la fiche</button></p>`); padSync();
}
function readCv() { const v = L.parseQ($('cv')?.value); if (v == null) return; const i = Math.floor(v), o = v - i; sheet.val = i + (o || sheet.val - Math.floor(sheet.val)); }
function padSync() { document.querySelectorAll('.fracs button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === sheet.val - Math.floor(sheet.val))); $('pok').textContent = 'C’est bon, ' + fq(sheet.val); }
// Pavé ouvert pendant qu'un collègue bouge le stock : il suit si on n'a rien touché, sinon il prévient.
function padLive() {
  if (sheet?.t !== 'pad') return; const p = P.get(sheet.id); if (!p) return closeSheet();
  const v = total(p); if (v === sheet.base) return; sheet.base = v;
  if (!sheet.touched) { sheet.val = v; $('cv').value = Math.floor(v); padSync(); } else $('pw').textContent = `${p.by || 'Quelqu’un'} vient de changer ce produit : ${fq(v)} dans le stock.`;
}
function padOk() {
  readCv(); const { id, val, touched } = sheet, p = P.get(id); closeSheet(); if (!p) return;
  const m = touched || L.raw(p) < 0 ? setTo(id, val) : null;
  if (m) { render(); return toast(`${p.name} : ${fq(val)}`, 'Annuler', () => undo([m])); }
  const s = stamp(); Object.assign(p, s); db.setProduct(id, s); render(); toast(`${p.name} : ${fq(total(p))}, vérifié`);
}

/* Livraison : pré-remplie avec la commande en cours, ou collée depuis le bon */
function openDeliver() {
  const items = new Map(all().filter(isLow).map(p => [p.id, toOrder(p)]));
  openSheet({ t: 'deliver', items, bad: [], skipped: [] }, ''); rDeliver();
}
function rDeliver() {
  const s = sheet, already = L.feed(D, who).filter(g => g.k === 'l' && g.day === today()), ids = L.sorted([...s.items.keys()].map(i => P.get(i)).filter(Boolean));
  $('sheet').innerHTML = `<h2>Livraison reçue</h2><p class="c mut sm">${ids.length ? 'Corrige ce qui n’est pas arrivé, puis valide.' : 'Colle le bon ou ajoute les produits arrivés.'}</p>
  ${already.length ? `<p class="warn">Déjà noté aujourd’hui : ${esc(already.map(g => `${hour(g.at)} par ${g.by}, ${pl(Object.keys(g.items).length, 'produit')}`).join(' ; '))}. Ne note pas deux fois le même bon.</p>` : ''}
  ${s.skipped.length ? `<p class="warn">Lignes pas comprises, à ajouter à la main : ${esc(s.skipped.join(' ; '))}</p>` : ''}
  ${ids.map(p => `<div class="row" data-id="${esc(p.id)}"><div class="nm">${esc(p.name)}${s.from?.[p.id] ? `<em>Écrit « ${esc(s.from[p.id])} » sur le bon</em>` : ''}</div><div class="step" style="width:172px">${stepper('dl-' + p.id, s.items.get(p.id)).slice(18, -6)}</div></div>`).join('')}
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
  const base = freshId(''), made = Object.entries(items).map(([pid, q]) => move(pid, q, 'l', base + '~' + pid));
  closeSheet(); render(); toast(pl(n, 'produit ajouté', 'produits ajoutés') + ' au stock', 'Annuler', () => undo(made));
}

/* Profil : le sien, puis celui des autres */
const mineToday = n => L.feed(D.filter(l => l.day === today() && who(l) === n), who);
const doneHtml = (n, none) => { const f = mineToday(n); return f.length ? f.map(g => evHtml(g, false)).join('') : `<p class="mut sm c">${none}</p>`; };
const headHtml = n => `<div class="who">${av(n)}<h2>${esc(n)}</h2><p class="mut">${btl((L.outBy(D, today(), who).get(n)) || 0)} enlevée${((L.outBy(D, today(), who).get(n)) || 0) >= 2 ? 's' : ''} aujourd’hui</p></div>`;
function openPerson(id) { const m = M.find(x => x.id === id); if (m) openSheet({ t: 'person', id }, headHtml(m.name) + doneHtml(m.name, 'Rien pour l’instant.') + '<p class="c"><button type="button" class="link" data-a="settings">Retour</button></p>'); }
async function openSettings() {
  const owner = !!mineM()?.owner, outs = L.outBy(D, today(), who);
  openSheet({ t: 'settings' }, `${headHtml(me)}<div id="mine">${doneHtml(me, 'Touche « − » dans Stock quand tu prends une bouteille : elle s’affiche ici et chez les autres.')}</div>
  <h3>L’équipe</h3>${[...new Map(M.filter(m => m.id !== db.uid() && key(m.name) !== key(me)).map(m => [key(m.name), m])).values()].map(m => `<div class="row" data-id="${esc(m.id)}"><button type="button" class="nm mate" data-a="person">${av(m.name)}<div>${esc(m.name)}<span>${outs.get(m.name) ? fq(outs.get(m.name)) + ' enlevée' + (outs.get(m.name) >= 2 ? 's' : '') + ' aujourd’hui' : 'Rien enlevé aujourd’hui'}</span></div></button>${owner ? '<button type="button" class="link" data-a="kick">Retirer</button>' : ''}</div>`).join('') || '<p class="mut sm">Personne d’autre pour l’instant.</p>'}
  ${owner ? `<h3>Mot de passe de l’équipe</h3><form id="cf"><div class="tools" style="margin:6px 0 8px"><input id="code" aria-label="Mot de passe de l’équipe" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="…"><button class="btn" type="submit">Changer</button></div></form><button type="button" class="btn full big" data-a="invite">Copier le message à épingler</button><p class="mut sm" style="margin-top:8px">Le lien fait entrer sans mot de passe : garde-le dans le groupe. Pour quelqu’un qui part : retire-le, change le mot de passe, puis épingle le nouveau message.</p><h3>Ton code de responsable</h3><p class="code" id="acode">…</p><p class="mut sm"><b>Note-le maintenant ailleurs que dans cette appli.</b> Si ce téléphone t’oublie, ton lien te fera entrer comme simple membre : c’est ce code qui te rend tes droits, ici même.</p>` : `<details class="own"><summary>Tu es responsable ? Taper ton code</summary>${ownerForm}</details>`}
  <form id="nf" style="margin-top:18px"><div class="f"><label for="sn">Ton prénom</label><div class="tools" style="margin:0"><input id="sn" value="${esc(me)}" autocomplete="given-name" maxlength="20"><button class="btn" type="submit">Changer</button></div></div></form><p class="c" id="fk" hidden><button type="button" class="link" data-a="face">Me retenir avec Face ID</button></p>
  <button type="button" class="btn big" data-a="xls">Exporter en Excel</button><p class="c"><button type="button" class="link" data-a="close">Fermer</button></p>`);
  F.can().then(y => { if (y && $('fk')) $('fk').hidden = false; });
  if (owner) { try { const c = await db.codes(); const w = mem.get('word'), known = w && await L.phraseCode(w) === c.team ? w : c.team; if ($('code')) { $('code').value = sheet.code = known; sheet.team = c.team; $('acode').textContent = c.admin; } } catch { if ($('code')) { $('code').placeholder = $('acode').textContent = 'Il faut du réseau'; } } }
}
async function setWord() {
  const w = $('code').value.trim(), b = $('cf').querySelector('button'); if (L.flat(w).length < 8) return toast('Mets au moins 8 lettres ou chiffres.');
  if (w === sheet.code) return toast('C’est déjà celui-là.');
  b.disabled = true;
  try { const t = await L.phraseCode(w); await db.setCode(t); mem.set('word', w); if (sheet) { sheet.code = w; sheet.team = t; } toast('Mot de passe changé. Épingle le nouveau lien.'); } catch { toast('Il faut du réseau pour le changer.'); }
  b.disabled = false;
}
const invite = team => `Inventaire Beach Bar\nLe stock en direct est ici\n${location.origin + location.pathname}#e=${team}\nLa première fois tu mets ton prénom\nEnsuite tu appuies sur − quand tu sors une bouteille`;

async function exportXls() {
  toast('Préparation du fichier…');
  try {
    const X = await import('./vendor/xlsx.js'), wb = X.utils.book_new(), n = v => (v == null || v === '' ? '' : +v), done = C.slice(-60);
    const a = X.utils.aoa_to_sheet([['Catégorie', 'Famille', 'Produit', 'Format', 'Emplacement', 'Stock', 'Commander sous', 'Remonter à', 'À commander', 'Conso par jour'], ...all().map(p => [CAT[p.cat], p.sub, p.name, p.format || '', p.place || '', total(p), n(p.min), n(p.par), toOrder(p) || '', L.usage(p, C).perDay ?? ''])]);
    a['!cols'] = [9, 11, 27, 13, 16, 8, 15, 12, 13, 14].map(wch => ({ wch })); X.utils.book_append_sheet(wb, a, 'Inventaire');
    const b = X.utils.aoa_to_sheet([['Produit', ...done.map(c => c.id)], ...all().map(p => { const v = L.byDay(p, C); return [p.name, ...done.map(c => v.get(c.id) ?? '')]; })]);
    b['!cols'] = [{ wch: 27 }, ...done.map(() => ({ wch: 11 }))]; X.utils.book_append_sheet(wb, b, 'Stock par jour');
    const o = X.utils.aoa_to_sheet([['Produit', ...done.map(c => c.id)], ...all().map(p => [p.name, ...done.map(c => c.entries?.[p.id]?.out || '')])]);
    o['!cols'] = b['!cols']; X.utils.book_append_sheet(wb, o, 'Enlevé par jour');
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name = 'Inventaire Beach Bar ' + today() + '.xlsx';
    const file = new File([X.write(wb, { bookType: 'xlsx', type: 'array' })], name, { type });
    if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const l = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name }); l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 5e3); toast('Fichier Excel prêt'); }
  } catch (e) { if (e?.name !== 'AbortError') toast('Export impossible ici.'); }
}

/* ---------- Événements ---------- */
// Geste qui efface : il faut toucher deux fois, et le bouton se désarme tout seul.
function sure(b, text = 'Toucher encore') {
  if (b.dataset.sure) return true;
  const was = b.textContent; b.dataset.sure = 1; b.textContent = text; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = was; } }, 4000); return false;
}
const A = {
  tab: (b, v) => { ui.v = v; ui.sort = false; document.body.classList.remove('sorting'); render(); scrollTo(0, 0); }, cat: (b, v) => { ui.cat = v; ui.sub = ''; rInv(); }, sub: (b, v) => { ui.sub = v; rInv(); },
  new: () => openProduct(null), edit: (b, v, id) => openProduct(id || sheet?.id), bump: (b, v, id) => bump(id, +v),
  pad: (b, v, id) => openPad(id), pok: padOk, person: (b, v, id) => openPerson(id),
  pq: (b, v) => { sheet.touched = true; readCv(); sheet.val = Math.max(0, sheet.val + +v); $('cv').value = Math.floor(sheet.val); padSync(); },
  pf: (b, v) => { sheet.touched = true; readCv(); sheet.val = Math.floor(sheet.val) + +v; $('cv').value = Math.floor(sheet.val); padSync(); },
  po: (b, v) => { sheet.open = +v; sheet.dirty = true; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); },
  list: openList, ladd: listAdd, lpaste: async () => { try { $('lt').value = await navigator.clipboard.readText(); listSync(); } catch { $('lt').focus(); toast('Appuie longtemps dans la case, puis « Coller ».'); } },
  sort: () => { ui.sort = !ui.sort; ui.q = $('q').value = ''; document.body.classList.toggle('sorting', ui.sort); rInv(); if (!ui.sort) toast('Ordre enregistré pour toute l’équipe'); },
  back: b => { if (b.dataset.ask && !sure(b)) return; const p = undo(b.closest('.ev').dataset.ids.split(' ')); if (sheet?.t === 'settings') $('mine').innerHTML = doneHtml(me, 'Rien pour l’instant.'); else if (sheet?.t === 'person') openPerson(sheet.id); if (p) toast(`Annulé. ${p.name} : ${fq(total(p))}`); },
  st: (b, v) => { sheet.dirty = true; const i = $(b.dataset.for); i.value = String(Math.max(0, (L.parseQ(i.value) ?? 0) + +v)).replace('.', ','); },
  copyOrd: () => copy(L.orderText(P.values()), 'Commande copiée'), deliver: openDeliver, dok: deliverOk,
  adopt: (b, v, id) => { const x = proposals().find(y => y.p.id === id); if (x) { db.setProduct(id, { ...x.s, set: true }); Object.assign(P.get(id), x.s, { set: true }); render(); } },
  adoptAll: () => { for (const { p, s } of proposals()) { db.setProduct(p.id, { ...s, set: true }); Object.assign(P.get(p.id), s, { set: true }); } render(); toast('Seuils ajustés'); },
  del: b => { if (!sure(b, 'Toucher encore pour supprimer')) return; const p = P.get(sheet.id); db.delProduct(sheet.id); P.delete(sheet.id); closeSheet(); render(); toast((p?.name || 'Produit') + ' supprimé', 'Annuler', () => { const { id, ...r } = p; db.addProduct(id, L.toDb(r)); render(); }); },
  twinYes: () => { const n = sheet.name; mem.set('who', ''); closeSheet(); toast('Salut ' + n); if (n !== me) rename(n); render(); }, face: () => { closeSheet(); face(me); },
  settings: openSettings, close: b => { if (sheet?.t === 'twin') return; if (b?.id === 'veil' && sheet?.dirty) { sheet.dirty = false; return toast('Touche encore à côté pour abandonner ta saisie.'); } closeSheet(); }, xls: exportXls,
  delNote: (b, v, id) => { if (!sure(b)) return; N = N.filter(n => n.id !== id); db.delNote(id); rNote(); },
  invite: async () => { if (!sheet.team) return toast('Il faut du réseau pour préparer le message.'); copy(invite(sheet.team), 'Message copié, colle-le dans le groupe'); },
  kick: (b, v, id) => { if (!sure(b)) return; const n = M.find(m => m.id === id)?.name; for (const m of M) if (m.id === id || (key(m.name) === key(n) && m.id !== db.uid())) db.kick(m.id); b.closest('.row').remove(); },
  toast: () => { const f = toastAct; $('toast').hidden = true; toastAct = null; f?.(); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a]?.(b, b.dataset.v, b.closest('[data-id]')?.dataset.id); });
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'pf') saveProduct(); if (e.target.id === 'ntf') sendNote(); if (e.target.id === 'cf') setWord(); if (e.target.id === 'of') beOwner();
  if (e.target.id === 'tf') { const n = $('tn').value.trim(); if (!n || twin(n)) return toast('Ce prénom est déjà pris, ajoute une initiale.'); mem.set('who', ''); closeSheet(); render(); toast('Salut ' + n); rename(n); }
  if (e.target.id === 'nf') { const n = $('sn').value.trim(); if (!n || n === me) return; if (key(n) !== key(me) && twin(n)) return toast('Ce prénom est déjà pris, ajoute une initiale.'); closeSheet(); toast('Salut ' + n); rename(n); render(); } });
document.addEventListener('input', e => { if (e.target.id === 'q') { ui.q = e.target.value; rInv(); } if (e.target.id === 'lt') listSync(); if (e.target.id === 'cv') { sheet.touched = true; readCv(); padSync(); } if (sheet && e.target.closest('#sheet')) sheet.dirty = true; });
document.addEventListener('focusin', e => { if (e.target.id === 'cv' || e.target.closest('.step')) e.target.select?.(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet && sheet.t !== 'twin') closeSheet(); if (e.key === 'Enter' && e.target.id === 'cv') { e.preventDefault(); padOk(); } });
document.addEventListener('change', e => {
  if (e.target.id === 'pc') $('ps').innerHTML = opts(SUBS[e.target.value]);
  if (e.target.id === 'dadd' && e.target.value) { readDeliver(); sheet.items.set(e.target.value, 1); rDeliver(); }
  if (e.target.dataset.bad && e.target.value) { readDeliver(); const [b] = sheet.bad.splice(+e.target.dataset.bad, 1); sheet.items.set(e.target.value, (sheet.items.get(e.target.value) || 0) + b.q); rDeliver(); }
  if (e.target.id === 'dpaste') { const r = L.parseDelivery(e.target.value, P.values()); if (!r.length && !r.skipped.length) return toast('Je n’ai pas trouvé de quantité dans ce texte.'); sheet.dirty = true; sheet.skipped = r.skipped; if (r.length) sheet.items = new Map(); sheet.from = {}; for (const x of r) if (x.id) { sheet.items.set(x.id, (sheet.items.get(x.id) || 0) + x.q); if (L.norm(x.raw) !== L.norm(P.get(x.id).name)) sheet.from[x.id] = x.raw; } sheet.bad = r.filter(x => !x.id); rDeliver(); }
});
document.addEventListener('paste', e => { if (e.target.id === 'dpaste') setTimeout(() => e.target.dispatchEvent(new Event('change', { bubbles: true }))); });
addEventListener('online', () => ready && render()); addEventListener('offline', () => ready && render());
document.addEventListener('visibilitychange', () => { if (!document.hidden && ready) render(); });

/* ---------- Ouverture ---------- */
const gate = html => { $('gate').innerHTML = `<div class="gate"><img src="icons/logo.svg" alt="" width="88" height="88"><h1>Beach Bar</h1>${html}</div>`; $('gate').hidden = false; $('app').hidden = true; };

let gone = false;
// Deux « Julie » mélangeraient leurs bouteilles ; « julie » et « Julié » compteraient pour trois personnes.
const key = n => L.flat(n) || String(n).trim().toLowerCase();
const twin = n => M.find(m => m.id !== db.uid() && key(m.name) === key(n));
async function face(n) {
  const old = mem.get('key'); if (!await F.can()) return;
  toast('Regarde ton iPhone : Face ID retient « ' + n + ' »'); const id = await F.keep(n);
  if (id) { mem.set('key', id); if (old && old !== id) F.forget(old); toast('Face ID retient « ' + n + ' »'); } else toast('Face ID n’a pas retenu « ' + n + ' ». Réessaie dans ton profil.');
}
function rename(n) {
  const was = me; me = n; mem.set('name', n); db.rename(n); const m = mineM(); if (m) m.name = n;
  // L'ancienne clé part d'abord : elle pourrait être le prénom de quelqu'un d'autre.
  if (key(n) !== key(was) && mem.get('key')) { F.forget(mem.get('key')); face(n); }
}
// La question reste due tant qu'elle n'a pas de réponse, même si la page est fermée : 'typed' prénom tapé, 'face' retrouvé par Face ID.
let listed = false;
function sameName() {
  const how = mem.get('who'); if (!how || !listed || sheet) return; const t = twin(me); if (!t) return mem.set('who', '');
  if (how === 'face') { mem.set('who', ''); if (t.name !== me) { me = t.name; mem.set('name', me); db.rename(me); } return; }
  openSheet({ t: 'twin', name: t.name }, `<h2>Il y a déjà ${esc(t.name)} dans l’équipe</h2><p class="c">Tu as déjà utilisé cette appli sous ce prénom ?</p><div class="acts"><button type="button" class="btn full big" data-a="twinYes">Oui, c’était moi</button></div><form id="tf" style="margin-top:18px"><div class="f"><label for="tn">Non ? Ajoute l’initiale de ton nom</label><input id="tn" value="${esc(me)} " maxlength="20" autocomplete="off"></div><button type="submit" class="btn big">Je suis quelqu’un d’autre</button></form>`);
}
const ownerForm = '<form id="of"><div class="f"><label for="oc">Code de responsable, 12 caractères</label><div class="tools" style="margin:0"><input id="oc" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false"><button class="btn" type="submit">Valider</button></div></div></form>';
async function beOwner() {
  const c = L.cleanCode($('oc').value), b = $('of').querySelector('button'); if (c.length !== 12) return toast('Ce code a 12 caractères.'); b.disabled = true;
  try { await db.join(me, c); closeSheet(); toast('Tu es de nouveau responsable'); } catch (x) { b.disabled = false; toast(x?.code === 'permission-denied' ? 'Ce code n’est pas le bon.' : 'Il faut du réseau.'); }
}
function enter() {
  $('gate').hidden = true; $('gate').innerHTML = ''; $('app').hidden = false; render();
  // Rien n'est redessiné tant qu'un doigt est posé : l'appui irait sur la mauvaise ligne ou se perdrait.
  let t = 0, held = 0, wait = false; const soon = () => { clearTimeout(t); t = setTimeout(() => { if (held) wait = true; else render(); }, 30); };
  const free = () => { clearTimeout(held); held = 0; if (wait) { wait = false; soon(); } };
  addEventListener('pointerdown', () => { clearTimeout(held); held = setTimeout(free, 4000); }, true);
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { if (held) { clearTimeout(held); held = setTimeout(free, 60); } }, true);
  let lag = 0;
  db.onError(e => toast(e?.code === 'permission-denied' ? 'Une modification a été refusée. Vérifie le chiffre.' : 'Une modification n’a pas pu être enregistrée. Vérifie le chiffre.'));
  db.listen({
    products: (a, cached) => { if (cached && !a.length && !ready) return; P = new Map(a.map(p => [p.id, L.fromDb(p)])); ready = true; soon(); },
    counts: a => { C = a.sort((x, y) => (x.id < y.id ? -1 : 1)); soon(); },
    deliveries: a => { const g = news(a); D = a; soon(); if (g) setTimeout(() => { const p = P.get(g.pid); if (toastAct && !$('toast').hidden) return; toast(`${g.by} ${saying(g)}${p && g.k !== 'c' ? '. Reste ' + fq(total(p)) : ''}`); }, 150); }, notes: a => { N = a; soon(); }, members: (a, cached) => { M = a; if (!cached) { listed = true; sameName(); } soon(); },
    status: s => { // sur un wifi lent, rien ne dit que ça n'est pas parti : au bout de 5 secondes on prévient
      const slow = net.slow && s.pending > 0; net = { ...s, slow }; clearTimeout(lag);
      if (s.pending && !slow) lag = setTimeout(() => { net.slow = true; soon(); }, 5000); soon();
    },
    lost: e => { if (e?.code === 'permission-denied' && !gone) { gone = true; mem.set('in', ''); mem.set('msg', 'Tu n’es plus dans l’équipe. Demande le nouveau lien.'); location.reload(); } },
  });
}
// Le lien de l'équipe porte le code après « # » : il n'est jamais envoyé au serveur qui héberge la page.
const linkCode = () => L.cleanCode(new URLSearchParams(location.hash.slice(1)).get('e') || '');
async function boot(msg) {
  msg ||= mem.get('msg'); mem.set('msg', '');
  const code = linkCode(), bare = () => code && history.replaceState(null, '', location.pathname);
  if (mem.get('in') && db.uid()) { bare(); return enter(); }
  gate('<p class="mut">Connexion…</p>');
  let exists; try { exists = await db.teamExists(); } catch { gate('<p>Il faut du réseau pour la première connexion.</p><button type="button" class="btn big full" id="again">Réessayer</button>'); $('again').onclick = () => boot(msg); return; }
  const link = exists && code.length === 8, face = link && await F.can();
  gate(`<p>${esc(msg || (link ? 'Première fois ? Mets ton prénom, c’est tout.' : exists ? 'Ouvre l’appli avec le lien épinglé dans le groupe WhatsApp, ou tape le mot de passe de l’équipe.' : 'Première ouverture : crée l’équipe.'))}</p><form id="gf"><div class="f"><label for="gn">Ton prénom</label><input id="gn" value="${esc(me)}" autocomplete="given-name" maxlength="20" required></div>
  ${link ? '' : exists ? '<div class="f"><label for="gc">Mot de passe de l’équipe</label><input id="gc" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required></div>' : '<div class="f"><label for="gs">Stock à reprendre (fichier)</label><input id="gs" type="file" accept=".json,application/json"></div>'}
  ${face ? '<label class="chk"><input type="checkbox" id="gk" checked> Me retenir avec Face ID</label>' : ''}<button class="btn big full" type="submit">${exists ? 'Entrer' : 'Créer l’équipe'}</button>${face ? '<button type="button" class="link" id="gr">Déjà venu ? Entrer avec Face ID</button>' : ''}<p class="err" id="ge" role="alert"></p></form>`);
  let kept = ''; const all = [...$('gf').querySelectorAll('button')], busy = v => all.forEach(b => { b.disabled = v; });
  const go = async f => {
    busy(true); $('ge').textContent = '';
    try { await f(); mem.set('name', me); mem.set('in', '1'); bare(); navigator.storage?.persist?.(); enter(); }
    catch (x) { busy(false); $('ge').textContent = x?.code === 'permission-denied' ? (link ? 'Ce lien n’est plus bon. Prends le nouveau dans le groupe WhatsApp.' : 'Ce mot de passe n’est pas le bon.') : x instanceof SyntaxError ? 'Ce fichier n’est pas un stock Beach Bar.' : x?.face || 'Pas de réseau, réessaie.'; }
  };
  $('gf').onsubmit = e => {
    e.preventDefault(); const n = $('gn').value.trim(); if (!n) return;
    go(async () => {
      me = n;
      // Face ID d'abord : l'iPhone ne l'accepte que juste après l'appui. Refusé ou absent, on entre quand même.
      if (face && $('gk').checked && kept !== me) { $('ge').textContent = 'Regarde ton iPhone…'; const id = await F.keep(me); kept = me; if (id) { mem.set('key', id); } $('ge').textContent = ''; }
      mem.set('who', 'typed');
      if (link) return db.join(me, code);
      if (exists) { const tries = await L.codeTries($('gc').value); for (const [i, c] of tries.entries()) { try { return await db.join(me, c); } catch (x) { if (x?.code !== 'permission-denied' || i === tries.length - 1) throw x; } } }
      const f = $('gs').files[0]; await db.create(me, { team: L.newCode(), admin: L.newCode(12) }, f ? JSON.parse(await f.text()) : null);
    });
  };
  if (face) $('gr').onclick = () => go(async () => { $('ge').textContent = 'Regarde ton iPhone…'; const f = await F.recall().catch(() => null); if (!f) throw { face: 'Face ID ne t’a pas reconnu. Mets juste ton prénom.' }; me = f.name; mem.set('key', f.id); mem.set('who', 'face'); await db.join(me, code); });
}

/* Mise à jour : l'appli se remplace toute seule quand on la quitte des yeux, jamais pendant une saisie. */
function updates() {
  if (!('serviceWorker' in navigator)) return;
  let fresh = null, going = false; const had = !!navigator.serviceWorker.controller;
  const apply = () => { if (fresh && document.hidden && !sheet && !$('nt')?.value) fresh.postMessage('go'); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || going) return; going = true; const go = () => (sheet || $('nt')?.value || $('gn')?.value || $('gf')?.querySelector(':disabled') ? setTimeout(go, 1000) : location.reload()); go(); });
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
