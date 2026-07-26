/* =========================================================
   Dé_Compte 🎲  — Vanilla JS
   État centralisé + IndexedDB (dés sauvegardés)
   ========================================================= */

// ---------- ÉTAT GLOBAL ----------
const AppState = {
  players: [],          // { id, name, penalty }
  currentIndex: 0,      // joueur actif dans le cercle
  turn: 1,              // compteur de tour global
  direction: 1,         // 1 = sens horaire, -1 = anti-horaire
  history: [],          // snapshots pour l'undo
  activeDice: [],       // dés sur le plateau
  savedDice: []         // dés en mémoire (menu déroulant)
};

let uid = 1;
const genId = () => 'id' + (uid++) + Date.now().toString(36);
const $ = sel => document.querySelector(sel);
const $$ = sel => document.querySelectorAll(sel);

/* =========================================================
   INDEXEDDB — persistance des dés sauvegardés
   ========================================================= */
const DB = (() => {
  let db;
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('deCompteDB', 1);
    r.onupgradeneeded = e => e.target.result.createObjectStore('dice', { keyPath: 'id' });
    r.onsuccess = e => { db = e.target.result; res(); };
    r.onerror = e => rej(e);
  });
  const tx = (mode) => db.transaction('dice', mode).objectStore('dice');
  return {
    init: open,
    getAll: () => new Promise(res => { tx('readonly').getAll().onsuccess = e => res(e.target.result); }),
    put: (d) => new Promise(res => { tx('readwrite').put(d).onsuccess = () => res(); }),
  };
})();

/* =========================================================
   NAVIGATION ONGLETS
   ========================================================= */
$$('.tab').forEach(tab => tab.addEventListener('click', () => {
  $$('.tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
  tab.classList.add('active'); tab.setAttribute('aria-selected', 'true');
  $$('.tab-panel').forEach(p => p.classList.remove('active'));
  $('#tab-' + tab.dataset.tab).classList.add('active');
}));

/* =========================================================
   GESTION MODALES (ouverture / fermeture générique)
   ========================================================= */
const openModal = id => { $('#' + id).hidden = false; };
const closeModal = el => { el.closest('.modal-overlay').hidden = true; };
$$('[data-close]').forEach(b => b.addEventListener('click', () => closeModal(b)));
$$('.modal-overlay').forEach(ov => ov.addEventListener('click', e => { if (e.target === ov) ov.hidden = true; }));

/* =========================================================
   ONGLET 1 — JOUEURS & TOURS
   ========================================================= */

// Sauvegarde d'un instantané pour l'undo
const pushHistory = () => {
  AppState.history.push({
    players: JSON.parse(JSON.stringify(AppState.players)),
    currentIndex: AppState.currentIndex,
    turn: AppState.turn,
    direction: AppState.direction
  });
  if (AppState.history.length > 50) AppState.history.shift();
};

// Positionne les jetons sur le cercle via trigonométrie
function renderPlayers() {
  const circle = $('#playersCircle');
  const hint = $('#emptyHint');
  const n = AppState.players.length;
  hint.hidden = n > 0;
  circle.innerHTML = '';
  const radius = 42; // en % du rayon du conteneur

  AppState.players.forEach((p, i) => {
    const angle = (i / n) * 2 * Math.PI - Math.PI / 2; // départ en haut
    const x = 50 + radius * Math.cos(angle);
    const y = 50 + radius * Math.sin(angle);

    const tok = document.createElement('div');
    tok.className = 'player-token' + (i === AppState.currentIndex ? ' active-player' : '');
    tok.style.left = x + '%';
    tok.style.top = y + '%';
    tok.dataset.index = i;
    tok.innerHTML = `<span class="pname">${escapeHtml(p.name)}</span>` +
      (p.penalty > 0 ? `<span class="penalty-pill">+${p.penalty}</span>` : '');
    enableDrag(tok, i);
    circle.appendChild(tok);
  });
  $('#turnBadge').textContent = 'Tour ' + AppState.turn;
}

const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"' }[c]));

// --- Ajout de joueur ---
$('#btnAddPlayer').addEventListener('click', () => {
  $('#playerNameInput').value = '';
  openModal('modalPlayer');
  setTimeout(() => $('#playerNameInput').focus(), 100);
});
$('#confirmAddPlayer').addEventListener('click', addPlayer);
$('#playerNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') addPlayer(); });
function addPlayer() {
  const name = $('#playerNameInput').value.trim();
  if (!name) return;
  AppState.players.push({ id: genId(), name, penalty: 0 });
  renderPlayers();
  $('#modalPlayer').hidden = true;
}

/* --- TOUR SUIVANT (cœur de la logique) --- */
$('#btnNextTurn').addEventListener('click', () => nextTurn());

function nextTurn() {
  const n = AppState.players.length;
  if (n === 0) return;
  pushHistory();

  // On calcule le prochain joueur selon le sens
  let next = (AppState.currentIndex + AppState.direction + n) % n;

  // Si le prochain joueur a une pénalité → animation d'absorption + on le saute
  if (AppState.players[next].penalty > 0) {
    absorbPenalty(next);
    AppState.players[next].penalty--;
    // Détection du passage sur J1 même en sautant
    if (next === 0) AppState.turn++;
    // On avance encore d'un cran (le joueur est sauté)
    AppState.currentIndex = next;           // affiche brièvement le survol
    renderPlayers();
    setTimeout(() => {
      AppState.currentIndex = (next + AppState.direction + n) % n;
      if (AppState.currentIndex === 0) AppState.turn++;
      renderPlayers();
    }, 650);
    return;
  }

  // Passage normal : on incrémente le tour si on repasse sur J1
  if (next === 0) AppState.turn++;
  AppState.currentIndex = next;
  renderPlayers();
}

// Animation : un chiffre est "arraché" de la pastille et absorbé par le halo
function absorbPenalty(playerIndex) {
  const halo = $('#centerHalo');
  halo.classList.add('pulse');
  setTimeout(() => halo.classList.remove('pulse'), 600);

  const pill = $$('.player-token')[playerIndex]?.querySelector('.penalty-pill');
  if (!pill) return;
  const rect = pill.getBoundingClientRect();
  const haloRect = halo.getBoundingClientRect();

  const fly = document.createElement('div');
  fly.className = 'flying-num';
  fly.textContent = '-1';
  fly.style.left = rect.left + 'px';
  fly.style.top = rect.top + 'px';
  document.body.appendChild(fly);

  // Web Animations API : vol + déformation "goutte d'eau"
  fly.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(${haloRect.left + haloRect.width / 2 - rect.left}px,${haloRect.top + haloRect.height / 2 - rect.top}px) scale(.2)`, opacity: 0 }
  ], { duration: 600, easing: 'cubic-bezier(.5,-0.2,.3,1)' })
    .onfinish = () => fly.remove();
}

/* --- CHANGEMENT DE SENS --- */
$('#btnReverse').addEventListener('click', () => {
  pushHistory();
  AppState.direction *= -1;
  // Petite rotation visuelle du cercle pour marquer le changement
  const circle = $('#playersCircle');
  const cur = parseFloat(circle.dataset.rot || 0);
  const rot = cur + AppState.direction * 30;
  circle.dataset.rot = rot;
  circle.style.transform = `rotate(${rot}deg)`;
  // On contre-tourne les jetons pour garder le texte droit
  setTimeout(() => renderPlayers(), 50);
});

/* --- UNDO (retour arrière) --- */
$('#btnUndo').addEventListener('click', () => {
  if (!AppState.history.length) return;
  const prev = AppState.history.pop();
  Object.assign(AppState, prev);
  renderPlayers();
});

/* --- MODALE PÉNALITÉ --- */
$('#btnPenalty').addEventListener('click', () => {
  renderPenaltyList();
  openModal('modalPenalty');
});
function renderPenaltyList() {
  const ul = $('#penaltyList');
  ul.innerHTML = AppState.players.length ? '' : '<li>Aucun joueur.</li>';
  AppState.players.forEach((p, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHtml(p.name)}</span>
      <div class="pen-controls">
        <button data-act="minus" data-i="${i}">−</button>
        <span>+${p.penalty}</span>
        <button data-act="plus" data-i="${i}">+</button>
      </div>`;
    ul.appendChild(li);
  });
  ul.onclick = e => {
    const btn = e.target.closest('button'); if (!btn) return;
    const i = +btn.dataset.i;
    if (btn.dataset.act === 'plus') AppState.players[i].penalty++;
    else if (AppState.players[i].penalty > 0) AppState.players[i].penalty--;
    renderPenaltyList();
    renderPlayers();
  };
}

/* --- MODALE SUPPRESSION DE JOUEURS --- */
$('#btnDeletePlayer').addEventListener('click', () => {
  renderDeleteList();
  openModal('modalDelete');
});

function renderDeleteList() {
  const ul = $('#deleteList');
  ul.innerHTML = AppState.players.length ? '' : '<li>Aucun joueur.</li>';
  AppState.players.forEach((p, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHtml(p.name)}</span>
      <button class="del-btn" data-i="${i}" aria-label="Supprimer ${escapeHtml(p.name)}">🗑️</button>`;
    ul.appendChild(li);
  });
  ul.onclick = e => {
    const btn = e.target.closest('.del-btn'); if (!btn) return;
    const i = +btn.dataset.i;
    if (!confirm(`Supprimer « ${AppState.players[i].name} » ?`)) return;
    pushHistory();                 // permet d'annuler la suppression avec ↩️
    AppState.players.splice(i, 1);
    // On garde currentIndex valide après suppression
    if (AppState.currentIndex >= AppState.players.length) AppState.currentIndex = 0;
    renderDeleteList();
    renderPlayers();
    if (AppState.players.length === 0) $('#modalDelete').hidden = true;
  };
}

/* --- DRAG & DROP (réordonner via appui long) --- */
function enableDrag(el, index) {
  let holdTimer, dragging = false, startX, startY;

  el.addEventListener('pointerdown', e => {
    startX = e.clientX; startY = e.clientY;
    holdTimer = setTimeout(() => {           // appui long = activation
      dragging = true;
      el.classList.add('dragging');
      el.setPointerCapture(e.pointerId);
    }, 350);
  });

  el.addEventListener('pointermove', e => {
    if (!dragging) return;
    el.style.left = ((e.clientX / window.innerWidth) * 100) + '%';
    el.style.top = ((e.clientY / window.innerHeight) * 100) + '%';
    // On cherche le jeton le plus proche pour permuter
    const target = document.elementsFromPoint(e.clientX, e.clientY)
      .find(n => n.classList?.contains('player-token') && n !== el);
    if (target) {
      const j = +target.dataset.index;
      if (j !== index) {
        [AppState.players[index], AppState.players[j]] = [AppState.players[j], AppState.players[index]];
        index = j;
      }
    }
  });

  const end = () => {
    clearTimeout(holdTimer);
    if (dragging) { dragging = false; el.classList.remove('dragging'); renderPlayers(); }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/* =========================================================
   ONGLET 2 — MOTEUR DE DÉS
   ========================================================= */

$('#btnAddDice').addEventListener('click', () => openModal('modalDiceChoice'));

// Choix : standard
$('#chooseStandard').addEventListener('click', () => {
  $('#modalDiceChoice').hidden = true; openModal('modalStandard');
});
$('#confirmStandard').addEventListener('click', () => {
  addDie({ name: 'Dé 6', color: $('#stdColor').value, faces: [1, 2, 3, 4, 5, 6] });
  $('#modalStandard').hidden = true;
});

// Choix : personnalisé
$('#chooseCustom').addEventListener('click', () => {
  $('#modalDiceChoice').hidden = true;
  resetCustomForm();
  populateSavedSelect();
  openModal('modalCustom');
});

// Toggle chiffre / texte
let faceMode = 'number';
$$('.slider-toggle .seg').forEach(seg => seg.addEventListener('click', () => {
  $$('.slider-toggle .seg').forEach(s => s.classList.remove('active'));
  seg.classList.add('active');
  faceMode = seg.dataset.mode;
  $('#numberFields').hidden = faceMode !== 'number';
  $('#textFields').hidden = faceMode !== 'text';
  if (faceMode === 'text') buildFacesGrid();
}));

// Grille de saisie des faces texte
$('#cusFaceCount').addEventListener('input', buildFacesGrid);
function buildFacesGrid() {
  const count = Math.max(1, Math.min(30, +$('#cusFaceCount').value || 1));
  const grid = $('#facesGrid');
  const old = [...grid.querySelectorAll('input')].map(i => i.value);
  grid.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const inp = document.createElement('input');
    inp.placeholder = '?'; inp.value = old[i] || '';
    grid.appendChild(inp);
  }
}

function resetCustomForm() {
  $('#cusName').value = ''; $('#cusColor').value = '#457b9d';
  $('#cusMin').value = 1; $('#cusMax').value = 6; $('#cusStep').value = 1;
  $('#cusFaceCount').value = 6;
  $('#loadSavedSelect').value = '';
  faceMode = 'number';
  $$('.slider-toggle .seg')[0].classList.add('active');
  $$('.slider-toggle .seg')[1].classList.remove('active');
  $('#numberFields').hidden = false; $('#textFields').hidden = true;
}

// Génère la liste des faces à partir du formulaire
function buildFacesFromForm() {
  if (faceMode === 'number') {
    const min = +$('#cusMin').value, max = +$('#cusMax').value, step = Math.max(1, +$('#cusStep').value);
    const faces = [];
    for (let v = min; v <= max; v += step) faces.push(v);
    return faces.length ? faces : [min];
  }
  return [...$('#facesGrid').querySelectorAll('input')].map(i => i.value.trim() || '?');
}

// Charger un dé sauvegardé dans le formulaire
async function populateSavedSelect() {
  AppState.savedDice = await DB.getAll();
  const sel = $('#loadSavedSelect');
  sel.innerHTML = '<option value="">— Nouveau dé —</option>';
  AppState.savedDice.forEach(d => {
    const o = document.createElement('option');
    o.value = d.id; o.textContent = d.name; sel.appendChild(o);
  });
}
$('#loadSavedSelect').addEventListener('change', e => {
  const d = AppState.savedDice.find(x => x.id === e.target.value);
  if (!d) return;
  $('#cusName').value = d.name; $('#cusColor').value = d.color;
  // On repasse en mode texte pour afficher toutes les faces telles quelles
  $$('.slider-toggle .seg')[1].click();
  $('#cusFaceCount').value = d.faces.length;
  buildFacesGrid();
  [...$('#facesGrid').querySelectorAll('input')].forEach((inp, i) => inp.value = d.faces[i]);
});

// Utiliser (met sur le plateau)
$('#useCustom').addEventListener('click', () => {
  addDie({ name: $('#cusName').value.trim() || 'Dé', color: $('#cusColor').value, faces: buildFacesFromForm() });
  $('#modalCustom').hidden = true;
});

// Sauvegarder (IndexedDB, nom requis)
$('#saveCustom').addEventListener('click', async () => {
  const name = $('#cusName').value.trim();
  if (!name) { alert('Un nom est requis pour sauvegarder.'); return; }
  const die = { id: genId(), name, color: $('#cusColor').value, faces: buildFacesFromForm() };
  await DB.put(die);
  await populateSavedSelect();
  alert('Dé « ' + name + ' » sauvegardé ✅');
});

/* --- Ajout d'un dé sur le plateau + rendu selon la forme --- */
function addDie(config) {
  const die = { id: genId(), ...config, value: config.faces[0] };
  AppState.activeDice.push(die);
  renderDice();
}

function renderDice() {
  const board = $('#diceBoard');
  $('#diceEmptyHint').hidden = AppState.activeDice.length > 0;
  // On retire les dés existants (sauf le hint)
  [...board.querySelectorAll('.dice-wrapper')].forEach(w => w.remove());

  AppState.activeDice.forEach(die => {
    const wrap = document.createElement('div');
    wrap.className = 'dice-wrapper';
    wrap.dataset.id = die.id;

    const close = document.createElement('button');
    close.className = 'dice-close'; close.textContent = '×';
    close.onclick = () => { AppState.activeDice = AppState.activeDice.filter(d => d.id !== die.id); renderDice(); };

    wrap.appendChild(close);
    wrap.appendChild(buildDieElement(die));

    const name = document.createElement('div');
    name.className = 'die-name'; name.textContent = die.name; wrap.appendChild(name);

    const roll = document.createElement('button');
    roll.className = 'btn-roll'; roll.textContent = '🎲 Lancer';
    roll.onclick = () => rollDie(die.id);
    wrap.appendChild(roll);

    board.appendChild(wrap);
  });
}

// Choisit la forme selon le nombre de faces
function buildDieElement(die) {
  const n = die.faces.length;
  if (n >= 4 && n <= 6) {
    // Cube 3D
    const box = document.createElement('div');
    box.className = 'die-3d';
    box.innerHTML = `<div class="cube" data-id="${die.id}">
      ${['front', 'back', 'right', 'left', 'top', 'bottom']
        .map(f => `<div class="cube-face f-${f}" style="background:${die.color}"></div>`).join('')}
    </div>`;
    box.querySelector('.f-front').textContent = die.value;
    return box;
  }
  // Forme 2D
  const el = document.createElement('div');
  let shape = 'shape-square';
  if (n < 4) shape = 'shape-triangle';
  else if (n > 8) shape = 'shape-octagon';
  else if (n > 6) shape = 'shape-hexagon';
  el.className = 'die ' + shape;
  el.dataset.id = die.id;
  el.style.background = die.color;
  el.textContent = die.value;
  return el;
}

// Lance un dé : tire une face au hasard + animation
function rollDie(id) {
  const die = AppState.activeDice.find(d => d.id === id);
  if (!die) return;
  die.value = die.faces[Math.floor(Math.random() * die.faces.length)];

  const wrap = $(`.dice-wrapper[data-id="${id}"]`);
  const cube = wrap.querySelector('.cube');
  const flat = wrap.querySelector('.die');

  if (cube) {
    cube.classList.add('rolling');
    setTimeout(() => {
      cube.classList.remove('rolling');
      cube.querySelector('.f-front').textContent = die.value;
    }, 600);
  } else if (flat) {
    flat.classList.add('rolling');
    setTimeout(() => { flat.classList.remove('rolling'); flat.textContent = die.value; }, 500);
  }
}

// Lancer tous les dés
$('#btnRollAll').addEventListener('click', () => AppState.activeDice.forEach(d => rollDie(d.id)));

/* =========================================================
   INITIALISATION
   ========================================================= */
(async function init() {
  try { await DB.init(); AppState.savedDice = await DB.getAll(); }
  catch (e) { console.warn('IndexedDB indisponible', e); }
  renderPlayers();
})();