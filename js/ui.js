/* =========================================================
   Outils d'interface : panneaux, toasts, vibrations, sons,
   appui long, confettis.
   ========================================================= */
import { S } from './store.js';
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const miniChip = (p, cls = '') => `<span class="mini-chip ${cls}" style="--c:${p.color}" data-l="${esc((p.name || '?').trim()[0]?.toUpperCase() || '?')}"></span>`;

/* ---------- Vibrations (Android ; ignoré sur iPhone) ---------- */
export function haptic(pattern = 10) {
  if (!S.settings.haptics) return;
  try { navigator.vibrate?.(pattern); } catch { /* rien */ }
}

/* ---------- Sons synthétisés (aucun fichier à télécharger) ---------- */
let actx = null;
function ctx() {
  if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; actx = new C(); }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur = .08, type = 'sine', gain = .08, when = 0) {
  const c = ctx(); if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .005); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + .02);
}
function noise(dur = .05, gain = .12, when = 0, freq = 2400) {
  const c = ctx(); if (!c) return;
  const t = c.currentTime + when;
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = c.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
export const sound = {
  tick() { if (S.settings.sound) tone(1200, .03, 'square', .025); },
  turn() { if (S.settings.sound) { tone(660, .09, 'triangle', .07); tone(990, .12, 'triangle', .06, .07); } },
  skip() { if (S.settings.sound) { tone(300, .12, 'sawtooth', .04); tone(220, .14, 'sawtooth', .035, .08); } },
  round() { if (S.settings.sound) [523, 659, 784, 1047].forEach((f, i) => tone(f, .16, 'triangle', .07, i * .08)); },
  dice(count = 1) { if (!S.settings.sound) return; for (let i = 0; i < 4 + count * 2; i++) noise(.04, .1, i * .05 + Math.random() * .03, 1800 + Math.random() * 1600); },
  coin() { if (S.settings.sound) for (let i = 0; i < 6; i++) tone(2400 + i * 90, .05, 'sine', .04, i * .12); },
  lever() { if (S.settings.sound) { noise(.12, .18, 0, 600); tone(140, .15, 'square', .05); } },
  jackpot() {
    if (!S.settings.sound) return;
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => tone(f, .18, 'square', .05, i * .09));
    for (let i = 0; i < 14; i++) tone(2000 + Math.random() * 1500, .06, 'sine', .03, .7 + i * .05);
  },
  alarm() { if (S.settings.sound) for (let i = 0; i < 3; i++) { tone(880, .15, 'square', .07, i * .3); tone(660, .15, 'square', .07, i * .3 + .15); } }
};

/* ---------- Panneau qui monte du bas ---------- */
let currentSheet = null;
export function openSheet({ title, body, foot = '', tall = false, onClose, className = '' }) {
  closeSheet(true);
  const layer = $('#sheetLayer');
  layer.innerHTML = `
    <div class="sheet ${tall ? 'tall' : ''} ${className}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grab"></div>
      <div class="sheet-head"><h2>${esc(title)}</h2>
        <button class="icon-btn sm ghost" data-close aria-label="Fermer">${icon('x')}</button></div>
      <div class="sheet-body">${body}</div>
      ${foot ? `<div class="sheet-foot">${foot}</div>` : ''}
    </div>`;
  layer.hidden = false;
  layer.classList.remove('closing');
  const sheet = $('.sheet', layer);
  currentSheet = { layer, sheet, onClose };
  layer.onclick = e => { if (e.target === layer || e.target.closest('[data-close]')) closeSheet(); };
  enableSwipeDown(sheet);
  setTimeout(() => $('[autofocus]', sheet)?.focus(), 350);
  return sheet;
}
export function closeSheet(instant = false) {
  if (!currentSheet) return;
  const { layer, onClose } = currentSheet;
  currentSheet = null;
  onClose?.();
  if (instant || reducedMotion()) { layer.hidden = true; layer.innerHTML = ''; return; }
  layer.classList.add('closing');
  setTimeout(() => { if (!currentSheet) { layer.hidden = true; layer.innerHTML = ''; } layer.classList.remove('closing'); }, 220);
}
export const sheetOpen = () => !!currentSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

function enableSwipeDown(sheet) {
  const grab = $('.sheet-grab', sheet), head = $('.sheet-head', sheet);
  let y0 = null, dy = 0;
  const start = e => { y0 = e.clientY; dy = 0; sheet.style.transition = 'none'; };
  const move = e => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); sheet.style.transform = `translateY(${dy}px)`; };
  const end = () => {
    if (y0 === null) return; y0 = null;
    sheet.style.transition = 'transform .25s';
    if (dy > 90) closeSheet(); else sheet.style.transform = '';
  };
  [grab, head].forEach(el => {
    el.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; el.setPointerCapture(e.pointerId); start(e); });
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
}

/* ---------- Toasts ---------- */
export function toast(message, { action, onAction, duration = 3200 } = {}) {
  const layer = $('#toastLayer');
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(message)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  layer.innerHTML = '';
  layer.appendChild(t);
  const remove = () => { t.classList.add('leave'); setTimeout(() => t.remove(), 200); };
  if (action) t.querySelector('button').onclick = () => { onAction?.(); remove(); };
  setTimeout(remove, duration);
}

/* ---------- Appui court / appui long ---------- */
export function pressable(el, { onTap, onHold, holdMs = 650, onHoldStart, onHoldCancel }) {
  let timer = null, held = false, down = false, x0 = 0, y0 = 0;
  el.style.setProperty('--hold', holdMs + 'ms');
  const cancel = () => {
    clearTimeout(timer); timer = null;
    if (down && !held) onHoldCancel?.();
    down = false; el.classList.remove('holding');
  };
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    down = true; held = false; x0 = e.clientX; y0 = e.clientY;
    if (onHold) {
      el.classList.add('holding'); onHoldStart?.();
      timer = setTimeout(() => { held = true; el.classList.remove('holding'); onHold(); }, holdMs);
    }
  });
  el.addEventListener('pointermove', e => { if (down && Math.hypot(e.clientX - x0, e.clientY - y0) > 24) cancel(); });
  el.addEventListener('pointerup', () => {
    const wasHeld = held; const wasDown = down; cancel();
    if (wasDown && !wasHeld) onTap?.();
  });
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointerleave', cancel);
  el.addEventListener('contextmenu', e => e.preventDefault());
  // Clavier : Entrée = appui court, Maj+Entrée = appui long
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (e.shiftKey && onHold) onHold(); else onTap?.(); }
  });
}

/* ---------- Confettis & explosions (canvas plein écran) ---------- */
const fx = { parts: [], rings: [], running: false };
export function burst(x, y, colors, { count = 90, power = 9, coins = false } = {}) {
  if (reducedMotion()) return;
  const cv = $('#fxLayer');
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, s = power * (.3 + Math.random() * .8);
    const coin = coins && i % 4 === 0;
    fx.parts.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - power * .35,
      c: coin ? '#f3b63f' : colors[i % colors.length], w: coin ? 14 : 5 + Math.random() * 7, h: coin ? 14 : 4 + Math.random() * 5,
      r: Math.random() * 6, vr: (Math.random() - .5) * .45, life: 80 + Math.random() * 60, coin
    });
  }
  fx.rings.push({ x, y, r: 10, a: 1, c: colors[0] });
  if (!fx.running) { fx.running = true; sizeCanvas(cv); requestAnimationFrame(() => drawFx(cv)); }
}
function sizeCanvas(cv) {
  const d = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * d; cv.height = innerHeight * d;
  cv.getContext('2d').setTransform(d, 0, 0, d, 0, 0);
}
function drawFx(cv) {
  const c = cv.getContext('2d');
  c.clearRect(0, 0, innerWidth, innerHeight);
  fx.rings = fx.rings.filter(r => r.a > 0);
  fx.rings.forEach(r => {
    c.globalAlpha = r.a; c.strokeStyle = r.c; c.lineWidth = 5;
    c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke();
    r.r += 11; r.a -= .03;
  });
  fx.parts = fx.parts.filter(p => p.life > 0 && p.y < innerHeight + 40);
  fx.parts.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += .22; p.vx *= .985; p.r += p.vr; p.life--;
    c.globalAlpha = Math.min(1, p.life / 30);
    c.save(); c.translate(p.x, p.y); c.rotate(p.r);
    if (p.coin) {
      c.fillStyle = p.c; c.beginPath(); c.ellipse(0, 0, p.w / 2, p.w / 2 * Math.abs(Math.cos(p.r * 2)) + 1, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#c98a12'; c.lineWidth = 1.5; c.stroke();
    } else { c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
    c.restore();
  });
  c.globalAlpha = 1;
  if (fx.parts.length || fx.rings.length) requestAnimationFrame(() => drawFx(cv));
  else { fx.running = false; c.clearRect(0, 0, innerWidth, innerHeight); }
}

/** Un petit élément qui s'envole d'un point à un autre (ex. « -1 » vers le centre). */
export function fly(text, from, to, cls = '') {
  if (reducedMotion()) return;
  const el = document.createElement('div');
  el.className = 'flyer ' + cls; el.textContent = text;
  document.body.appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = (from.x - w / 2) + 'px'; el.style.top = (from.y - h / 2) + 'px';
  el.animate([
    { transform: 'translate(0,0) scale(.6)', opacity: 0 },
    { transform: 'translate(0,-18px) scale(1.15)', opacity: 1, offset: .25 },
    { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(.3)`, opacity: 0 }
  ], { duration: 750, easing: 'cubic-bezier(.5,-0.2,.3,1)' }).onfinish = () => el.remove();
}

export const center = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

/* ---------- Écran toujours allumé ---------- */
let wakeLock = null;
export async function keepAwake(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; }
}
