// Face ID retient le prénom dans le trousseau de l'iPhone, que Safari n'efface pas avec les données du site.
// Ce n'est pas un contrôle de sécurité : c'est le lien de l'équipe qui fait entrer.
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
export const can = async () => { try { return !!self.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
// L'iPhone peut ne jamais répondre : au bout de 30 secondes on continue sans.
const ask = (f, ms = 30000) => { const a = new AbortController(); let t; return Promise.race([f(a.signal), new Promise((_, no) => { t = setTimeout(() => { no(new Error('timeout')); a.abort(); }, ms); })]).finally(() => clearTimeout(t)); };
// Même prénom = même fiche : recommencer remplace l'ancienne. Rend l'identifiant de la clé, ou '' si refusé.
export async function keep(name) {
  const id = new TextEncoder().encode('bb:' + name).slice(0, 64);
  try {
    const c = await ask(signal => navigator.credentials.create({ signal, publicKey: { challenge: rnd(32), rp: { name: 'Beach Bar' }, user: { id, name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, timeout: 30000 } }));
    return c?.id || '';
  } catch { return ''; }
}
export async function recall() {
  const c = await ask(signal => navigator.credentials.get({ signal, publicKey: { challenge: rnd(32), allowCredentials: [], userVerification: 'required', timeout: 30000 } }));
  const s = new TextDecoder().decode(c?.response?.userHandle || new Uint8Array()); return s.startsWith('bb:') ? { name: s.slice(3), id: c.id } : null;
}
// Prénom changé : l'iPhone récent peut retirer l'ancienne clé. Les autres la gardent, sans danger.
export const forget = id => { try { if (id) PublicKeyCredential.signalUnknownCredential?.({ rpId: location.hostname, credentialId: id })?.catch?.(() => {}); } catch {} };
