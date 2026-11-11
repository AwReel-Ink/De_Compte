/* =========================================================
   Dé_Compte v2 — démarrage, navigation, mises à jour
   ========================================================= */
import { S, load } from './store.js';
import { icon } from './icons.js';
import { $, $$, closeSheet, toast, keepAwake } from './ui.js';
import { renderGame } from './game.js';
import { renderDice } from './dice.js';
import { renderScores, resortScores } from './scores.js';
import { renderTools } from './tools.js';

const SCREENS = [
  { id: 'game', label: 'Partie', icon: 'users', render: renderGame },
  { id: 'dice', label: 'Dés', icon: 'dice', render: renderDice },
  { id: 'scores', label: 'Scores', icon: 'trophy', render: renderScores },
  { id: 'tools', label: 'Outils', icon: 'tools', render: renderTools }
];

function buildNav() {
  $('#bottomNav').innerHTML = SCREENS.map(s =>
    `<button class="nav-btn" data-go="${s.id}" ${s.id === S.screen ? 'aria-current="page"' : ''}>${icon(s.icon)}<span>${s.label}</span></button>`).join('');
  $('#bottomNav').onclick = e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); };
}

export function go(id) {
  if (id === S.screen) { SCREENS.find(s => s.id === id).render(); return; }
  closeSheet(true);
  const swap = () => {
    S.screen = id;
    $$('.screen').forEach(el => { el.hidden = el.dataset.screen !== id; });
    $$('.nav-btn').forEach(b => { if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (id === 'scores') resortScores();
    SCREENS.find(s => s.id === id).render();
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap);
  else swap();
  try { localStorage.setItem('dc-screen', id); } catch { /* stockage indisponible */ }
}

async function init() {
  try { await load(); } catch (e) { console.warn('Chargement impossible', e); }
  let start = 'game';
  try { start = localStorage.getItem('dc-screen') || 'game'; } catch { /* rien */ }
  S.screen = SCREENS.some(s => s.id === start) ? start : 'game';
  buildNav();
  $$('.screen').forEach(el => { el.hidden = el.dataset.screen !== S.screen; });
  SCREENS.find(s => s.id === S.screen).render();
  if (S.game && S.screen !== 'game') renderGame();
}

// L'écran se rallume après un passage en arrière-plan : on redemande le verrou
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.game && S.settings.keepAwake) keepAwake(true);
});

/* ---------- Service worker + annonce des mises à jour ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const offer = worker => toast('Nouvelle version disponible', {
        action: 'Mettre à jour', duration: 15000,
        onAction: () => worker.postMessage('skipWaiting')
      });
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
    } catch (e) { console.warn('Service worker non enregistré', e); }
  });
}

init();
