// Face ID retient le prénom dans le trousseau de l'iPhone, que Safari n'efface pas avec les données du site.
// Ce n'est pas un contrôle de sécurité : c'est le lien de l'équipe qui fait entrer.
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
export const can = async () => { try { return !!self.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
// Même prénom = même fiche : recommencer remplace l'ancienne au lieu d'en ajouter une.
export async function keep(name) {
  const id = new TextEncoder().encode('bbessai:' + name).slice(0, 64);
  try {
    await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Beach Bar essai' }, user: { id, name, displayName: name + ' (essai)' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, timeout: 60000 } });
    return true;
  } catch { return false; }
}
export async function recall() {
  const c = await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [], userVerification: 'required', timeout: 60000 } });
  const s = new TextDecoder().decode(c?.response?.userHandle || new Uint8Array()); return s.startsWith('bbessai:') ? s.slice(8) : '';
}
