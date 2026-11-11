/* =========================================================
   Écran DÉS : tapis de feutre, vrais dés, total, historique,
   dés personnalisés sauvegardés en IndexedDB, secouer pour lancer.
   ========================================================= */
import { S, bus, commit, uid, randInt, log } from './store.js';
import { db } from './db.js';
import { icon } from './icons.js';
import { $, $$, esc, sleep, miniChip, haptic, sound, openSheet, closeSheet, toast, reducedMotion } from './ui.js';

const DIE_COLORS = ['#e5484d', '#5ab8ff', '#4fd6a8', '#b18cff', '#ffc94a', '#ff9f43', '#ff6fa8', '#2f2a55', '#f7eedb'];
const STANDARD = [4, 6, 8, 10, 12, 20];
let editMode = false;
let pickColor = DIE_COLORS[0];
let rolling = false;

const isLight = hex => { const n = parseInt(hex.slice(1), 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 170; };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const isStdD6 = d => d.faces.length === 6 && d.faces.every((f, i) => f === i + 1);
const label = d => d.std ? `d${d.faces.length}` : d.name;

/* ---------- Formes ---------- */
function shapeSvg(count, color) {
  const dark = 'rgba(0,0,0,.28)', lite = 'rgba(255,255,255,.22)';
  const stroke = `stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"`;
  const S = {
    3: `<polygon points="50,6 95,88 5,88" fill="${color}" ${stroke}/><polygon points="50,6 50,62 5,88" fill="${lite}"/><polygon points="50,62 95,88 5,88" fill="${dark}" opacity=".5"/>`,
    4: `<polygon points="50,6 95,88 5,88" fill="${color}" ${stroke}/><polygon points="50,6 50,62 5,88" fill="${lite}"/><polygon points="50,62 95,88 5,88" fill="${dark}" opacity=".5"/>`,
    8: `<polygon points="50,3 95,50 50,97 5,50" fill="${color}" ${stroke}/><polygon points="50,3 5,50 95,50" fill="${lite}"/><line x1="5" y1="50" x2="95" y2="50" stroke="${dark}" stroke-width="2"/>`,
    10: `<polygon points="50,3 95,45 50,97 5,45" fill="${color}" ${stroke}/><polygon points="50,3 5,45 50,62" fill="${lite}"/><polyline points="5,45 50,62 95,45" fill="none" stroke="${dark}" stroke-width="2"/><line x1="50" y1="62" x2="50" y2="97" stroke="${dark}" stroke-width="2"/>`,
    12: `<polygon points="50,4 96,38 78,94 22,94 4,38" fill="${color}" ${stroke}/><polygon points="50,24 74,42 65,72 35,72 26,42" fill="${lite}" stroke="${dark}" stroke-width="1.5"/>`,
    20: `<polygon points="50,3 93,27 93,73 50,97 7,73 7,27" fill="${color}" ${stroke}/><polygon points="50,24 78,72 22,72" fill="${lite}" stroke="${dark}" stroke-width="1.5"/><path d="M50 3 50 24M93 27 78 72M7 27 22 72M93 73 78 72M7 73 22 72M50 97 22 72M50 97 78 72M7 27 50 24M93 27 50 24" stroke="${dark}" stroke-width="1.2"/>`,
    2: `<circle cx="50" cy="50" r="45" fill="${color}" ${stroke}/><circle cx="50" cy="50" r="33" fill="none" stroke="${lite}" stroke-width="3"/>`,
    sq: `<rect x="6" y="6" width="88" height="88" rx="18" fill="${color}" ${stroke}/><rect x="14" y="12" width="72" height="30" rx="12" fill="${lite}"/>`
  };
  const key = count === 4 || count === 3 ? 4 : S[count] ? count : 'sq';
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${S[key]}</svg>`;
}

const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
// Rotation du cube pour amener la face k (0..5) devant
const BASE = [[0, 0], [-90, 0], [0, -90], [0, 90], [90, 0], [0, 180]];

function dieHtml(d) {
  const val = d.faces[d.vi ?? 0];
  const light = isLight(d.color);
  if (d.faces.length === 6) {
    const pips = isStdD6(d);
    return `<div class="die3d ${light ? 'light' : ''}" style="--c:${d.color}" data-die="${d.id}" role="button" tabindex="0" aria-label="${esc(label(d))}, ${esc(val)}">
      <div class="tilt"><div class="cube" style="transform:rotateX(${d.rx || 0}deg) rotateY(${d.ry || 0}deg)">
        ${d.faces.map((f, k) => `<div class="face f${k + 1} ${pips ? '' : 'txt'}">${pips
          ? Array.from({ length: 9 }, (_, i) => PIPS[f].includes(i) ? `<span class="pip"${light ? ' style="background:#2a1a33"' : ''}></span>` : '<span></span>').join('')
          : `<span${light ? ' style="color:#2a1a33;text-shadow:none"' : ''}>${esc(f)}</span>`}</div>`).join('')}
      </div></div></div>`;
  }
  const long = String(val).length > 3;
  return `<div class="dieflat d${d.faces.length} ${long ? 'long' : ''}" style="--c:${d.color}" data-die="${d.id}" role="button" tabindex="0" aria-label="${esc(label(d))}, ${esc(val)}">
    ${shapeSvg(d.faces.length, d.color)}<span class="val"${light ? ' style="color:#2a1a33;text-shadow:none"' : ''}>${esc(val)}</span></div>`;
}

/* ---------- Rendu de l'écran ---------- */
export function renderDice() {
  const el = $('#screen-dice');
  const t = S.tray;
  el.className = 'screen';
  el.innerHTML = `
    <header class="screen-head">
      <h1 class="screen-title">Dés</h1>
      <div style="display:flex;gap:8px">
        <button class="icon-btn" id="shakeBtn" aria-pressed="${!!S.settings.shake}" aria-label="Secouer le téléphone pour lancer" style="${S.settings.shake ? 'background:var(--mint);color:#053326' : ''}">${icon('vibrate')}</button>
        ${t.dice.length ? `<button class="icon-btn" id="editBtn" aria-pressed="${editMode}" aria-label="Retirer des dés" style="${editMode ? 'background:var(--cherry);color:#fff' : ''}">${icon(editMode ? 'check' : 'trash')}</button>` : ''}
      </div>
    </header>
    <div class="tray" id="tray">
      ${t.dice.length ? `<div class="tray-dice" id="trayDice">${t.dice.map(d => `
        <div class="die-slot" data-slot="${d.id}">
          ${editMode ? `<button class="die-remove" data-remove="${d.id}" aria-label="Retirer ${esc(label(d))}">${icon('x')}</button>` : ''}
          ${dieHtml(d)}
          <span class="die-name">${esc(label(d))}</span>
        </div>`).join('')}</div>`
      : `<div class="tray-empty">${shapeSvg(20, '#4fd6a8').replace('<svg', '<svg style="width:72px;height:72px;opacity:.8"')}
          <p>Le tapis est vide. Ajoute des dés avec le bouton +, puis touche un dé pour le lancer seul.</p></div>`}
    </div>
    <div class="dice-summary">
      <div class="total-box" id="totalBox">${totalHtml()}</div>
    </div>
    <div class="history" id="history">${t.history.slice(0, 15).map(h => `
      <span class="hist">${h.by ? miniChip({ name: h.byName, color: h.byColor }) : `<span class="mini-chip" style="--c:var(--night-4)" data-l=""></span>`}${esc(h.label)} <b>${esc(h.result)}</b></span>`).join('')}</div>
    <div class="dice-actions">
      <button class="icon-btn" id="addDie" aria-label="Ajouter un dé" style="width:64px;height:64px;border-radius:22px">${icon('plus')}</button>
      <button class="btn btn-brass btn-xl" id="rollAll" ${t.dice.length ? '' : 'disabled style="opacity:.45"'}>${icon('dice')} ${t.dice.length > 1 ? 'Tout lancer' : 'Lancer'}</button>
    </div>`;

  $('#addDie', el).onclick = openAddSheet;
  $('#rollAll', el).onclick = () => rollAll();
  $('#editBtn', el)?.addEventListener('click', () => { editMode = !editMode; renderDice(); });
  $('#shakeBtn', el).onclick = toggleShake;
  el.querySelector('#trayDice')?.addEventListener('click', e => {
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      t.dice = t.dice.filter(d => d.id !== rm.dataset.remove);
      if (!t.dice.length) editMode = false;
      commit('tray', ['tray']); renderDice(); haptic(8); return;
    }
    const die = e.target.closest('[data-die]');
    if (die && !editMode) rollAll([die.dataset.die]);
  });
  el.querySelector('#trayDice')?.addEventListener('keydown', e => {
    const die = e.target.closest('[data-die]');
    if (die && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); rollAll([die.dataset.die]); }
  });
}

function totalHtml() {
  const last = S.tray.last;
  if (!last) return `<div class="lbl">Total</div><div class="tot num">–</div>`;
  return `<div class="lbl">${last.numeric ? 'Total' : 'Résultat'}</div>
    <div class="tot num" id="tot">${esc(last.result)}</div>
    ${last.parts.length > 1 ? `<div class="detail">${esc(last.parts.join(last.numeric ? ' + ' : ', '))}</div>` : ''}`;
}

/* ---------- Lancer ---------- */
export async function rollAll(ids) {
  const t = S.tray;
  if (rolling || !t.dice.length) return;
  rolling = true;
  const dice = ids ? t.dice.filter(d => ids.includes(d.id)) : t.dice;
  sound.dice(dice.length); haptic([15, 30, 15, 30, 25]);
  const fast = reducedMotion();

  dice.forEach((d, i) => {
    d.vi = randInt(d.faces.length);
    const node = $(`[data-die="${d.id}"]`);
    if (!node) return;
    if (d.faces.length === 6) {
      const [bx, by] = BASE[d.vi];
      const kx = Math.ceil((d.rx || 0) / 360) + 1 + randInt(2);
      const ky = Math.ceil((d.ry || 0) / 360) + 1 + randInt(2);
      d.rx = bx + 360 * kx; d.ry = by + 360 * ky;
      setTimeout(() => {
        node.classList.remove('hop'); void node.offsetWidth; node.classList.add('hop');
        $('.cube', node).style.transform = `rotateX(${d.rx}deg) rotateY(${d.ry}deg)`;
      }, i * 70);
    } else {
      const v = $('.val', node);
      setTimeout(() => {
        node.classList.remove('rolling', 'landed'); void node.offsetWidth; node.classList.add('rolling');
        let k = 0;
        const scr = setInterval(() => { v.textContent = d.faces[randInt(d.faces.length)]; if (++k > 9) { clearInterval(scr); v.textContent = d.faces[d.vi]; node.classList.remove('rolling'); node.classList.add('landed'); } }, fast ? 1 : 70);
      }, i * 70);
    }
  });

  await sleep(fast ? 50 : 1150 + dice.length * 70);

  // Résultat : on additionne si toutes les faces sont des nombres
  const vals = dice.map(d => d.faces[d.vi]);
  const numeric = vals.every(v => typeof v === 'number' || (/^-?\d+$/.test(String(v))));
  const result = numeric ? vals.reduce((a, b) => a + Number(b), 0) : vals.join(', ');
  const groups = {};
  dice.forEach(d => { const l = label(d); groups[l] = (groups[l] || 0) + 1; });
  const lbl = Object.entries(groups).map(([l, c]) => (c > 1 && /^d\d+$/.test(l) ? c + l : (c > 1 ? `${c}× ${l}` : l))).join(' + ');
  const g = S.game; const ap = g?.players[g.current];
  t.last = { result: String(result), numeric, parts: vals.map(String) };
  t.history.unshift({ id: uid(), ts: Date.now(), label: lbl, result: String(result), by: ap?.id || null, byName: ap?.name || '', byColor: ap?.color || '' });
  t.history = t.history.slice(0, 30);
  if (g && ap) { log('roll', ap.id, String(result), { extra: { label: lbl } }); commit('roll', ['game', 'tray']); }
  else commit('tray', ['tray']);

  rolling = false;
  if (S.screen === 'dice') {
    renderDice();
    const tot = $('#tot'); tot?.classList.add('pop');
  }
  haptic(20);
}

/* ---------- Secouer pour lancer ---------- */
let lastShake = 0;
function onMotion(e) {
  if (S.screen !== 'dice' || !S.settings.shake) return;
  const a = e.acceleration?.x != null ? e.acceleration : null;
  const g = e.accelerationIncludingGravity;
  const mag = a ? Math.hypot(a.x, a.y, a.z) : g ? Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81) : 0;
  if (mag > 14 && Date.now() - lastShake > 1500) { lastShake = Date.now(); rollAll(); }
}
async function toggleShake() {
  const on = !S.settings.shake;
  if (on && typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
    try { if (await DeviceMotionEvent.requestPermission() !== 'granted') { toast('Autorisation des mouvements refusée'); return; } }
    catch { toast('Impossible d\'accéder aux mouvements du téléphone'); return; }
  }
  if (on && typeof DeviceMotionEvent === 'undefined') { toast('Ce téléphone ne détecte pas les secousses'); return; }
  S.settings.shake = on; commit('settings', ['settings']);
  toast(on ? 'Secoue le téléphone pour lancer les dés' : 'Secousses désactivées');
  renderDice();
}
window.addEventListener('devicemotion', onMotion);

/* ---------- Ajouter un dé ---------- */
function addToTray(cfg) {
  // Un dé neuf montre sa plus grande face (le 6 pour un d6)
  const vi = cfg.faces.length - 1;
  const [rx, ry] = cfg.faces.length === 6 ? BASE[5] : [0, 0];
  S.tray.dice.push({ id: uid(), name: cfg.name, color: cfg.color, faces: cfg.faces, std: !!cfg.std, vi, rx, ry });
  commit('tray', ['tray']);
}

function openAddSheet() {
  let mode = 'number';
  const sheet = openSheet({
    title: 'Ajouter un dé',
    tall: true,
    body: `
      <div class="block">
        <div class="block-title">${icon('dice')} Dés classiques</div>
        <div class="die-picker">${STANDARD.map(n => `<button class="die-pick" data-std="${n}">${shapeSvg(n === 6 ? 'sq' : n, pickColor)}d${n}</button>`).join('')}</div>
        <div class="swatches" id="dieColors">${DIE_COLORS.map(c => `<button class="swatch" style="--c:${c}" data-c="${c}" aria-pressed="${c === pickColor}" aria-label="Couleur ${c}"></button>`).join('')}</div>
      </div>
      <div class="block">
        <div class="block-title">${icon('sparkles')} Dé personnalisé</div>
        <input class="field-input" id="cName" maxlength="24" placeholder="Nom, ex. Dé poisson">
        <div class="seg" id="cMode"><button data-m="number" aria-pressed="true">Chiffres</button><button data-m="text" aria-pressed="false">Faces libres</button></div>
        <div id="cNumber" class="form-grid">
          <label>De<input class="field-input" type="number" inputmode="numeric" id="cMin" value="1"></label>
          <label>À<input class="field-input" type="number" inputmode="numeric" id="cMax" value="6"></label>
          <label>Par pas de<input class="field-input" type="number" inputmode="numeric" id="cStep" value="1" min="1"></label>
        </div>
        <div id="cText" hidden>
          <label class="section-label" style="display:flex;align-items:center;gap:10px">Nombre de faces
            <input class="field-input" type="number" inputmode="numeric" id="cCount" value="6" min="2" max="20" style="max-width:90px;text-align:center"></label>
          <div class="faces-grid" id="cFaces" style="margin-top:10px"></div>
        </div>
        <p class="screen-sub" id="cPreview"></p>
        <div class="row-btns">
          <button class="btn btn-quiet" id="cSave">${icon('save')} Sauvegarder</button>
          <button class="btn btn-brass" id="cUse">${icon('plus')} Sur le tapis</button>
        </div>
      </div>
      <div class="block" id="savedBlock"></div>`
  });

  const facesFromForm = () => {
    if (mode === 'number') {
      const min = parseInt($('#cMin').value, 10) || 0, max = parseInt($('#cMax').value, 10) || 0, step = Math.max(1, parseInt($('#cStep').value, 10) || 1);
      const f = []; for (let v = Math.min(min, max); v <= Math.max(min, max) && f.length < 100; v += step) f.push(v);
      return f.length ? f : [min];
    }
    return $$('#cFaces input').map(i => i.value.trim() || '?');
  };
  const preview = () => { const f = facesFromForm(); $('#cPreview').textContent = `${f.length} faces : ${f.slice(0, 20).join(', ')}${f.length > 20 ? '…' : ''}`; };
  const buildFaces = () => {
    const n = Math.max(2, Math.min(20, parseInt($('#cCount').value, 10) || 2));
    const old = $$('#cFaces input').map(i => i.value);
    $('#cFaces').innerHTML = Array.from({ length: n }, (_, i) => `<input class="field-input" maxlength="8" placeholder="${i + 1}" value="${esc(old[i] || '')}" aria-label="Face ${i + 1}">`).join('');
    preview();
  };
  const setMode = m => {
    mode = m;
    $$('#cMode button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
    $('#cNumber').hidden = m !== 'number'; $('#cText').hidden = m !== 'text';
    if (m === 'text' && !$$('#cFaces input').length) buildFaces();
    preview();
  };
  const renderSaved = () => {
    const b = $('#savedBlock');
    b.innerHTML = `<div class="block-title">${icon('save')} Mes dés sauvegardés</div>
      ${S.savedDice.length ? `<ul class="saved-list">${S.savedDice.map(d => `
        <li data-id="${esc(d.id)}"><span class="dot" style="--c:${d.color}"></span>
          <span class="nm">${esc(d.name)}<small>${esc(d.faces.join(', '))}</small></span>
          <button class="icon-btn sm ghost" data-edit aria-label="Modifier ${esc(d.name)}">${icon('pencil')}</button>
          <button class="icon-btn sm ghost" data-del aria-label="Supprimer ${esc(d.name)}" style="color:#ff9aa5">${icon('trash')}</button>
          <button class="icon-btn sm" data-use aria-label="Mettre ${esc(d.name)} sur le tapis" style="background:var(--brass);color:var(--brass-ink)">${icon('plus')}</button>
        </li>`).join('')}</ul>` : `<p class="screen-sub">Donne un nom à ton dé puis touche Sauvegarder pour le retrouver ici.</p>`}`;
  };

  sheet.addEventListener('input', e => { if (e.target.id === 'cCount') buildFaces(); else if (e.target.closest('#cNumber, #cFaces')) preview(); });
  sheet.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.std) {
      const n = +b.dataset.std;
      addToTray({ name: `d${n}`, color: pickColor, faces: range(1, n), std: true });
      haptic(10); toast(`d${n} ajouté au tapis`); renderDice(); return;
    }
    if (b.dataset.c) {
      pickColor = b.dataset.c;
      $$('#dieColors .swatch').forEach(s => s.setAttribute('aria-pressed', s === b));
      $$('.die-pick').forEach(p => { p.querySelector('svg').outerHTML = shapeSvg(+p.dataset.std === 6 ? 'sq' : +p.dataset.std, pickColor); });
      return;
    }
    if (b.dataset.m) { setMode(b.dataset.m); return; }
    if (b.id === 'cUse') {
      const name = $('#cName').value.trim() || 'Dé perso';
      addToTray({ name, color: pickColor, faces: facesFromForm() });
      closeSheet(); renderDice(); haptic(10); return;
    }
    if (b.id === 'cSave') {
      const name = $('#cName').value.trim();
      if (!name) { $('#cName').focus(); toast('Donne un nom au dé pour le sauvegarder'); return; }
      // Même nom = mise à jour (plus de doublons)
      const existing = S.savedDice.find(d => d.name.toLowerCase() === name.toLowerCase());
      const rec = { id: existing?.id || uid(), name, color: pickColor, faces: facesFromForm(), mode };
      await db.put('dice', rec);
      if (existing) Object.assign(existing, rec); else S.savedDice.push(rec);
      S.savedDice.sort((a, c) => a.name.localeCompare(c.name));
      renderSaved(); haptic(10); toast(existing ? `${name} mis à jour` : `${name} sauvegardé`); return;
    }
    const li = b.closest('li[data-id]');
    if (li) {
      const d = S.savedDice.find(x => x.id === li.dataset.id); if (!d) return;
      if (b.hasAttribute('data-use')) { addToTray({ name: d.name, color: d.color, faces: d.faces }); haptic(10); toast(`${d.name} ajouté au tapis`); renderDice(); }
      if (b.hasAttribute('data-edit')) {
        $('#cName').value = d.name; pickColor = d.color;
        $$('#dieColors .swatch').forEach(s => s.setAttribute('aria-pressed', s.dataset.c === d.color));
        const numeric = d.faces.every(f => typeof f === 'number');
        const step = d.faces.length > 1 ? d.faces[1] - d.faces[0] : 1;
        const regular = numeric && d.faces.every((f, i) => f === d.faces[0] + i * step) && step > 0;
        if (regular) { setMode('number'); $('#cMin').value = d.faces[0]; $('#cMax').value = d.faces.at(-1); $('#cStep').value = step; }
        else { $('#cCount').value = d.faces.length; $('#cFaces').innerHTML = ''; setMode('text'); $$('#cFaces input').forEach((inp, i) => inp.value = d.faces[i] ?? ''); }
        preview();
        $('#cName').scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (b.hasAttribute('data-del')) {
        if (!b.dataset.confirm) { b.dataset.confirm = '1'; b.style.background = 'var(--cherry)'; b.style.color = '#fff'; b.setAttribute('aria-label', 'Confirmer la suppression'); return; }
        await db.del('dice', d.id);
        S.savedDice = S.savedDice.filter(x => x.id !== d.id);
        renderSaved(); toast(`${d.name} supprimé`);
      }
    }
  });
  setMode('number');
  renderSaved();
}
