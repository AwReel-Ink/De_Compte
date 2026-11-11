/* =========================================================
   Écran OUTILS : bandit manchot, pile ou face, sablier, réglages
   ========================================================= */
import { S, randInt, setSetting, makeStarter } from './store.js';
import { icon } from './icons.js';
import { $, $$, haptic, sound, toast, keepAwake, reducedMotion } from './ui.js';
import { openSlot } from './slot.js';

let coinTurns = 0;
let timer = { total: 60, left: 60, running: false, end: 0, tick: null };

export function renderTools() {
  const el = $('#screen-tools');
  el.className = 'screen scroll';
  const s = S.settings;
  const hasGame = S.game && S.game.players.filter(p => !p.out).length >= 2;
  el.innerHTML = `
    <header class="screen-head"><h1 class="screen-title">Outils</h1></header>
    <div class="tools-grid">
      <section class="tool-card jackpot-card">
        <h3>${icon('sparkles')} Qui commence ?</h3>
        <p>${hasGame ? 'Le bandit manchot tire au sort le premier joueur de la partie en cours.' : 'Lance une partie avec au moins deux joueurs pour tirer au sort qui commence.'}</p>
        <button class="btn btn-brass btn-block" id="toolSlot" ${hasGame ? '' : 'disabled style="opacity:.45"'}>${icon('zap')} Tirer le levier</button>
      </section>

      <section class="tool-card">
        <h3>${icon('coins')} Pile ou face</h3>
        <div class="coin-zone">
          <div class="coin" id="coin" role="button" tabindex="0" aria-label="Lancer la pièce">
            <div class="coin-inner" id="coinInner" style="transform:rotateY(${coinTurns}deg)">
              <div class="coin-side">Pile</div><div class="coin-side back">Face</div>
            </div>
          </div>
          <div><div class="coin-result" id="coinResult">Touche la pièce</div><p>Ou le bouton ci-dessous.</p></div>
        </div>
        <button class="btn btn-quiet btn-block" id="coinBtn">${icon('refresh')} Lancer la pièce</button>
      </section>

      <section class="tool-card">
        <h3>${icon('hourglass')} Sablier</h3>
        <div class="timer-zone">
          <div class="timer-ring" id="tRing">
            <svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="42"/><circle class="fg" id="tArc" cx="50" cy="50" r="42" stroke-dasharray="263.9" stroke-dashoffset="0"/></svg>
            <div class="t num" id="tText"></div>
          </div>
          <div class="timer-controls">
            <div class="presets">${[[30, '30 s'], [60, '1 min'], [120, '2 min'], [180, '3 min'], [300, '5 min']].map(([v, l]) => `<button data-t="${v}" aria-pressed="${timer.total === v}">${l}</button>`).join('')}</div>
          </div>
        </div>
        <div class="row-btns">
          <button class="btn btn-quiet" id="tReset">${icon('refresh')} Remettre</button>
          <button class="btn btn-brass" id="tStart"></button>
        </div>
      </section>

      <section class="tool-card">
        <h3>${icon('settings')} Réglages</h3>
        ${[
          ['haptics', 'Vibrations', 'Sur Android. L\'iPhone ne permet pas aux sites de vibrer.'],
          ['sound', 'Sons', 'Dés, tours, jackpot'],
          ['keepAwake', 'Écran toujours allumé', 'Pendant une partie'],
          ['tableMode', 'Mode table', 'Tablette posée au milieu des joueurs'],
          ['showScores', 'Scores sur les jetons', 'Sinon, l\'initiale du joueur']
        ].map(([k, t, sub]) => `<div class="toggle-row"><span class="txt">${t}<small>${sub}</small></span>
          <button class="switch" role="switch" data-set="${k}" aria-checked="${!!s[k]}" aria-label="${t}"></button></div>`).join('')}
      </section>
    </div>
    <footer class="credits">Leroy Aurélien - 2026 - tous droits réservés - Créé avec IA</footer>`;

  $('#toolSlot', el).onclick = () => {
    if (!hasGame) return;
    openSlot({ players: S.game.players.filter(p => !p.out), cta: () => 'Valider', onResult: w => { makeStarter(w.id); toast(`${w.name} ouvre la manche`); } });
  };
  const flip = () => {
    const heads = randInt(2) === 0;
    const base = Math.ceil(coinTurns / 360) * 360 + 360 * (4 + randInt(3));
    coinTurns = base + (heads ? 0 : 180);
    $('#coinInner').style.transform = `rotateY(${coinTurns}deg)`;
    $('#coinResult').textContent = '…';
    sound.coin(); haptic(15);
    setTimeout(() => { $('#coinResult').textContent = heads ? 'Pile' : 'Face'; haptic(25); }, reducedMotion() ? 10 : 1600);
  };
  $('#coin', el).onclick = flip;
  $('#coin', el).onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
  $('#coinBtn', el).onclick = flip;

  el.querySelector('.presets').onclick = e => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    stopTimer(); timer.total = timer.left = +b.dataset.t;
    $$('[data-t]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawTimer();
  };
  $('#tStart', el).onclick = () => (timer.running ? stopTimer() : startTimer());
  $('#tReset', el).onclick = () => { stopTimer(); timer.left = timer.total; drawTimer(); };

  $$('[data-set]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.set; const v = !S.settings[k];
    setSetting(k, v); b.setAttribute('aria-checked', v);
    if (k === 'keepAwake') keepAwake(v && !!S.game);
    if (k === 'haptics' && v) haptic(30);
  });
  drawTimer();
}

function startTimer() {
  if (timer.left <= 0) timer.left = timer.total;
  timer.running = true; timer.end = Date.now() + timer.left * 1000;
  clearInterval(timer.tick);
  timer.tick = setInterval(() => {
    timer.left = Math.max(0, (timer.end - Date.now()) / 1000);
    if (timer.left <= 0) { stopTimer(); timer.left = 0; sound.alarm(); haptic([300, 100, 300, 100, 500]); toast('Temps écoulé'); }
    drawTimer();
  }, 200);
  drawTimer(); haptic(10);
}
function stopTimer() { timer.running = false; clearInterval(timer.tick); drawTimer(); }
function drawTimer() {
  const txt = $('#tText'); if (!txt) return;
  const left = Math.ceil(timer.left);
  txt.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('#tArc').style.strokeDashoffset = 263.9 * (1 - timer.left / timer.total);
  $('#tRing').classList.toggle('low', timer.left <= 5 && timer.left > 0);
  $('#tStart').innerHTML = timer.running ? `${icon('pause')} Pause` : `${icon('play')} ${timer.left < timer.total && timer.left > 0 ? 'Reprendre' : 'Démarrer'}`;
}
