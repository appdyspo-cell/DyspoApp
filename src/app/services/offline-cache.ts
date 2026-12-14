import { Auth } from '@angular/fire/auth';
import { Firestore, clearIndexedDbPersistence } from '@angular/fire/firestore';

/**
 * Données gardées sur le téléphone : au lancement, l'app affiche tout de suite
 * ce qu'elle connaît déjà, puis Firestore envoie seulement ce qui a changé.
 */
const CACHE_UID = 'dyspo_cache_uid';
const CACHE_CLEAR = 'dyspo_cache_clear';

/** À la connexion : on garde la copie locale si c'est le même compte, sinon elle sera vidée au prochain lancement */
export function rememberCacheOwner(uid: string) {
  if (localStorage.getItem(CACHE_UID) === uid) localStorage.removeItem(CACHE_CLEAR);
  localStorage.setItem(CACHE_UID, uid);
}

/** À la déconnexion : la copie locale sera vidée au prochain lancement (Firestore ne le permet pas en cours de route) */
export function clearCacheOnNextLaunch() {
  if (localStorage.getItem(CACHE_UID)) localStorage.setItem(CACHE_CLEAR, '1');
}

/** Au démarrage, avant toute lecture : vide la copie locale laissée par un compte déconnecté */
export function clearCacheIfNeeded(firestore: Firestore) {
  if (!localStorage.getItem(CACHE_CLEAR)) return;
  clearIndexedDbPersistence(firestore)
    .then(() => localStorage.removeItem(CACHE_CLEAR))
    .catch((err) => console.log('ERR clearCacheIfNeeded:', err));
}

/**
 * Au démarrage, Firebase Auth revérifie le compte auprès de Google et peut bloquer
 * toute l'app jusqu'à 60 s sur un réseau lent. Au-delà de `maxMs`, on lui répond
 * « réseau indisponible » : il garde alors l'utilisateur déjà connecté et continue
 * (le compte est revérifié dès la première synchronisation). Retiré dès que l'état est connu.
 */
export function limitAuthStartupWait(auth: Auth, maxMs: number) {
  const originalFetch = window.fetch;
  const deadline = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new TypeError('Réseau trop lent')), maxMs)
  );
  deadline.catch(() => {});
  const limitedFetch: typeof window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const request = originalFetch.call(window, input, init);
    return /^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//.test(url)
      ? Promise.race([request, deadline])
      : request;
  };
  window.fetch = limitedFetch;
  auth.authStateReady().finally(() => {
    if (window.fetch === limitedFetch) window.fetch = originalFetch;
  });
}
