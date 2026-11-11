/* =========================================================
   Écran PARTIE : mise en place, cercle de jetons, tours,
   manche complète + bilan, fiche joueur, journal.
   ========================================================= */
import {
  S, bus, COLORS, uid, createGame, endGame, nextTurn, playTurn, peekNext, completeLap, undoTo, reverse, undo, parseAmount, NOTABLE,
  addScore, addPenalty, toggleOut, setCurrent, renamePlayer, recolorPlayer, addPlayerToGame,
  removePlayer, swapPlayers, makeStarter, eventsOfRound, describe, player, setSetting, commit
} from './store.js';
import { icon } from './icons.js';
import {
  $, $$, esc, sleep, miniChip, haptic, sound, openSheet, closeSheet, sheetOpen, toast,
  pressable, burst, fly, center, reducedMotion, keepAwake
} from './ui.js';
import { openSlot } from './slot.js';

const root = () => $('#screen-game');
let draft = [];             // joueurs en cours de mise en place
let built = false;          // structure de l'écran de jeu déjà construite ?
let animating = false;
let visualActive = null;    // joueur mis en avant pendant une animation
let visualKicker = null;    // texte au centre pendant une animation
let visualRound = null;     // numéro de manche affiché pendant une animation
let visualDir = null;       // sens affiché pendant une animation
let handAngle = 0;
let lastRound = null;
let lastScores = {};
let openPlayerId = null;    // fiche joueur ouverte
let bilanOpen = false;
let bilan = { done: false }; // état du bilan en cours

/* ---------- Point d'entrée ---------- */
export function renderGame() {
  if (!S.game) { built = false; renderSetup(); keepAwake(false); return; }
  if (!built) buildGame();
  updateGame();
  if (S.settings.keepAwake) keepAwake(true);
}

bus.on((type, reason) => {
  if (type !== 'change' || S.screen !== 'game') return;
  if (reason === 'settings' && !S.game) return;
  if (!animating) renderGame();
  if (openPlayerId && sheetOpen()) refreshPlayerSheet();
  if (bilanOpen && sheetOpen()) refreshBilan();
});

/* =========================================================
   MISE EN PLACE
   ========================================================= */
function nextColor() {
  const used = new Set(draft.map(p => p.color));
  return COLORS.find(c => !used.has(c)) || COLORS[draft.length % COLORS.length];
}

function renderSetup() {
  const el = root();
  const regulars = S.regulars.filter(r => !draft.some(d => d.name.toLowerCase() === r.name.toLowerCase())).slice(0, 12);
  el.className = 'screen screen-setup';
  el.innerHTML = `
    <header class="screen-head"><div><h1 class="screen-title">Nouvelle partie</h1>
      <p class="screen-sub">${draft.length ? `${draft.length} joueur${draft.length > 1 ? 's' : ''}, dans l'ordre du jeu` : 'Qui joue ce soir ?'}</p></div></header>
    <div class="scroll" style="flex:1;min-height:0;overflow-y:auto">
      <div class="setup">
        <form class="add-row" id="addForm" autocomplete="off">
          <input class="field-input" id="nameInput" maxlength="18" placeholder="Prénom du joueur" enterkeyhint="done" aria-label="Prénom du joueur">
          <button class="icon-btn" style="background:var(--brass);color:var(--brass-ink)" aria-label="Ajouter">${icon('plus')}</button>
        </form>
        ${draft.length ? `<ul class="player-list">${draft.map((p, i) => `
          <li class="player-row" data-i="${i}">
            <span class="order">${i + 1}</span>
            <button data-act="color" aria-label="Changer la couleur de ${esc(p.name)}">${miniChip(p)}</button>
            <span class="name">${esc(p.name)}</span>
            <span class="actions">
              <button class="icon-btn sm ghost" data-act="up" aria-label="Monter" ${i === 0 ? 'disabled style="opacity:.3"' : ''}>${icon('up')}</button>
              <button class="icon-btn sm ghost" data-act="down" aria-label="Descendre" ${i === draft.length - 1 ? 'disabled style="opacity:.3"' : ''}>${icon('down')}</button>
              <button class="icon-btn sm ghost" data-act="del" aria-label="Retirer ${esc(p.name)}" style="color:#ff9aa5">${icon('x')}</button>
            </span>
          </li>`).join('')}</ul>` : `
          <div class="empty" style="padding:18px 0 4px">
            <div class="chip-stack">${COLORS.slice(0, 4).map((c, i) => `<span class="mini-chip" style="--c:${c}" data-l="${'DéCo'[i]}"></span>`).join('')}</div>
            <p>Ajoute les joueurs dans l'ordre où ils sont assis. Touche un jeton pour changer sa couleur.</p>
          </div>`}
        ${regulars.length ? `<p class="section-label">Joueurs habituels</p>
          <div class="regulars">${regulars.map(r => `<button class="regular" data-reg="${esc(r.id)}">${miniChip(r)}${esc(r.name)}</button>`).join('')}</div>` : ''}
      </div>
    </div>
    <div class="thumb-zone">
      <div class="next-wrap setup-actions">
        <button class="btn btn-line btn-block" id="drawStarter" ${draft.length < 2 ? 'disabled style="opacity:.45"' : ''}>${icon('sparkles')} Qui commence ?</button>
        <button class="btn btn-brass btn-xl btn-block" id="startGame" ${draft.length < 1 ? 'disabled style="opacity:.45"' : ''}>${icon('play')} Commencer la partie</button>
      </div>
    </div>`;

  $('#addForm', el).onsubmit = e => {
    e.preventDefault();
    const input = $('#nameInput', el);
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    draft.push({ id: uid(), name: name.slice(0, 18), color: nextColor() });
    haptic(8);
    renderSetup();
    $('#nameInput').focus();
  };
  $$('.player-row', el).forEach(row => row.onclick = e => {
    const btn = e.target.closest('button'); if (!btn) return;
    const i = +row.dataset.i;
    const act = btn.dataset.act;
    if (act === 'up' && i > 0) [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]];
    if (act === 'down' && i < draft.length - 1) [draft[i + 1], draft[i]] = [draft[i], draft[i + 1]];
    if (act === 'del') draft.splice(i, 1);
    if (act === 'color') draft[i].color = COLORS[(COLORS.indexOf(draft[i].color) + 1) % COLORS.length];
    haptic(6);
    renderSetup();
  });
  $$('[data-reg]', el).forEach(b => b.onclick = () => {
    const r = S.regulars.find(x => x.id === b.dataset.reg);
    const color = draft.some(d => d.color === r.color) ? nextColor() : r.color;
    draft.push({ id: uid(), name: r.name, color });
    haptic(8); renderSetup();
  });
  $('#drawStarter', el).onclick = () => {
    if (draft.length < 2) return;
    openSlot({
      players: draft,
      cta: () => "C'est parti",
      onResult: winner => {
        const i = draft.findIndex(p => p.id === winner.id);
        const ordered = [...draft.slice(i), ...draft.slice(0, i)];
        startWith(ordered, true);
      }
    });
  };
  $('#startGame', el).onclick = () => { if (draft.length) startWith(draft); };
}

function startWith(players, drawn = false) {
  createGame(players);
  if (drawn) S.game.events.push({ id: uid(), manche: 1, type: 'starter', playerId: S.game.players[0].id, ts: Date.now() });
  draft = [];
  haptic([10, 30, 10]);
  renderGame();
}

/* =========================================================
   ÉCRAN DE JEU
   ========================================================= */
function buildGame() {
  const el = root();
  el.className = 'screen screen-game';
  el.innerHTML = `
    <header class="screen-head game-head">
      <div class="round"><span class="round-label">Manche</span><span class="round-num num" id="roundNum">1</span></div>
      <button class="icon-btn" id="gameMenu" aria-label="Options de la partie">${icon('settings')}</button>
    </header>
    <div class="game-body">
      <div class="stage" id="stage">
        <div class="ring" id="ring">
          <svg class="ring-track" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="38"/>
            ${[60, 180, 300].map(a => {
              const r = 38, rad = (a - 90) * Math.PI / 180, x = 50 + r * Math.cos(rad), y = 50 + r * Math.sin(rad);
              return `<g transform="translate(${x} ${y}) rotate(${a})"><path class="chev" d="M-1.4 -2 L1.4 0 L-1.4 2"/></g>`;
            }).join('')}
          </svg>
          <div class="hand" id="hand"></div>
          <button class="felt" id="felt" aria-label="Passer au joueur suivant">
            <div class="felt-inner" id="feltInner">
              <span class="felt-kicker" id="feltKicker">À toi de jouer</span>
              <span class="felt-name" id="feltName"></span>
              <span class="felt-timer" id="feltTimer" hidden></span>
            </div>
          </button>
        </div>
      </div>
      <div class="thumb-zone">
        <div class="tool-row">
          <button class="tool" id="tUndo">${icon('undo')}Annuler</button>
          <button class="tool" id="tReverse">${icon('reverse')}Sens</button>
          <button class="tool" id="tPlayer">${icon('plusMinus')}Points</button>
          <button class="tool" id="tLog">${icon('history')}Journal</button>
        </div>
        <div class="next-wrap">
          <button class="btn btn-brass btn-xl next-btn" id="nextBtn">
            <span class="hold-fill"></span><span class="lbl" id="nextLbl">Tour suivant ${icon('arrowRight')}</span>
          </button>
          <p class="next-hint">Appui long : bilan du tour</p>
        </div>
      </div>
    </div>`;
  built = true;
  lastRound = S.game.manche;
  lastScores = Object.fromEntries(S.game.players.map(p => [p.id, p.score]));

  const ring = $('#ring'), stage = $('#stage');
  new ResizeObserver(() => sizeRing(stage, ring)).observe(stage);
  sizeRing(stage, ring);

  pressable($('#nextBtn'), {
    onTap: () => doNext(),
    onHold: () => { if (animating) return; haptic([20, 40, 20]); sound.tick(); openBilan(); },
    onHoldStart: () => { if (!animating) $('#nextLbl').innerHTML = `Bilan du tour ${icon('list')}`; },
    onHoldCancel: () => { if (!animating) $('#nextLbl').innerHTML = `Tour suivant ${icon('arrowRight')}`; }
  });
  $('#nextBtn').addEventListener('pointerup', () => setTimeout(() => { if (!animating) $('#nextLbl').innerHTML = `Tour suivant ${icon('arrowRight')}`; }, 50));
  $('#felt').onclick = () => doNext();
  $('#stage').addEventListener('click', e => { if (animating && !e.target.closest('.chip')) skipAnimation(); });
  $('#tUndo').onclick = () => {
    if (animating) return;
    if (undo()) { haptic(8); toast('Dernière action annulée'); } else toast('Rien à annuler');
  };
  $('#tReverse').onclick = () => {
    if (animating) return;
    reverse(); haptic(12); sound.tick();
    toast(S.game.direction === 1 ? 'Sens horaire' : 'Sens inversé', { action: 'Annuler', onAction: () => undo() });
  };
  $('#tPlayer').onclick = () => { const p = S.game.players[S.game.current]; if (p) openPlayerSheet(p.id); };
  $('#tLog').onclick = openJournal;
  $('#gameMenu').onclick = openGameMenu;
}

function sizeRing(stage, ring) {
  const w = stage.clientWidth, h = stage.clientHeight;
  const size = Math.max(200, Math.min(w - 20, h - 34, 680));
  ring.style.width = ring.style.height = size + 'px';
  ring.style.setProperty('--size', size + 'px');
}

const angleOf = (i, count) => (i / count) * 360; // 0° = en haut, sens horaire

function updateGame() {
  const g = S.game; if (!g) return;
  const ring = $('#ring'); if (!ring) return;
  const count = g.players.length;
  const active = visualActive ?? g.current;
  const dir = visualDir ?? g.direction;
  ring.classList.toggle('ccw', dir === -1);
  ring.classList.toggle('table', !!S.settings.tableMode);

  // Manche
  const rn = $('#roundNum');
  const shownRound = visualRound ?? g.manche;
  if (rn.textContent !== String(shownRound)) {
    rn.textContent = shownRound;
    if (lastRound !== null && shownRound > lastRound) { rn.classList.remove('flip'); void rn.offsetWidth; rn.classList.add('flip'); }
    lastRound = shownRound;
  }

  // Jetons (réutilisés d'un rendu à l'autre pour animer les déplacements)
  const existing = new Map($$('.chip', ring).map(c => [c.dataset.id, c]));
  const allZero = g.players.every(p => p.score === 0);
  g.players.forEach((p, i) => {
    let chip = existing.get(p.id);
    if (!chip) { chip = document.createElement('div'); chip.className = 'chip'; chip.dataset.id = p.id; chip.tabIndex = 0; chip.setAttribute('role', 'button'); ring.appendChild(chip); enableChip(chip); }
    existing.delete(p.id);
    const a = angleOf(i, count), rad = (a - 90) * Math.PI / 180;
    chip.style.left = (50 + 38 * Math.cos(rad)) + '%';
    chip.style.top = (50 + 38 * Math.sin(rad)) + '%';
    chip.style.setProperty('--c', p.color);
    chip.style.setProperty('--face', (a + 180) + 'deg');
    chip.classList.toggle('active', i === active && !p.out);
    chip.classList.toggle('penalized', p.penalty > 0);
    chip.classList.toggle('out', p.out);
    const face = S.settings.showScores && !allZero ? p.score : (p.name.trim()[0] || '?').toUpperCase();
    const tag = p.out ? `<span class="chip-tag out">éliminé</span>` : p.penalty > 0 ? `<span class="chip-tag">passe ${p.penalty}</span>` : '';
    chip.setAttribute('aria-label', `${p.name}, ${p.score} points${p.penalty ? `, passe ${p.penalty} tour${p.penalty > 1 ? 's' : ''}` : ''}${p.out ? ', éliminé' : ''}`);
    const html = `<div class="chip-disc"></div><div class="chip-face">${esc(face)}</div>${tag}<span class="chip-label">${esc(p.name)}</span>`;
    if (chip.dataset.html !== html) { chip.innerHTML = html; chip.dataset.html = html; }
    if (lastScores[p.id] !== undefined && lastScores[p.id] !== p.score) {
      const d = p.score - lastScores[p.id];
      chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump');
      if (!sheetOpen()) { const c = center(chip); fly((d > 0 ? '+' : '') + d, c, { x: c.x, y: c.y - 60 }, 'score-flyer'); }
    }
    lastScores[p.id] = p.score;
  });
  existing.forEach(c => c.remove());

  // Centre du feutre
  const ap = g.players[active];
  const feltName = $('#feltName');
  const everyoneOut = g.players.length === 0 || g.players.every(p => p.out);
  $('#feltKicker').textContent = everyoneOut ? (g.players.length ? 'Tout le monde est éliminé' : 'Aucun joueur') : visualKicker || 'À toi de jouer';
  const nameTxt = everyoneOut ? '' : ap?.name || '';
  if (feltName.textContent !== nameTxt) { feltName.textContent = nameTxt; feltName.classList.remove('pop'); void feltName.offsetWidth; feltName.classList.add('pop'); }
  feltName.style.color = ap ? ap.color : '';
  $('#feltInner').style.transform = S.settings.tableMode && ap ? `rotate(${angleOf(active, count) + 180}deg)` : '';

  // Aiguille : tourne dans le sens du jeu jusqu'au joueur actif
  const hand = $('#hand');
  hand.classList.toggle('off', everyoneOut);
  if (count) {
    const target = angleOf(active, count);
    let delta = ((target - handAngle) % 360 + 360) % 360; // 0..360 dans le sens horaire
    if (dir === -1 && delta !== 0) delta -= 360;
    if (Math.abs(delta) > 0.01) handAngle += delta;
    hand.style.transform = `rotate(${handAngle}deg)`;
  }

  $('#tUndo').disabled = S.undo.length === 0;
  updateTurnTimer();
}

/* ---------- Jetons : toucher = fiche, appui long + glisser = réordonner ---------- */
function enableChip(chip) {
  let timer = null, dragging = false, x0 = 0, y0 = 0, moved = false;
  chip.addEventListener('pointerdown', e => {
    x0 = e.clientX; y0 = e.clientY; moved = false;
    chip.setPointerCapture(e.pointerId);
    timer = setTimeout(() => { dragging = true; chip.classList.add('dragging'); haptic(15); }, 420);
  });
  chip.addEventListener('pointermove', e => {
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (!dragging) { if (Math.hypot(dx, dy) > 10) { moved = true; clearTimeout(timer); } return; }
    chip.style.translate = `${dx}px ${dy}px`;
  });
  const end = e => {
    clearTimeout(timer);
    if (dragging) {
      dragging = false; chip.classList.remove('dragging'); chip.style.translate = '';
      chip.style.visibility = 'hidden';
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.chip');
      chip.style.visibility = '';
      if (under && under !== chip) {
        const g = S.game;
        const a = g.players.findIndex(p => p.id === chip.dataset.id), b = g.players.findIndex(p => p.id === under.dataset.id);
        swapPlayers(a, b); haptic(10);
        toast('Ordre modifié', { action: 'Annuler', onAction: () => undo() });
      }
      return;
    }
    if (!moved && e.type === 'pointerup') openPlayerSheet(chip.dataset.id);
  };
  chip.addEventListener('pointerup', end);
  chip.addEventListener('pointercancel', end);
  chip.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPlayerSheet(chip.dataset.id); } });
  chip.addEventListener('contextmenu', e => e.preventDefault());
}

/* ---------- Tour suivant (avec animation des joueurs sautés) ---------- */
async function doNext() {
  if (animating) { skipAnimation(); return; }   // toucher pendant une animation = passer
  if (!S.game) return;
  const steps = nextTurn();
  if (!steps.length) { toast('Aucun joueur en jeu'); return; }
  await playSteps(steps);
}

/* ---------- Lecture des étapes (tour simple ou récapitulatif de manche) ---------- */
let skipping = false;
let wakers = [];
const wait = ms => new Promise(res => {
  if (skipping) return res();
  const t = setTimeout(res, ms);
  wakers.push(() => { clearTimeout(t); res(); });
});
function skipAnimation() {
  if (!animating || skipping) return;
  skipping = true;
  wakers.forEach(w => w()); wakers = [];
  haptic(8);
}
const chipAt = i => { const p = S.game.players[i]; return p ? $(`.chip[data-id="${p.id}"]`) : null; };

/**
 * replay = récapitulatif d'une manche complète :
 * le pointeur fait le tour des joueurs restants en accéléré,
 * avec un bandeau « Fin de la manche N » et le gros bouton qui devient « Passer ».
 */
async function playSteps(steps, { replay = false, undoLen = null } = {}) {
  animating = true; skipping = false; wakers = [];
  const fast = reducedMotion();
  const roundSteps = steps.filter(s => s.type === 'manche').length;
  const revSteps = steps.filter(s => s.type === 'reverse').length;
  visualDir = revSteps % 2 ? -S.game.direction : null;
  visualRound = roundSteps ? S.game.manche - roundSteps : null;
  const stage = $('#stage');
  let banner = null;
  $$('.replay').forEach(b => b.remove());
  if (replay && !fast) {
    banner = document.createElement('div');
    banner.className = 'replay';
    banner.innerHTML = `${icon('fast')}<span>Récap</span>`;
    banner.setAttribute('aria-label', 'Récapitulatif du tour');
    $('.game-head').insertBefore(banner, $('#gameMenu'));
    $('#nextLbl').innerHTML = `Passer ${icon('skip')}`;
    $('#nextBtn').classList.add('is-skip');
  }
  const pace = replay ? Math.max(220, Math.min(560, Math.round(7000 / Math.max(1, steps.length)))) : 700;
  $('#ring')?.classList.toggle('replaying', replay);

  for (const st of steps) {
    const quiet = skipping || fast;
    if (st.type === 'reverse') {
      visualDir = -(visualDir ?? S.game.direction); visualKicker = 'Changement de sens'; updateGame();
      if (!quiet) { sound.tick(); haptic(10); }
      await wait(480);
    }
    if (st.type === 'play') {
      visualActive = st.index; visualKicker = 'A joué'; updateGame();
      const chip = chipAt(st.index);
      if (chip && !quiet) { chip.classList.remove('bump'); void chip.offsetWidth; chip.classList.add('bump'); sound.tick(); haptic(5); }
      await wait(pace);
    }
    if (st.type === 'skip') {
      visualActive = st.index; visualKicker = 'Passe son tour'; updateGame();
      const chip = chipAt(st.index);
      if (chip && !quiet) {
        chip.classList.remove('skip'); void chip.offsetWidth; chip.classList.add('skip');
        fly('-1', center(chip), center($('#felt')));
        sound.skip(); haptic([30, 30, 30]);
      }
      await wait(pace + 150);
    }
    if (st.type === 'manche') {
      if (!fast) {
        sound.round(); haptic([10, 40, 10]);
        const rn = $('#roundNum');
        if (rn) { const c = center(rn); burst(c.x, c.y, ['#f3b63f', '#ffd479', '#f7eedb'], { count: replay ? 60 : 28, power: replay ? 8 : 6 }); }
      }
      visualRound = visualRound === null ? null : visualRound + 1;
      if (visualRound === S.game.manche) visualRound = null;
      updateGame();
      $('#ring')?.classList.remove('replaying');
      if (replay) await wait(450);
    }
    if (st.type === 'land') {
      visualActive = null; visualKicker = null; updateGame();
      sound.turn(); haptic(12);
      startTurnTimer();
    }
  }
  visualActive = null; visualKicker = null; visualRound = null; visualDir = null;
  animating = false; skipping = false; wakers = [];
  $('#nextBtn')?.classList.remove('is-skip');
  if ($('#nextLbl')) $('#nextLbl').innerHTML = `Tour suivant ${icon('arrowRight')}`;
  $('#ring')?.classList.remove('replaying');
  if (banner) {
    // Le bandeau reste quelques secondes avec « Annuler », sans masquer le numéro de manche
    banner.classList.add('undo');
    banner.innerHTML = `<button type="button" aria-label="Annuler tout le tour saisi">${icon('undo')}Annuler</button>`;
    banner.querySelector('button').onclick = e => {
      e.stopPropagation(); banner.remove();
      if (undoLen !== null ? undoTo(undoLen) : undo()) toast('Tour annulé');
    };
    setTimeout(() => { banner.classList.add('leave'); setTimeout(() => banner.remove(), 900); }, 4000);
  }
  renderGame();
}

/* ---------- Sablier par tour ---------- */
let turnEnd = 0, turnTick = null, alarmed = false;
function startTurnTimer() {
  clearInterval(turnTick);
  const secs = S.settings.turnTimer;
  if (!secs) { turnEnd = 0; updateTurnTimer(); return; }
  turnEnd = Date.now() + secs * 1000; alarmed = false;
  turnTick = setInterval(updateTurnTimer, 250);
  updateTurnTimer();
}
function updateTurnTimer() {
  const el = $('#feltTimer'); if (!el) return;
  if (!S.settings.turnTimer || !turnEnd) { el.hidden = true; return; }
  const left = Math.max(0, Math.ceil((turnEnd - Date.now()) / 1000));
  el.hidden = false;
  el.innerHTML = `${icon('hourglass')}<span class="num">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</span>`;
  el.classList.toggle('low', left <= 5);
  if (left === 0 && !alarmed) { alarmed = true; clearInterval(turnTick); sound.alarm(); haptic([200, 100, 200, 100, 400]); }
}

/* =========================================================
   FICHE JOUEUR
   ========================================================= */
function openPlayerSheet(id) {
  const p = player(id); if (!p) return;
  openPlayerId = id;
  const sheet = openSheet({
    title: p.name,
    body: `
      <div class="block">
        <div class="block-title">${icon('trophy')} Points</div>
        <div class="stepper">
          <button class="icon-btn" data-sc="-1" aria-label="Retirer 1 point">${icon('minus')}</button>
          <div class="val num" id="psScore"></div>
          <button class="icon-btn" data-sc="1" aria-label="Ajouter 1 point" style="background:var(--brass);color:var(--brass-ink)">${icon('plus')}</button>
        </div>
        <div class="quick">${[-10, -5, 5, 10].map(v => `<button data-sc="${v}">${v > 0 ? '+' : ''}${v}</button>`).join('')}</div>
        <form class="add-row" id="psCustom"><input class="field-input" inputmode="text" enterkeyhint="done" placeholder="Autre montant : +25, -3, +10-2" aria-label="Autre montant">
          <button class="btn btn-quiet">Ajouter</button></form>
      </div>
      <div class="block">
        <div class="block-title">${icon('ban')} Pénalité</div>
        <div class="stepper">
          <button class="icon-btn" data-pen="-1" aria-label="Retirer une pénalité">${icon('minus')}</button>
          <div class="val num" id="psPen"></div>
          <button class="icon-btn" data-pen="1" aria-label="Ajouter une pénalité" style="background:var(--cherry);color:#fff">${icon('plus')}</button>
        </div>
      </div>
      <div class="row-btns">
        <button class="btn btn-quiet" id="psJump">${icon('hand')} Faire jouer</button>
        <button class="btn btn-quiet" id="psOut"></button>
      </div>
      <div class="block">
        <div class="block-title">${icon('pencil')} Nom et couleur</div>
        <form class="add-row" id="psRename"><input class="field-input" maxlength="18" value="${esc(p.name)}" aria-label="Nom">
          <button class="btn btn-quiet">Renommer</button></form>
        <div class="swatches">${COLORS.map(c => `<button class="swatch" style="--c:${c}" data-col="${c}" aria-label="Couleur ${c}"></button>`).join('')}</div>
      </div>
      <button class="btn btn-line btn-block" id="psRemove" style="color:#ff9aa5">${icon('trash')} Retirer de la partie</button>`,
    onClose: () => { openPlayerId = null; }
  });
  sheet.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const pid = openPlayerId; if (!pid) return;
    if (b.dataset.sc) { addScore(pid, +b.dataset.sc); haptic(8); sound.tick(); }
    if (b.dataset.pen) { addPenalty(pid, +b.dataset.pen); haptic(10); }
    if (b.dataset.col) { recolorPlayer(pid, b.dataset.col); }
    if (b.id === 'psJump') { setCurrent(pid); closeSheet(); startTurnTimer(); }
    if (b.id === 'psOut') { toggleOut(pid); haptic(15); }
    if (b.id === 'psRemove') {
      if (b.dataset.confirm) { removePlayer(pid); closeSheet(); toast('Joueur retiré', { action: 'Annuler', onAction: () => undo() }); }
      else { b.dataset.confirm = '1'; b.innerHTML = `${icon('trash')} Toucher encore pour confirmer`; b.classList.add('btn-danger'); b.style.color = '#fff'; }
    }
  });
  $('#psCustom', sheet).onsubmit = e => { e.preventDefault(); const inp = e.target.querySelector('input'); const v = parseAmount(inp.value); if (v) { addScore(openPlayerId, v); inp.value = ''; haptic(8); } else inp.focus(); };
  $('#psRename', sheet).onsubmit = e => { e.preventDefault(); renamePlayer(openPlayerId, e.target.querySelector('input').value); $('.sheet-head h2').textContent = player(openPlayerId).name; };
  refreshPlayerSheet();
}
function refreshPlayerSheet() {
  const p = player(openPlayerId); if (!p) return;
  const s = $('#psScore'); if (!s) return;
  s.innerHTML = `${p.score}<small>points</small>`;
  $('#psPen').innerHTML = `${p.penalty}<small>${p.penalty > 1 ? 'tours à passer' : 'tour à passer'}</small>`;
  $('#psOut').innerHTML = p.out ? `${icon('refresh')} Remettre en jeu` : `${icon('flag')} Éliminer`;
  $$('.swatch').forEach(sw => sw.setAttribute('aria-pressed', sw.dataset.col === p.color));
}

/* =========================================================
   BILAN DE MANCHE (affiché à chaque manche complète)
   ========================================================= */
function openBilan() {
  if (animating || !S.game) return;
  const g0 = S.game;
  const start = g0.players[g0.current];
  if (!start) return;
  bilanOpen = true;
  bilan = { startId: start.id, startName: start.name, startRound: g0.manche, undoLen: S.undo.length, openedAt: Date.now(), done: false };
  const sheet = openSheet({
    title: 'Bilan du tour',
    tall: true,
    body: `<div id="bilanBody"></div>`,
    foot: `<div class="foot-stack"><p class="next-hint" id="bilanHint"></p><button class="btn btn-brass btn-xl next-btn" id="bilanGo"><span class="hold-fill"></span><span class="lbl" id="bilanGoLbl"></span></button></div>`,
    onClose: () => { bilanOpen = false; }
  });

  sheet.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const g = S.game;
    // Encadré : chaque réponse termine le tour du joueur et passe au suivant
    if (b.dataset.turn) {
      if (bilan.done) return;
      playTurn({ penalty: b.dataset.turn === 'pen', reverse: b.dataset.turn === 'rev' });
      checkLapDone(); refreshBilan();
      haptic(10); sound.turn();
      return;
    }
    if (b.dataset.undo !== undefined) {
      if (S.undo.length > bilan.undoLen && undo()) { checkLapDone(); refreshBilan(); haptic(8); toast('Dernière saisie annulée'); }
      else toast('Rien à annuler dans ce bilan');
      return;
    }
    // Ajustements par joueur (ne font pas avancer le tour)
    const row = b.closest('[data-pid]'); if (!row || !b.dataset.b) return;
    const id = row.dataset.pid;
    const act = b.dataset.b;
    if (act === 'add' || act === 'sub') {
      const inp = row.querySelector('input');
      const v = parseAmount(inp.value);
      if (v === null || v === 0) { inp.focus(); inp.classList.add('err'); setTimeout(() => inp.classList.remove('err'), 600); return; }
      addScore(id, act === 'sub' ? -v : v);
      sound.tick();
    }
    if (act === 'pen') addPenalty(id, 1);
    if (act === 'unpen') addPenalty(id, -1);
    if (act === 'rev') { reverse(id); sound.tick(); }
    if (act === 'out') toggleOut(id);
    haptic(8);
  });
  sheet.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.matches('.amount input')) return;
    e.preventDefault();
    e.target.closest('[data-pid]').querySelector('[data-b="add"]').click();
  });

  // Bouton du bas : « Tour complet » à maintenir, ou « Valider » quand le tour est bouclé
  pressable($('#bilanGo', sheet), {
    holdMs: 700,
    onTap: () => { if (bilan.done) finishBilan(); else { toast('Maintiens le bouton pour valider un tour complet'); haptic(8); } },
    onHold: () => { if (!bilan.done) { haptic([20, 40, 20]); completeLap(bilan.startId); finishBilan(); } }
  });
  refreshBilan();
}

function checkLapDone() {
  const g = S.game;
  const since = g.events.filter(e => e.ts >= bilan.openedAt);
  const played = since.some(e => e.type === 'turn');
  const startSkipped = since.some(e => e.type === 'skip' && e.playerId === bilan.startId);
  bilan.done = played && (g.players[g.current]?.id === bilan.startId || startSkipped);
}

async function finishBilan() {
  bilanOpen = false;
  closeSheet();
  const g = S.game;
  const idx = id => g.players.findIndex(p => p.id === id);
  // Le récap rejoue exactement ce qui a été saisi depuis l'ouverture du bilan
  const steps = g.events.filter(e => e.ts >= bilan.openedAt).flatMap(e => {
    if (e.type === 'turn' && idx(e.playerId) >= 0) return [{ type: 'play', index: idx(e.playerId) }];
    if (e.type === 'skip' && idx(e.playerId) >= 0) return [{ type: 'skip', index: idx(e.playerId) }];
    if (e.type === 'reverse') return [{ type: 'reverse' }];
    if (e.type === 'manche') return [{ type: 'manche' }];
    return [];
  });
  steps.push({ type: 'land', index: g.current });
  await playSteps(steps, { replay: true, undoLen: bilan.undoLen });
}

function refreshBilan() {
  const body = $('#bilanBody'); if (!body) return;
  const g = S.game;
  const evs = g.events.filter(e => e.ts >= bilan.openedAt && !['manche', 'start'].includes(e.type));
  const cur = g.players[g.current];
  const peek = peekNext();
  const dirTxt = g.direction === 1 ? 'sens horaire' : 'sens inverse';
  const card = bilan.done
    ? `<div class="turn-card done">
        <div class="tc-head">${icon('check')}<div><b>Tour complet</b><span>C'est de nouveau à ${esc(cur?.name || '')} de jouer</span></div></div>
      </div>`
    : `<div class="turn-card">
        <div class="tc-head">${cur ? miniChip(cur) : ''}<div><b>C'est à ${esc(cur?.name || '')}</b><span>Qu'a fait ${esc(cur?.name || 'ce joueur')} pendant son tour ?</span></div></div>
        <button class="btn btn-brass btn-block" data-turn="play">${icon('check')} A joué normalement</button>
        <div class="tc-actions">
          <button class="btn btn-quiet" data-turn="pen">${icon('ban')} A pris une pénalité</button>
          <button class="btn btn-quiet" data-turn="rev">${icon('reverse')} A changé le sens</button>
        </div>
        <p class="tc-next">${peek.skipped.length ? `Ensuite : ${peek.skipped.map(p => esc(p.name)).join(', ')} saute${peek.skipped.length > 1 ? 'nt' : ''} son tour, puis ` : 'Ensuite : '}${esc(peek.next?.name || '')}<span class="dir">${icon('rotate')} ${dirTxt}</span></p>
      </div>`;

  body.innerHTML = `
    ${card}
    <div class="block">
      <div class="block-title" style="justify-content:space-between">
        <span style="display:flex;align-items:center;gap:6px">${icon('list')} Déroulé du tour</span>
        <button class="mini-undo" data-undo>${icon('undo')} Annuler</button>
      </div>
      ${evs.length ? `<ol class="log timeline">${evs.map(logItem).join('')}</ol>`
        : `<p class="log muted">Réponds joueur par joueur dans l'encadré, ou maintiens « Tour complet » si tout le monde a joué normalement.</p>`}
    </div>

    <p class="section-label">Ajuster sans changer de joueur : points, pénalités, sens, éliminé</p>
    ${g.players.map(p => `
      <div class="bilan-player ${p.out ? 'is-out' : ''} ${p === cur && !bilan.done ? 'is-turn' : ''}" data-pid="${p.id}">
        ${miniChip(p)}
        <div class="who"><b>${esc(p.name)}</b>${p.out ? '<span>Éliminé</span>' : p.penalty
          ? `<button class="pen-pill" data-b="unpen" aria-label="Retirer une pénalité à ${esc(p.name)}">Passe ${p.penalty} tour${p.penalty > 1 ? 's' : ''} ${icon('x')}</button>` : '<span>En jeu</span>'}</div>
        <div class="pts num">${p.score}</div>
        <div class="bilan-actions">
          <div class="amount">
            <button data-b="sub" aria-label="Retirer les points saisis à ${esc(p.name)}">${icon('minus')}</button>
            <input inputmode="text" enterkeyhint="done" autocomplete="off" placeholder="+5, -3" aria-label="Points pour ${esc(p.name)}">
            <button data-b="add" aria-label="Ajouter les points saisis à ${esc(p.name)}">${icon('plus')}</button>
          </div>
          <button data-b="pen" class="pen" aria-label="Pénalité pour ${esc(p.name)}">${icon('ban')}</button>
          <button data-b="rev" aria-label="${esc(p.name)} a changé le sens">${icon('reverse')}</button>
          <button data-b="out" class="${p.out ? 'on' : ''}" aria-label="${p.out ? 'Remettre en jeu' : 'Éliminer'} ${esc(p.name)}">${icon('flag')}</button>
        </div>
      </div>`).join('')}`;
  const tl = $('.timeline', body); if (tl) tl.scrollTop = tl.scrollHeight;
  const go = $('#bilanGo');
  go.classList.toggle('tap', bilan.done);
  $('#bilanGoLbl').innerHTML = bilan.done ? `${icon('check')} Valider le tour` : `${icon('fast')} Tour complet`;
  $('#bilanHint').textContent = bilan.done
    ? `Retour à ${bilan.startName} : le tour est bouclé.`
    : `Maintiens : tout le monde joue normalement jusqu'au retour à ${bilan.startName}.`;
}

function logItem(e) {
  const p = e.playerId ? player(e.playerId) : null;
  const t = new Date(e.ts);
  return `<li>${p ? miniChip(p) : `<span class="mini-chip" style="--c:var(--night-4)" data-l="·"></span>`}<span>${esc(describe(e))}</span>
    <span class="when">${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}</span></li>`;
}

/* =========================================================
   JOURNAL COMPLET
   ========================================================= */
function openJournal() {
  const g = S.game; if (!g) return;
  const evs = g.events.filter(e => !['manche', 'start'].includes(e.type));
  const rounds = [...new Set(evs.map(e => e.manche))].sort((a, b) => b - a);
  openSheet({
    title: 'Journal de la partie',
    tall: true,
    body: rounds.length ? rounds.map(m => `
      <div class="block"><div class="block-title">${icon('flag')} Manche ${m}</div>
      <ul class="log">${evs.filter(e => e.manche === m).reverse().map(logItem).join('')}</ul></div>`).join('')
      : `<div class="empty"><p>Le journal se remplit tout seul : points, pénalités, tours passés, changements de sens et lancers de dés.</p></div>`
  });
}

/* =========================================================
   OPTIONS DE LA PARTIE
   ========================================================= */
function openGameMenu() {
  const timers = [[0, 'Aucun'], [30, '30 s'], [60, '1 min'], [90, '1 min 30'], [120, '2 min']];
  const sheet = openSheet({
    title: 'Options de la partie',
    body: `
      <div class="block">
        <div class="block-title">${icon('userPlus')} Ajouter un joueur</div>
        <form class="add-row" id="gmAdd"><input class="field-input" maxlength="18" placeholder="Prénom" aria-label="Prénom">
          <button class="icon-btn" style="background:var(--brass);color:var(--brass-ink)" aria-label="Ajouter">${icon('plus')}</button></form>
        <p class="screen-sub">Ensuite, maintiens un jeton et fais-le glisser sur un autre pour changer l'ordre.</p>
      </div>
      <div class="block">
        <div class="block-title">${icon('hourglass')} Sablier à chaque tour</div>
        <div class="presets">${timers.map(([v, l]) => `<button data-timer="${v}" aria-pressed="${S.settings.turnTimer === v}">${l}</button>`).join('')}</div>
      </div>
      <div class="block">
        <div class="toggle-row"><span class="txt">Sons<small>Dés, tours, jackpot</small></span>
          <button class="switch" role="switch" data-set="sound" aria-checked="${!!S.settings.sound}" aria-label="Sons"></button></div>
        <div class="toggle-row"><span class="txt">Vibrations<small>Sur Android uniquement</small></span>
          <button class="switch" role="switch" data-set="haptics" aria-checked="${!!S.settings.haptics}" aria-label="Vibrations"></button></div>
        <div class="toggle-row"><span class="txt">Mode table<small>Tablette posée au milieu : chaque nom est tourné vers son joueur</small></span>
          <button class="switch" role="switch" data-set="tableMode" aria-checked="${!!S.settings.tableMode}" aria-label="Mode table"></button></div>
        <div class="toggle-row"><span class="txt">Scores sur les jetons<small>Sinon, l'initiale du joueur</small></span>
          <button class="switch" role="switch" data-set="showScores" aria-checked="${!!S.settings.showScores}" aria-label="Scores sur les jetons"></button></div>
      </div>
      <div class="row-btns">
        <button class="btn btn-quiet" id="gmDraw">${icon('sparkles')} Qui commence ?</button>
        <button class="btn btn-quiet" id="gmNew">${icon('refresh')} Nouvelle partie</button>
      </div>`
  });
  $('#gmAdd', sheet).onsubmit = e => {
    e.preventDefault();
    const inp = e.target.querySelector('input'); const name = inp.value.trim(); if (!name) return;
    const used = new Set(S.game.players.map(p => p.color));
    addPlayerToGame(name, COLORS.find(c => !used.has(c)) || COLORS[0]);
    inp.value = ''; haptic(8); toast(`${name} rejoint la partie`);
  };
  sheet.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.timer !== undefined) {
      setSetting('turnTimer', +b.dataset.timer);
      $$('[data-timer]', sheet).forEach(x => x.setAttribute('aria-pressed', x === b));
      startTurnTimer();
    }
    if (b.dataset.set) {
      const v = !S.settings[b.dataset.set]; setSetting(b.dataset.set, v); b.setAttribute('aria-checked', v); renderGame();
    }
    if (b.id === 'gmDraw') {
      closeSheet();
      openSlot({
        players: S.game.players.filter(p => !p.out),
        cta: () => 'Valider',
        onResult: w => { makeStarter(w.id); renderGame(); }
      });
    }
    if (b.id === 'gmNew') {
      if (!b.dataset.confirm) { b.dataset.confirm = '1'; b.classList.add('btn-danger'); b.innerHTML = `${icon('check')} Confirmer`; return; }
      draft = S.game.players.map(p => ({ id: uid(), name: p.name, color: p.color }));
      closeSheet();
      endGame();
      toast('Mêmes joueurs, scores remis à zéro');
    }
  });
}
