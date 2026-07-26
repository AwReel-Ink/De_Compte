// sw.js — Service Worker Dé_Compte
const CACHE_NAME = 'de-compte-v1';
// Fichiers mis en cache pour le fonctionnement hors-ligne
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// Installation : on précharge tous les assets
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
  self.skipWaiting(); // active le nouveau SW immédiatement
});

// Activation : on nettoie les anciens caches
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch : stratégie "Cache first, puis réseau"
self.addEventListener('fetch', e => {
  // On ignore les requêtes non-GET (ex: IndexedDB n'est pas concerné ici)
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(cached =>
      cached || fetch(e.request).then(res => {
        // On met en cache les nouvelles ressources à la volée
        return caches.open(CACHE_NAME).then(cache => {
          cache.put(e.request, res.clone());
          return res;
        });
      }).catch(() => cached) // fallback hors-ligne
    )
  );
});