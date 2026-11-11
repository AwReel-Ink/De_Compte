/* =========================================================
   État central + règles du jeu
   Toute modification passe par ces fonctions, puis commit() :
   les écrans se redessinent et la sauvegarde part en IndexedDB.
   ========================================================= */
import { db } from './db.js';

export const COLORS = ['#ff7a59', '#4fd6a8', '#5ab8ff', '#b18cff', '#ffc94a', '#ff6fa8', '#a8e063', '#ff9f43', '#4dd8e6', '#e8e1d0'];

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));

/** Entier aléatoire équitable dans [0, n[ (générateur sécurisé du navigateur). */
export function randInt(n) {
  const max = Math.floor(0x100000000 / n) * n;
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= max);
  return a[0] % n;
}

const DEFAULT_SETTINGS = {
  haptics: true,
  sound: true,
  keepAwake: true,
  tableMode: false,
  showScores: true,
  turnTimer: 0,          // secondes, 0 = pas de sablier par tour
};

export const S = {
  game: null,            // partie en cours
  settings: { ...DEFAULT_SETTINGS },
  tray: { dice: [], history: [] },
  savedDice: [],
  regulars: [],          // joueurs habituels
  undo: [],              // instantanés de partie pour « Annuler »
  screen: 'game'
};

/* ---------- Petit bus d'événements ---------- */
const listeners = new Set();
export const bus = {
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(type, payload) { listeners.forEach(fn => fn(type, payload)); }
};

/* ---------- Sauvegarde ---------- */
let saveTimer = null;
const dirty = new Set();
export function commit(reason = 'change', parts = ['game']) {
  parts.forEach(p => dirty.add(p));
  bus.emit('change', reason);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 200);
}
export async function persist() {
  const parts = [...dirty]; dirty.clear();
  try {
    if (parts.includes('game')) {
      if (S.game) { S.game.updatedAt = Date.now(); await db.put('parties', S.game); }
      await db.setSetting('currentGame', S.game ? S.game.id : null);
    }
    if (parts.includes('settings')) await db.setSetting('prefs', S.settings);
    if (parts.includes('tray')) await db.setSetting('tray', S.tray);
  } catch (e) { console.warn('Sauvegarde impossible', e); }
}
// Sauvegarde immédiate quand l'app passe en arrière-plan
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty.size) { clearTimeout(saveTimer); persist(); } });

export async function load() {
  const [prefs, tray, currentId, saved, regulars] = await Promise.all([
    db.getSetting('prefs', null), db.getSetting('tray', null), db.getSetting('currentGame', null),
    db.all('dice'), db.all('joueurs')
  ]);
  if (prefs) S.settings = { ...DEFAULT_SETTINGS, ...prefs };
  if (tray) S.tray = { dice: tray.dice || [], history: tray.history || [] };
  S.savedDice = saved.sort((a, b) => a.name.localeCompare(b.name));
  S.regulars = regulars.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0));
  if (currentId) S.game = (await db.get('parties', currentId)) || null;
}

export function setSetting(key, value) {
  S.settings[key] = value;
  commit('settings', ['settings']);
}

/* ---------- Annuler ---------- */
export function snapshot() {
  if (!S.game) return;
  S.undo.push(JSON.stringify(S.game));
  if (S.undo.length > 100) S.undo.shift();
}
export function undo() {
  const prev = S.undo.pop();
  if (!prev) return false;
  S.game = JSON.parse(prev);
  commit('undo');
  return true;
}

/* ---------- Journal ---------- */
export function log(type, playerId = null, value = null, extra = {}) {
  S.game.events.push({ id: uid(), manche: S.game.manche, type, playerId, value, ts: Date.now(), ...extra });
}
export const player = id => S.game?.players.find(p => p.id === id);
export const eventsOfRound = (m = S.game?.manche) => (S.game?.events || []).filter(e => e.manche === m && e.type !== 'manche');
/** Événements « à signaler » (hors simple déroulé des tours). */
export const NOTABLE = ['score', 'penalty', 'reverse', 'out', 'in', 'join'];

/** Lit un montant saisi : « 5 », « +5 », « -3 », « +10-2 »… Renvoie null si illisible. */
export function parseAmount(txt) {
  const t = String(txt || '').replace(/\s+/g, '').replace(/[−–]/g, '-');
  if (!/^[+-]?\d+([+-]\d+)*$/.test(t)) return null;
  return (t.match(/[+-]?\d+/g) || []).reduce((a, b) => a + parseInt(b, 10), 0);
}

/* ---------- Création de partie ---------- */
export function createGame(players) {
  S.undo = [];
  S.game = {
    id: uid(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    players: players.map(p => ({ id: p.id || uid(), name: p.name, color: p.color, score: 0, penalty: 0, out: false })),
    current: 0,
    manche: 1,
    direction: 1,
    events: []
  };
  log('start');
  // Mémorise les joueurs habituels
  const now = Date.now();
  players.forEach(p => {
    const existing = S.regulars.find(r => r.name.toLowerCase() === p.name.toLowerCase());
    const rec = existing ? { ...existing, color: p.color, lastPlayed: now } : { id: uid(), name: p.name, color: p.color, lastPlayed: now };
    db.put('joueurs', rec);
    if (existing) Object.assign(existing, rec); else S.regulars.unshift(rec);
  });
  commit('new-game');
}

export function endGame() {
  S.game = null;
  S.undo = [];
  commit('end-game');
}

/* =========================================================
   RÈGLES
   - Le premier joueur de la liste ouvre chaque manche.
   - Une pénalité = un tour à passer. Quand son tour arrive,
     le joueur est sauté et sa pénalité baisse de 1.
   - Un joueur éliminé est toujours sauté.
   - La manche avance quand le tour revient au premier joueur.
   ========================================================= */

const n = () => S.game.players.length;
const eligibleCount = () => S.game.players.filter(p => !p.out).length;

/**
 * Avance depuis `from` dans le sens du jeu jusqu'au prochain joueur qui joue.
 * Renvoie la liste des étapes (pour l'animation).
 */
function advance(from) {
  const g = S.game;
  const steps = [];
  let idx = from;
  for (let guard = 0; guard < n() * 60; guard++) {
    idx = (idx + g.direction + n()) % n();
    if (idx === 0) { g.manche++; log('manche'); steps.push({ type: 'manche' }); }
    const p = g.players[idx];
    if (p.out) continue;
    if (p.penalty > 0) {
      p.penalty--;
      log('skip', p.id);
      steps.push({ type: 'skip', index: idx });
      continue;
    }
    g.current = idx;
    steps.push({ type: 'land', index: idx });
    return steps;
  }
  return steps;
}

/**
 * Le joueur actif termine son tour, puis on passe au suivant.
 *  - penalty : il a pris une pénalité (ex. la prison au Monopoly) → il sautera son prochain tour
 *  - reverse : il a changé le sens du jeu
 * Un seul instantané : « Annuler » défait l'ensemble.
 */
export function playTurn({ penalty = false, reverse = false } = {}) {
  const g = S.game;
  if (!g || eligibleCount() === 0) return [];
  snapshot();
  const cur = g.players[g.current];
  if (cur && !cur.out) {
    log('turn', cur.id);
    if (penalty) { cur.penalty++; log('penalty', cur.id, 1); }
    if (reverse) { g.direction *= -1; log('reverse', cur.id, g.direction); }
  }
  const steps = advance(g.current);
  commit('turn');
  return steps;
}
export const nextTurn = () => playTurn();

/** Aperçu sans rien modifier : qui sera sauté, et qui jouera ensuite. */
export function peekNext() {
  const g = S.game; if (!g || !g.players.length) return { skipped: [], next: null };
  const pen = g.players.map(p => p.penalty);
  const skipped = [];
  let idx = g.current;
  for (let guard = 0; guard < n() * 60; guard++) {
    idx = (idx + g.direction + n()) % n();
    const p = g.players[idx];
    if (p.out) continue;
    if (pen[idx] > 0) { pen[idx]--; skipped.push(p); continue; }
    return { skipped, next: p };
  }
  return { skipped, next: null };
}

/**
 * TOUR COMPLET : il ne s'est rien passé de particulier.
 * Le joueur actif et tous les suivants jouent normalement jusqu'à revenir
 * au joueur `targetId` (par défaut : celui qui a la main, donc un tour de table entier).
 * Les pénalités sont consommées au passage, la manche avance en repassant par le premier joueur.
 */
export function completeLap(targetId = null) {
  const g = S.game;
  if (!g || eligibleCount() === 0) return [];
  snapshot();
  const steps = [];
  let target = targetId ? g.players.findIndex(p => p.id === targetId) : g.current;
  if (target < 0) target = g.current;
  let idx = g.current;
  const cur = g.players[idx];
  if (cur && !cur.out) { log('turn', cur.id); steps.push({ type: 'play', index: idx }); }
  for (let guard = 0; guard < n() * 60; guard++) {
    idx = (idx + g.direction + n()) % n();
    if (idx === 0) { g.manche++; log('manche'); steps.push({ type: 'manche' }); }
    const p = g.players[idx];
    if (idx === target) {
      if (p.out) { steps.push(...advance(idx)); break; }
      if (p.penalty > 0) { p.penalty--; log('skip', p.id); steps.push({ type: 'skip', index: idx }); steps.push(...advance(idx)); break; }
      g.current = idx; steps.push({ type: 'land', index: idx }); break;
    }
    if (p.out) continue;
    if (p.penalty > 0) { p.penalty--; log('skip', p.id); steps.push({ type: 'skip', index: idx }); continue; }
    log('turn', p.id); steps.push({ type: 'play', index: idx });
  }
  commit('lap');
  return steps;
}

/** Annule tout jusqu'à un point donné (ex. tout ce qui a été saisi dans un bilan). */
export function undoTo(len) {
  if (S.undo.length <= len) return false;
  const snap = S.undo[len];
  S.undo.length = len;
  S.game = JSON.parse(snap);
  commit('undo');
  return true;
}

export function reverse(playerId = null) {
  if (!S.game) return;
  snapshot();
  S.game.direction *= -1;
  log('reverse', playerId, S.game.direction);
  commit('reverse');
}

export function addScore(id, delta) {
  const p = player(id); if (!p || !delta) return;
  snapshot();
  p.score += delta;
  log('score', id, delta);
  commit('score');
}

export function setScore(id, value) {
  const p = player(id); if (!p) return;
  const delta = value - p.score;
  if (!delta) return;
  addScore(id, delta);
}

export function addPenalty(id, delta) {
  const p = player(id); if (!p) return;
  const next = Math.max(0, p.penalty + delta);
  if (next === p.penalty) return;
  snapshot();
  log('penalty', id, next - p.penalty);
  p.penalty = next;
  commit('penalty');
}

export function toggleOut(id) {
  const p = player(id); if (!p) return;
  snapshot();
  p.out = !p.out;
  log(p.out ? 'out' : 'in', id);
  // Si le joueur actif est éliminé, on passe au suivant
  if (p.out && S.game.players[S.game.current]?.id === id && eligibleCount() > 0) {
    const g = S.game;
    let idx = g.current;
    for (let i = 0; i < n(); i++) { idx = (idx + g.direction + n()) % n(); if (!g.players[idx].out) { g.current = idx; break; } }
  }
  commit('out');
}

export function setCurrent(id) {
  const g = S.game; const i = g.players.findIndex(p => p.id === id);
  if (i < 0 || i === g.current) return;
  snapshot();
  g.current = i;
  log('jump', id);
  commit('jump');
}

export function renamePlayer(id, name) {
  const p = player(id); if (!p || !name.trim() || p.name === name.trim()) return;
  snapshot();
  p.name = name.trim().slice(0, 18);
  commit('rename');
}

export function recolorPlayer(id, color) {
  const p = player(id); if (!p) return;
  snapshot(); p.color = color; commit('recolor');
}

export function addPlayerToGame(name, color) {
  snapshot();
  S.game.players.push({ id: uid(), name: name.trim().slice(0, 18), color, score: 0, penalty: 0, out: false });
  log('join', S.game.players.at(-1).id);
  commit('join');
}

export function removePlayer(id) {
  const g = S.game; const i = g.players.findIndex(p => p.id === id);
  if (i < 0) return;
  snapshot();
  const activeId = g.players[g.current]?.id;
  g.players.splice(i, 1);
  if (!g.players.length) { g.current = 0; }
  else if (activeId === id) g.current = i % g.players.length;
  else g.current = g.players.findIndex(p => p.id === activeId);
  commit('remove');
}

/** Échange deux joueurs dans l'ordre de jeu, en gardant le même joueur actif. */
export function swapPlayers(a, b) {
  const g = S.game; if (a === b) return;
  snapshot();
  const activeId = g.players[g.current].id;
  [g.players[a], g.players[b]] = [g.players[b], g.players[a]];
  g.current = g.players.findIndex(p => p.id === activeId);
  commit('reorder');
}

/** Fait du joueur `id` le premier joueur (rotation de l'ordre, le sens est conservé). */
export function makeStarter(id) {
  const g = S.game; const i = g.players.findIndex(p => p.id === id);
  if (i < 0) return;
  snapshot();
  g.players = [...g.players.slice(i), ...g.players.slice(0, i)];
  g.current = 0;
  log('starter', id);
  commit('starter');
}

/* ---------- Texte lisible d'un événement ---------- */
export function describe(e) {
  const p = e.playerId ? player(e.playerId) : null;
  const name = p ? p.name : '';
  switch (e.type) {
    case 'score': return `${name} ${e.value > 0 ? '+' : ''}${e.value} pt${Math.abs(e.value) > 1 ? 's' : ''}`;
    case 'penalty': return e.value > 0 ? `${name} prend ${e.value === 1 ? 'une pénalité' : e.value + ' pénalités'}` : `${name} : pénalité retirée`;
    case 'turn': return `${name} a joué`;
    case 'skip': return `${name} saute son tour (pénalité)`;
    case 'reverse': return name ? `${name} change le sens` : (e.value === 1 ? 'Sens horaire' : 'Sens inversé');
    case 'out': return `${name} est éliminé`;
    case 'in': return `${name} revient en jeu`;
    case 'jump': return `${name} prend la main`;
    case 'roll': return `${name || 'Lancer'} : ${e.extra?.label || ''} = ${e.value}`;
    case 'join': return `${name} rejoint la partie`;
    case 'starter': return `${name} commence`;
    default: return '';
  }
}
