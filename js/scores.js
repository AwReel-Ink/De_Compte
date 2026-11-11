/* =========================================================
   Écran SCORES : classement en direct + détail par manche
   ========================================================= */
import { S, bus, addScore } from './store.js';
import { icon } from './icons.js';
import { $, $$, esc, miniChip, haptic, sound } from './ui.js';

let frozen = null;
/** À appeler quand on arrive sur l'écran : reclasse les joueurs. */
export function resortScores() { frozen = null; }

export function renderScores() {
  const el = $('#screen-scores');
  el.className = 'screen scroll';
  const g = S.game;
  if (!g || !g.players.length) {
    el.innerHTML = `
      <header class="screen-head"><h1 class="screen-title">Scores</h1></header>
      <div class="empty"><div class="chip-stack">${['#f3b63f', '#4fd6a8', '#5ab8ff'].map(c => `<span class="mini-chip" style="--c:${c}" data-l=""></span>`).join('')}</div>
        <h2>Pas encore de partie</h2><p>Lance une partie depuis l'onglet Partie : les scores s'afficheront ici.</p></div>`;
    return;
  }
  const sorted = [...g.players].sort((a, b) => b.score - a.score);
  // L'ordre d'affichage reste figé tant qu'on touche aux points :
  // une ligne ne doit pas changer de place sous le doigt.
  const ids = g.players.map(p => p.id).sort().join();
  if (!frozen || frozen.ids !== ids) frozen = { ids, order: sorted.map(p => p.id) };
  const ranked = frozen.order.map(id => g.players.find(p => p.id === id));
  const top = sorted[0]?.score;
  // Rang « olympique » : deux ex æquo partagent la même place
  const rankOf = p => 1 + g.players.filter(o => o.score > p.score).length;
  const ranks = ranked.map(rankOf);

  // Points gagnés par manche et par joueur
  const rounds = Array.from({ length: g.manche }, (_, i) => i + 1);
  const perRound = {};
  g.events.filter(e => e.type === 'score').forEach(e => {
    perRound[e.manche] ??= {};
    perRound[e.manche][e.playerId] = (perRound[e.manche][e.playerId] || 0) + e.value;
  });

  el.innerHTML = `
    <header class="screen-head"><div><h1 class="screen-title">Scores</h1>
      <p class="screen-sub">Manche ${g.manche}${top !== undefined && sorted.filter(p => p.score === top).length === 1 && top !== 0 ? `, ${esc(sorted[0].name)} mène` : ''}</p></div>
      <button class="icon-btn" id="resort" aria-label="Reclasser">${icon('refresh')}</button></header>
    <div class="scores">
      ${ranked.map((p, i) => `
        <div class="rank-row ${ranks[i] === 1 && top !== 0 ? 'lead' : ''}" data-pid="${p.id}" style="${p.out ? 'opacity:.5' : ''}">
          <span class="rk">${ranks[i] === 1 && top !== 0 ? icon('crown') : ranks[i]}</span>
          ${miniChip(p)}
          <span class="nm">${esc(p.name)}</span>
          <span class="sc num">${p.score}</span>
          <span class="pm">
            <button class="icon-btn" data-d="-1" aria-label="${esc(p.name)} moins 1">${icon('minus')}</button>
            <button class="icon-btn" data-d="1" aria-label="${esc(p.name)} plus 1" style="background:var(--brass);color:var(--brass-ink)">${icon('plus')}</button>
          </span>
        </div>`).join('')}
      <p class="section-label">Points marqués à chaque manche</p>
      <div class="round-table-wrap">
        <table class="round-table">
          <thead><tr><th>Manche</th>${g.players.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead>
          <tbody>${rounds.slice().reverse().map(m => `<tr><td>${m}</td>${g.players.map(p => {
            const v = perRound[m]?.[p.id] || 0;
            return `<td class="${v ? '' : 'zero'}">${v > 0 ? '+' + v : v || '·'}</td>`;
          }).join('')}</tr>`).join('')}</tbody>
          <tfoot><tr><td>Total</td>${g.players.map(p => `<td>${p.score}</td>`).join('')}</tr></tfoot>
        </table>
      </div>
    </div>`;

  $$('.rank-row', el).forEach(row => row.onclick = e => {
    const b = e.target.closest('button[data-d]'); if (!b) return;
    addScore(row.dataset.pid, +b.dataset.d); haptic(8); sound.tick();
  });
  $('#resort', el).onclick = () => { frozen = null; renderScores(); haptic(8); };
}

bus.on((type) => { if (type === 'change' && S.screen === 'scores') renderScores(); });
