// 문제 블록 위에 얹는 필기 캔버스. 좌표는 블록의 논리 px 로 저장되어 화면 크기가 달라도 유지된다.
const STYLE = {
  pen: { color: '#1d2a44', width: 1.8, alpha: 1 },
  hl: { color: '#ffd83d', width: 14, alpha: 0.38 },
};
const ERASE_RADIUS = 10;

function draw(ctx, stroke) {
  const st = STYLE[stroke.t], p = stroke.p;
  ctx.globalAlpha = st.alpha;
  ctx.strokeStyle = st.color;
  ctx.lineWidth = st.width;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  if (p.length === 2) ctx.lineTo(p[0] + 0.1, p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
}

function hit(stroke, x, y) {
  const p = stroke.p;
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2] ?? ax, by = p[i + 3] ?? ay;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= ERASE_RADIUS) return true;
  }
  return false;
}

/**
 * opts: getTool(), allowTouch(), onPen(), getStrokes(), setStrokes(next, prev), onTap(clientX, clientY) -> 처리했으면 true
 */
export function attachInk(box, opts) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ink';
  box.append(canvas);
  const ctx = canvas.getContext('2d');
  let live = null;

  function redraw() {
    const k = canvas.width / (box.offsetWidth || 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    opts.getStrokes().forEach((s) => draw(ctx, s));
    if (live?.stroke) draw(ctx, live.stroke);
  }

  function resize(scale) {
    const k = Math.min(3, (window.devicePixelRatio || 1) * scale);
    canvas.width = Math.round(box.offsetWidth * k);
    canvas.height = Math.round(box.offsetHeight * k);
    redraw();
  }

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    const k = box.offsetWidth / r.width;
    return [Math.round((e.clientX - r.left) * k * 10) / 10, Math.round((e.clientY - r.top) * k * 10) / 10];
  };

  function erase(x, y) {
    const prev = opts.getStrokes();
    const next = prev.filter((s) => !hit(s, x, y));
    if (next.length !== prev.length) {
      opts.setStrokes(next, live.erased ? null : live.before);
      live.erased = true;
      redraw();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') opts.onPen();
    const tool = opts.getTool();
    if (live || tool === 'hand' || e.button > 0) return;
    if (e.pointerType === 'touch' && !opts.allowTouch()) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    live = { id: e.pointerId, tool, sx: e.clientX, sy: e.clientY, at: e.timeStamp, moved: false, before: opts.getStrokes() };
    if (tool === 'erase') erase(x, y);
    else { live.stroke = { t: tool, p: [x, y] }; redraw(); }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!live || e.pointerId !== live.id) return;
    if (Math.hypot(e.clientX - live.sx, e.clientY - live.sy) > 5) live.moved = true;
    const events = e.getCoalescedEvents?.();
    for (const ev of events?.length ? events : [e]) {
      const [x, y] = point(ev);
      if (live.tool === 'erase') erase(x, y);
      else live.stroke.p.push(x, y);
    }
    if (live.stroke) redraw();
  });

  function end(e) {
    if (!live || e.pointerId !== live.id) return;
    const done = live;
    live = null;
    const tapped = e.type === 'pointerup' && !done.moved && !done.erased && e.timeStamp - done.at < 400;
    // 짧게 톡 누르면 밑에 있는 보기/답칸 선택
    if (tapped && opts.onTap(e.clientX, e.clientY)) return redraw();
    if (done.stroke && e.type === 'pointerup') opts.setStrokes([...done.before, done.stroke], done.before);
    redraw();
  }
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  // iPad: 펜슬로 쓸 때 화면이 스크롤되지 않도록
  const blockStylus = (e) => {
    if (opts.getTool() !== 'hand' && [...e.changedTouches].some((t) => t.touchType === 'stylus')) e.preventDefault();
  };
  canvas.addEventListener('touchstart', blockStylus, { passive: false });
  canvas.addEventListener('touchmove', blockStylus, { passive: false });

  return { resize, redraw };
}
