/* =========================================================
   IndexedDB — toutes les sauvegardes de Dé_Compte
   v1 : dice
   v2 : + parties, joueurs, profils, settings
   La montée de version garde les dés déjà sauvegardés.
   Si IndexedDB est indisponible (navigation privée stricte),
   on bascule sur une mémoire temporaire pour que l'app marche quand même.
   ========================================================= */

const DB_NAME = 'deCompteDB';
const DB_VERSION = 2;
const STORES = {
  dice: 'id',        // dés personnalisés sauvegardés
  parties: 'id',     // parties (en cours + précédentes), journal inclus
  joueurs: 'id',     // joueurs habituels (nom + couleur)
  profils: 'id',     // profils de jeu (réservé pour la suite)
  settings: 'key'    // préférences, plateau de dés, partie en cours…
};

let dbPromise = null;
let memory = null; // repli si IndexedDB est indisponible

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB absent'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('IndexedDB : mise à jour bloquée par un autre onglet');
  }).catch(err => {
    console.warn('IndexedDB indisponible, sauvegarde en mémoire uniquement', err);
    memory = Object.fromEntries(Object.keys(STORES).map(s => [s, new Map()]));
    return null;
  });
  return dbPromise;
}

const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const done = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export const db = {
  async get(store, key) {
    const d = await open();
    if (!d) return clone(memory[store].get(key));
    return wrap(d.transaction(store).objectStore(store).get(key));
  },
  async all(store) {
    const d = await open();
    if (!d) return [...memory[store].values()].map(clone);
    return wrap(d.transaction(store).objectStore(store).getAll());
  },
  async put(store, value) {
    const d = await open();
    if (!d) { memory[store].set(value[STORES[store]], clone(value)); return; }
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    return done(tx);
  },
  async del(store, key) {
    const d = await open();
    if (!d) { memory[store].delete(key); return; }
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    return done(tx);
  },
  // Lecture / écriture d'un réglage simple
  async getSetting(key, fallback) {
    const row = await this.get('settings', key);
    return row ? row.value : fallback;
  },
  setSetting(key, value) { return this.put('settings', { key, value }); }
};
