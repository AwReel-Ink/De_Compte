/* =========================================================
   BANDIT MANCHOT rétro casino : « Qui commence ? »
   Le gagnant est tiré AVANT l'animation (hasard sécurisé) ;
   le rouleau n'est que du spectacle et s'arrête dessus.
   ========================================================= */
import { randInt } from './store.js';
import { icon } from './icons.js';
import { $, esc, miniChip, haptic, sound, burst, center, reducedMotion, sleep } from './ui.js';

const ROW = 72;

export function openSlot({ players, onResult, cta = n => `Commencer avec ${n}` }) {
  if (!players || players.length < 2) return;
  const P = players.map(p => ({ id: p.id, name: p.name, color: p.color }));
  const N = P.length;
  const REP = Math.max(12, Math.ceil(240 / N));

  const layer = document.createElement('div');
  layer.className = 'slot-layer';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', 'Tirage au sort du premier joueur');
  layer.innerHTML = `
    <div class="slot-rays"></div>
    <button class="icon-btn slot-close" aria-label="Fermer">${icon('x')}</button>
    <div class="slot-machine">
      <div class="slot-sign" id="slotSign"><div class="word">JACKPOT</div><div class="sub">Qui commence ?</div></div>
      <div class="slot-body">
        <div class="bulbs" id="bulbs"></div>
        <div class="slot-window" id="slotWin">
          <div class="slot-reel" id="slotReel">${Array.from({ length: REP }, () => P.map(p => `<div class="slot-row">${miniChip(p)}<span>${esc(p.name)}</span></div>`).join('')).join('')}</div>
          <div class="slot-shade top"></div><div class="slot-shade bot"></div>
          <div class="slot-pay" id="slotPay"></div>
        </div>
        <div class="slot-tray"></div>
        <div class="lever" id="lever" role="button" tabindex="0" aria-label="Tirer le levier">
          <div class="lever-base"></div>
          <div class="lever-stick" id="stick"></div>
          <div class="lever-knob" id="knob"></div>
        </div>
      </div>
    </div>
    <div class="slot-result" id="slotResult"><p class="hint">Tire le levier vers le bas</p></div>
    <div class="slot-actions" id="slotActions">
      <button class="btn btn-brass btn-xl" id="slotPull">${icon('zap')} Tirer le levier</button>
    </div>`;
  document.body.appendChild(layer);

  const reel = $('#slotReel', layer), knob = $('#knob', layer), stick = $('#stick', layer), lever = $('#lever', layer);
  let pos = N * 2, spinning = false, done = false;
  const setY = v => { reel.style.transform = `translateY(${-(v - 1) * ROW}px)`; };
  setY(pos);

  /* Ampoules tout autour de la machine (chenillard sur 3 phases) */
  requestAnimationFrame(() => {
    const box = $('#bulbs', layer); const w = box.clientWidth, h = box.clientHeight;
    const pts = []; const step = 24;
    for (let x = 18; x <= w - 18; x += step) { pts.push([x, 0]); }
    for (let y = 18; y <= h - 18; y += step) { pts.push([w, y]); }
    for (let x = w - 18; x >= 18; x -= step) { pts.push([x, h]); }
    for (let y = h - 18; y >= 18; y -= step) { pts.push([0, y]); }
    box.innerHTML = pts.map(([x, y], i) => `<span class="bulb" style="left:${x}px;top:${y}px;animation-delay:${-(i % 3) * .4}s"></span>`).join('');
  });

  /* Levier : glisser vers le bas, ou toucher */
  const MAX = 120;
  const setLever = y => { knob.style.transform = `translateY(${y}px)`; stick.style.top = (y + 17) + 'px'; stick.style.height = Math.max(6, 144 - (y + 17)) + 'px'; };
  const springBack = () => {
    const t = 'transform .5s cubic-bezier(.34,1.56,.64,1)';
    knob.style.transition = t; stick.style.transition = 'top .5s cubic-bezier(.34,1.56,.64,1), height .5s cubic-bezier(.34,1.56,.64,1)';
    setLever(0);
  };
  setLever(0);
  let drag = false, y0 = 0, ly = 0;
  lever.addEventListener('pointerdown', e => {
    if (spinning) return;
    drag = true; y0 = e.clientY; ly = 0; lever.setPointerCapture(e.pointerId);
    knob.style.transition = stick.style.transition = 'none';
  });
  lever.addEventListener('pointermove', e => { if (!drag) return; ly = Math.max(0, Math.min(MAX, e.clientY - y0)); setLever(ly); });
  const release = () => {
    if (!drag) return; drag = false;
    const fire = ly > 70; springBack();
    if (fire) spin(); else if (ly < 6) pull(); // simple toucher = tirer
  };
  lever.addEventListener('pointerup', release);
  lever.addEventListener('pointercancel', () => { drag = false; springBack(); });
  lever.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pull(); } });

  function pull() {
    if (spinning) return;
    knob.style.transition = 'transform .2s ease-in'; stick.style.transition = 'top .2s ease-in, height .2s ease-in';
    setLever(MAX);
    setTimeout(() => { springBack(); spin(); }, 210);
  }

  async function spin() {
    if (spinning) return;
    spinning = true; done = false;
    sound.lever(); haptic(20);
    layer.classList.add('spinning');
    $('#slotSign', layer).classList.remove('win');
    $('#slotResult', layer).innerHTML = `<p class="hint">Ça tourne…</p>`;
    $('#slotActions', layer).style.visibility = 'hidden';

    const w = randInt(N);
    const start = pos;
    const target = Math.floor(start / N) * N + N * Math.max(4, Math.ceil(24 / N)) + w;
    const dist = target - start;
    const dur = reducedMotion() ? 400 : 3900;
    const t0 = performance.now();
    let lastTick = Math.round(start), lastTickAt = 0;

    await new Promise(resolve => {
      function frame(now) {
        const t = Math.min(1, (now - t0) / dur);
        const e = 1 - Math.pow(1 - t, 4);                       // ralentit fort à la fin
        const cur = start + dist * e;
        const bump = t > .86 ? Math.sin((t - .86) / .14 * Math.PI) * .18 : 0; // petit rebond final
        setY(cur + bump);
        const tick = Math.round(cur);
        if (tick !== lastTick && now - lastTickAt > 45) { lastTick = tick; lastTickAt = now; sound.tick(); haptic(3); }
        if (t < 1) requestAnimationFrame(frame); else resolve();
      }
      requestAnimationFrame(frame);
    });

    pos = N * 2 + w; setY(pos);
    layer.classList.remove('spinning');
    spinning = false; done = true;
    jackpot(P[w]);
  }

  async function jackpot(p) {
    sound.jackpot(); haptic([40, 60, 40, 60, 120]);
    $('#slotSign', layer).classList.add('win');
    const pay = $('#slotPay', layer); pay.classList.remove('flash'); void pay.offsetWidth; pay.classList.add('flash');
    const res = $('#slotResult', layer);
    res.innerHTML = `<div class="big" style="color:${p.color}">${esc(p.name)}</div><div class="small">commence la partie</div>`;
    res.firstElementChild.animate(
      [{ transform: 'scale(.2) rotate(-8deg)', opacity: 0 }, { transform: 'scale(1.3) rotate(3deg)', opacity: 1, offset: .55 }, { transform: 'scale(1) rotate(0)' }],
      { duration: reducedMotion() ? 1 : 700, easing: 'ease-out' });
    const c = center($('#slotWin', layer));
    burst(c.x, c.y, [p.color, p.color, '#ffffff', '#ffd479'], { count: 130, power: 12, coins: true });
    await sleep(350);
    const s = center($('#slotSign', layer));
    burst(s.x, s.y, ['#ffd479', '#ff6a1f', '#ffffff'], { count: 60, power: 9, coins: true });
    const actions = $('#slotActions', layer);
    actions.innerHTML = `
      <button class="btn btn-quiet btn-xl" id="slotAgain" style="flex:.7">${icon('refresh')} Relancer</button>
      <button class="btn btn-brass btn-xl" id="slotOk">${icon('check')} ${esc(cta(p.name))}</button>`;
    actions.style.visibility = '';
    $('#slotAgain', layer).onclick = () => spin();
    $('#slotOk', layer).onclick = () => { close(); onResult?.(p); };
  }

  function close() {
    document.removeEventListener('keydown', onKey);
    layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = () => layer.remove();
  }
  const onKey = e => { if (e.key === 'Escape' && !spinning) close(); };
  document.addEventListener('keydown', onKey);
  $('.slot-close', layer).onclick = () => { if (!spinning) close(); };
  $('#slotPull', layer).onclick = () => pull();
  return { close, isDone: () => done };
}
