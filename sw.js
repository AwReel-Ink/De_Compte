// sw.js — Service Worker Dé_Compte
// À CHAQUE MISE EN LIGNE : augmenter VERSION pour que les joueurs reçoivent la nouvelle version.
const VERSION = '2.0.5';
const CACHE = 'de-compte-' + VERSION;
const FONTS = 'de-compte-fonts';

const ASSETS = [
  './', './index.html', './style.css', './manifest.json', './icon-192.png', './icon-512.png',
  './js/app.js', './js/store.js', './js/db.js', './js/ui.js', './js/icons.js',
  './js/game.js', './js/dice.js', './js/scores.js', './js/tools.js', './js/slot.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  // Pas de skipWaiting automatique : l'app propose « Mettre à jour » pour ne pas recharger en pleine partie.
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE && k !== FONTS).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Polices Google : cache permanent après le premier chargement (fonctionne hors ligne ensuite)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      try { const res = await fetch(req); if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }
      catch { return new Response('', { status: 504 }); }
    }));
    return;
  }

  if (url.origin !== location.origin) return;

  // Fichiers de l'app : cache d'abord (rapide, hors ligne), la nouvelle version arrive via le nouveau service worker
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()))));
});
