/**
 * Hover and tap effects borrowed from the client site.
 * Arrow relay, square fill, lift and tilt and the brackets are CSS in rd.css.
 * This file adds the cursor ring and the tracing line, and only on a real mouse.
 */
const fine = () => typeof matchMedia !== 'undefined' && matchMedia('(hover:hover) and (pointer:fine)').matches;
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches;
const NS = 'http://www.w3.org/2000/svg';

function trace(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('button.alt:not([data-trc]),button.off:not([data-trc])').forEach((b) => {
    b.setAttribute('data-trc', '1');
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'trc'); s.setAttribute('aria-hidden', 'true');
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', '1'); r.setAttribute('y', '1'); r.setAttribute('rx', '24'); r.setAttribute('pathLength', '1');
    r.setAttribute('width', 'calc(100% - 2px)'); r.setAttribute('height', 'calc(100% - 2px)');
    r.style.width = 'calc(100% - 2px)'; r.style.height = 'calc(100% - 2px)';
    s.appendChild(r); b.appendChild(s);
  });
}

export function startEffects(): void {
  if (typeof document === 'undefined' || calm()) return;
  let pending = 0;
  const mo = new MutationObserver(() => { if (pending) return; pending = requestAnimationFrame(() => { pending = 0; const r = document.getElementById('rd'); if (r) trace(r); }); });
  mo.observe(document.body, { childList: true, subtree: true });
  if (!fine()) return;

  const ring = document.createElement('div');
  ring.id = 'cring'; ring.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ring);
  let x = 0, y = 0, rx = 0, ry = 0, on = false;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    x = e.clientX; y = e.clientY;
    if (!on) { on = true; rx = x; ry = y; ring.classList.add('show'); }
    const t = e.target as HTMLElement | null;
    ring.classList.toggle('hot', !!t?.closest?.('button,a,[role=button],.lrow,summary,label'));
    ring.classList.toggle('txt', !!t?.closest?.('input,textarea'));
  }, { passive: true });
  document.addEventListener('pointerleave', () => { on = false; ring.classList.remove('show'); });
  // Lift and tilt: cards lean toward the mouse
  let t: HTMLElement | null = null;
  const off = () => { if (t) { t.style.transform = ''; t.classList.remove('tl3'); t = null; } };
  addEventListener('pointermove', (e) => {
    const c = e.pointerType === 'mouse' ? (e.target as HTMLElement | null)?.closest?.<HTMLElement>('.wc,.kpi') ?? null : null;
    if (c !== t) off();
    if (!c) return;
    t = c;
    const b = c.getBoundingClientRect(), px = (e.clientX - b.left) / b.width - 0.5, py = (e.clientY - b.top) / b.height - 0.5;
    c.classList.add('tl3');
    c.style.transform = `perspective(900px) translateY(-4px) rotateX(${(-py * 4).toFixed(2)}deg) rotateY(${(px * 5).toFixed(2)}deg)`;
  }, { passive: true });
  const loop = () => { rx += (x - rx) * 0.22; ry += (y - ry) * 0.22; ring.style.transform = `translate(${rx.toFixed(1)}px,${ry.toFixed(1)}px)`; requestAnimationFrame(loop); };
  loop();
}
