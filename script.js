/* =====================================================================
   CONFIG — change asset paths and tuning here
   ===================================================================== */
const CONFIG = {
  assets: {
    character:  'assets/images/bed.png',
    mosquito:   'assets/images/mosquito.svg',
    shotgun:    'assets/images/shotgun.png',
    sndMosquito:'assets/audio/audio-a-mosquito.mp3',
    sndShot:    'assets/audio/audio-b-shotgun.mp3',
    sndHit:     'assets/audio/audio-c-hit.mp3'
  },
  character: {
    widthRatio: 0.62,   // of screen width
    maxWidth: 380,      // px
    left: 0,            // px from left edge
    bottom: 12,         // px from bottom edge
    // Where the character holds the gun, as a fraction of the character image (0–1)
    pivot: { x: 0.60, y: 0.42 }
  },
  shotgun: {
    widthRatio: 0.62,       // of character width
    // Grip point on shotgun.png (fraction 0–1). This is the rotation pivot.
    grip:   { x: 0.30, y: 0.55 },
    // Barrel tip on shotgun.png (fraction 0–1). Muzzle flash and tracer start here.
    barrel: { x: 1.00, y: 0.45 },
    startAngleDeg: -35,     // resting aim (up-right)
    turnSpeed: 18,          // higher = snappier follow
    cooldownMs: 350,
    recoilPx: 14
  },
  mosquito: {
    faces: 'left',          // direction mosquito.svg faces: 'left' or 'right'
    sizeRatio: 0.20, minSize: 70, maxSize: 112,
    hitRadiusRatio: 0.48,   // of mosquito size
    speedMin: 70, speedMax: 210,   // px/s at 400px wide (scales with screen)
    respawnMs: 900
  },
  // Mosquito flight follows the playback time of audio-a-mosquito.mp3.
  // One audio loop = one full flight path. Each keyframe is a position on screen
  // (x: 0 = left edge, 1 = right edge; y: 0 = top of flight zone, 1 = bottom).
  // Time a keyframe by seconds { t: 2.5, ... } or by fraction of the audio { p: 0.3, ... }.
  // The path loops smoothly, so the last keyframe should lead back toward the first.
  audioSync: {
    enabled: true,
    fallbackSeconds: 1.872,  // real length of audio-a-mosquito.mp3 (used until it loads)
    jitter: 0.06,            // path changes slightly on every audio loop so swoops aren't identical
    distanceVolume: false,   // the mp3 already swells (quiet → loudest at 0.5s → quiet), so use it as-is
    // Loudness of your file: starts quiet, PEAKS at ~0.5s, fades by ~1.5s.
    // So the mosquito is farthest at 0:00, CLOSEST to the player at 0.5s, then flies away.
    keyframes: [
      { t: 0.00, x: 0.78, y: 0.25 },   // far, quiet
      { t: 0.25, x: 0.60, y: 0.42 },   // approaching
      { t: 0.50, x: 0.38, y: 0.62 },   // closest to player, loudest
      { t: 0.85, x: 0.22, y: 0.40 },   // passing by
      { t: 1.25, x: 0.48, y: 0.22 },   // moving away
      { t: 1.55, x: 0.68, y: 0.16 }    // far, quiet → loops back to 0:00
    ]
  },
  audio: { mosquitoMaxVol: 0.9, mosquitoMinVol: 0.05, shotVol: 0.9, hitVol: 1 }
};

/* =====================================================================
   Setup
   ===================================================================== */
const $ = id => document.getElementById(id);
const A = CONFIG.assets, C = CONFIG.character, S = CONFIG.shotgun, M = CONFIG.mosquito;
const world = $('world'), charEl = $('char'), gunEl = $('gun'), mqEl = $('mq'), mqImg = $('mqImg');
const canvas = $('fx'), ctx = canvas.getContext('2d');
const killsEl = $('kills'), overlay = $('overlay'), stage = $('stage');

charEl.src = A.character; gunEl.src = A.shotgun; mqImg.src = A.mosquito;

const sndLoop = new Audio(A.sndMosquito); sndLoop.loop = true; sndLoop.volume = 0; sndLoop.preload = 'auto';
const sndShot = new Audio(A.sndShot); sndShot.preload = 'auto';
const sndHit  = new Audio(A.sndHit);  sndHit.preload = 'auto';
const play = (base, vol) => { const s = base.cloneNode(); s.volume = vol; s.play().catch(()=>{}); };

let W = 0, H = 0, dpr = 1, DIAG = 0;
let sgW = 0, sgH = 0, mqSize = 80, scale = 1;
const pivot = { x: 0, y: 0 };

let started = false, paused = false;
let kills = 0;
let aim = { x: 0, y: 0 };
let targetAngle = S.startAngleDeg * Math.PI / 180, curAngle = targetAngle;
let recoil = 0, shake = 0, lastShot = -1e9;
let respawnTimer = null;
const fx = [];

const mq = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, dir: -1, speed: 100, next: 0, phase: 0, alive: false, vol: 0 };

/* =====================================================================
   Layout
   ===================================================================== */
function layout() {
  W = innerWidth; H = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2); DIAG = Math.hypot(W, H);
  scale = Math.min(W, 520) / 400;
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cw = Math.min(W * C.widthRatio, C.maxWidth);
  charEl.style.width = cw + 'px';
  charEl.style.left = C.left + 'px';
  charEl.style.bottom = C.bottom + 'px';
  pivot.x = charEl.offsetLeft + charEl.offsetWidth * C.pivot.x;
  pivot.y = charEl.offsetTop + charEl.offsetHeight * C.pivot.y;

  sgW = cw * S.widthRatio;
  gunEl.style.width = sgW + 'px';
  sgH = gunEl.offsetHeight || sgW * 0.3;
  gunEl.style.left = (pivot.x - S.grip.x * sgW) + 'px';
  gunEl.style.top  = (pivot.y - S.grip.y * sgH) + 'px';
  gunEl.style.transformOrigin = (S.grip.x * 100) + '% ' + (S.grip.y * 100) + '%';

  mqSize = Math.max(M.minSize, Math.min(M.maxSize, W * M.sizeRatio));
  mqEl.style.width = mqEl.style.height = mqSize + 'px';
  if (!started) aim = { x: pivot.x + Math.cos(targetAngle) * 200, y: pivot.y + Math.sin(targetAngle) * 200 };
}
addEventListener('resize', layout);
charEl.addEventListener('load', layout);
gunEl.addEventListener('load', layout);
layout();

/* =====================================================================
   Helpers
   ===================================================================== */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

function barrelTip() {
  const flip = Math.abs(curAngle) > Math.PI / 2 ? -1 : 1;
  const vx = (S.barrel.x - S.grip.x) * sgW - recoil;
  const vy = (S.barrel.y - S.grip.y) * sgH * flip;
  const c = Math.cos(curAngle), s = Math.sin(curAngle);
  return { x: pivot.x + vx * c - vy * s, y: pivot.y + vx * s + vy * c };
}

/* =====================================================================
   Mosquito
   ===================================================================== */
function yRange() {
  const top = Math.max(150, H * 0.2);
  const bottom = Math.min(pivot.y - sgW * 0.5, H * 0.58);
  return [top, Math.max(top + 60, bottom)];
}
function pickTarget(forceDir) {
  const [y0, y1] = yRange();
  if (forceDir) mq.dir = forceDir; else if (Math.random() < 0.35) mq.dir *= -1;
  const margin = mqSize * 0.6;
  mq.tx = mq.dir < 0 ? rand(margin, W * 0.4) : rand(W * 0.6, W - margin);
  mq.ty = rand(y0, y1);
  mq.speed = rand(M.speedMin, M.speedMax) * scale;
  mq.next = performance.now() + rand(1200, 3200);
}
function spawn() {
  if (!started) return;
  const dir = Math.random() < 0.5 ? -1 : 1;
  const [y0, y1] = yRange();
  mq.x = dir < 0 ? W + mqSize : -mqSize; mq.y = rand(y0, y1);
  mq.vx = mq.vy = 0;
  pickTarget(dir);
  mq.alive = true;
  mqEl.classList.remove('pop');
  mqEl.style.opacity = 1;
  if (CONFIG.audioSync.enabled) {
    const [sy0, sy1] = yRange();
    mq.x = W * 1.35; mq.y = sy0 + (sy1 - sy0) * 0.45; mq.entry = 1; mq.clock = 0; mq.prev = 0; buildPath();
    try { sndLoop.currentTime = 0; } catch (e) {}   // flight starts at 0:00 of the audio
  }
  if (!paused) sndLoop.play().catch(()=>{});
}

/* ---- audio-synced flight path ---- */
let path = [], pathL = 0;
const loopLen = () => (isFinite(sndLoop.duration) && sndLoop.duration > 0) ? sndLoop.duration : CONFIG.audioSync.fallbackSeconds;
function buildPath() {
  const L = pathL = loopLen(), J = CONFIG.audioSync.jitter;
  path = CONFIG.audioSync.keyframes.map(k => ({ p: (k.t !== undefined ? k.t / L : k.p) % 1, x: k.x, y: k.y }))
    .sort((a, b) => a.p - b.p);
  path.forEach((k, i) => { if (i > 0) { k.x = clamp(k.x + rand(-J, J), 0.05, 0.95); k.y = clamp(k.y + rand(-J, J), 0, 1); } });
}
const catmull = (a, b, c, d, u) => 0.5 * ((2*b) + (-a + c)*u + (2*a - 5*b + 4*c - d)*u*u + (-a + 3*b - 3*c + d)*u*u*u);
function samplePath(p) {
  const n = path.length; let i = n - 1;
  if (p >= path[0].p) { i = 0; while (i + 1 < n && path[i + 1].p <= p) i++; }
  const a = path[i], b = path[(i + 1) % n], z = path[(i - 1 + n) % n], c = path[(i + 2) % n];
  let span = b.p - a.p; if (span <= 0) span += 1;
  const u = clamp(((p < a.p ? p + 1 : p) - a.p) / span, 0, 1);
  return { x: catmull(z.x, a.x, b.x, c.x, u), y: catmull(z.y, a.y, b.y, c.y, u) };
}
function updateSynced(dt) {
  const L = loopLen();
  const live = !sndLoop.paused && sndLoop.readyState >= 2 && isFinite(sndLoop.duration);
  mq.clock = live ? sndLoop.currentTime : (mq.clock + dt) % L;   // audio time drives the mosquito
  if (pathL !== L || mq.clock < (mq.prev || 0) - L * 0.5) buildPath();   // audio looped → new swoop
  mq.prev = mq.clock;
  const s = samplePath((mq.clock % L) / L);
  const [y0, y1] = yRange();
  mq.entry *= Math.exp(-3 * dt);                                  // glide in from the right at spawn
  const nx = W * s.x + mq.entry * W * 0.5, ny = y0 + (y1 - y0) * s.y;
  if (dt > 0) { mq.vx += ((nx - mq.x) / dt - mq.vx) * 0.3; mq.vy += ((ny - mq.y) / dt - mq.vy) * 0.3; }
  mq.x = nx; mq.y = ny;
}
function updateMosquito(dt, now) {
  if (!mq.alive) return;
  if (CONFIG.audioSync.enabled) return updateSynced(dt);
  mq.phase += dt;
  if (now > mq.next || Math.abs(mq.tx - mq.x) < 30) pickTarget();
  const dx = mq.tx - mq.x, dy = mq.ty - mq.y, d = Math.hypot(dx, dy) || 1;
  const k = 1 - Math.exp(-2.4 * dt);
  mq.vx += (dx / d * mq.speed - mq.vx) * k;
  mq.vy += (dy / d * mq.speed * 0.7 - mq.vy) * k;
  mq.x += mq.vx * dt; mq.y += mq.vy * dt;
  const [y0, y1] = yRange();
  mq.y = clamp(mq.y, y0 - 20, y1 + 20);
}
function renderMosquito(t) {
  if (!mq.alive && !mqEl.classList.contains('pop')) return;
  const bob = Math.sin(t * 0.009) * 5 + Math.sin(t * 0.0037) * 4;
  const buzz = 1 + Math.sin(t * 0.09) * 0.025;
  const tilt = clamp(mq.vy * 0.05, -14, 14);
  const faceFlip = (M.faces === 'left' ? (mq.vx > 0 ? -1 : 1) : (mq.vx < 0 ? -1 : 1));
  mqEl.style.transform =
    `translate(${mq.x - mqSize / 2}px,${mq.y - mqSize / 2 + bob}px) rotate(${tilt * faceFlip}deg) scale(${faceFlip * buzz},${buzz})`;
}
function updateMosquitoAudio() {
  let target = 0;
  if (mq.alive && !paused) {
    const d = Math.hypot(mq.x - pivot.x, mq.y - pivot.y);
    const n = 1 - clamp(d / (DIAG * 0.85), 0, 1);
    target = !CONFIG.audioSync.distanceVolume ? CONFIG.audio.mosquitoMaxVol : CONFIG.audio.mosquitoMinVol + (CONFIG.audio.mosquitoMaxVol - CONFIG.audio.mosquitoMinVol) * Math.pow(n, 1.6);
  }
  mq.vol += (target - mq.vol) * 0.06;
  sndLoop.volume = clamp(mq.vol, 0, 1);
  if (!mq.alive && mq.vol < 0.01 && !sndLoop.paused) sndLoop.pause();
}

/* =====================================================================
   Shooting
   ===================================================================== */
function shoot() {
  if (!started || paused) return;
  const now = performance.now();
  if (now - lastShot < S.cooldownMs) return;
  lastShot = now;

  // aim direction: from pivot to pointer
  targetAngle = Math.atan2(aim.y - pivot.y, aim.x - pivot.x);
  curAngle += wrap(targetAngle - curAngle) * 0.7;
  const a = targetAngle, dx = Math.cos(a), dy = Math.sin(a);
  const tip = barrelTip();

  play(sndShot, CONFIG.audio.shotVol);
  recoil = S.recoilPx * scale; shake = 4;

  // hit test: ray from barrel along aim vs mosquito circle
  let hit = false, end = { x: tip.x + dx * DIAG * 1.5, y: tip.y + dy * DIAG * 1.5 };
  if (mq.alive) {
    const vx = mq.x - tip.x, vy = mq.y - tip.y;
    const along = vx * dx + vy * dy, perp = Math.abs(vx * dy - vy * dx);
    if (along > 0 && perp < mqSize * M.hitRadiusRatio) { hit = true; end = { x: mq.x, y: mq.y }; }
  }
  fx.push({ type: 'flash', t0: now, dur: 80, x: tip.x, y: tip.y, a });
  fx.push({ type: 'tracer', t0: now, dur: 120, x1: tip.x, y1: tip.y, x2: end.x, y2: end.y });
  if (hit) onHit(now);
}
function onHit(now) {
  play(sndHit, CONFIG.audio.hitVol);
  kills++; killsEl.textContent = kills;
  killsEl.classList.remove('bump'); void killsEl.offsetWidth; killsEl.classList.add('bump');
  mq.alive = false;
  fx.push({ type: 'ring', t0: now, dur: 450, x: mq.x, y: mq.y });
  fx.push({ type: 'plus', t0: now, dur: 800, x: mq.x, y: mq.y - mqSize * 0.4 });
  mqEl.classList.add('pop');
  clearTimeout(respawnTimer);
  respawnTimer = setTimeout(spawn, M.respawnMs);
}

/* =====================================================================
   Effects + drawing
   ===================================================================== */
function drawFx(now) {
  ctx.clearRect(0, 0, W, H);

  // dashed aim line
  if (started && !paused) {
    const tip = barrelTip();
    ctx.save();
    ctx.setLineDash([7, 9]); ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(28,28,30,.4)';
    ctx.beginPath(); ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x + Math.cos(curAngle) * DIAG, tip.y + Math.sin(curAngle) * DIAG);
    ctx.stroke(); ctx.restore();
  }

  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i], p = (now - f.t0) / f.dur;
    if (p >= 1) { fx.splice(i, 1); continue; }
    ctx.save();
    if (f.type === 'flash') {
      const r = (26 - 14 * p) * scale;
      ctx.translate(f.x, f.y); ctx.rotate(f.a);
      ctx.fillStyle = `rgba(255,170,0,${1 - p})`;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) { const ang = k * Math.PI / 4, rr = k % 2 ? r * 0.45 : r * 1.5;
        ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr); }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${1 - p})`;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, 7); ctx.fill();
    } else if (f.type === 'tracer') {
      ctx.strokeStyle = `rgba(28,28,30,${0.9 * (1 - p)})`; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      const hx = f.x1 + (f.x2 - f.x1) * Math.min(1, p * 3), hy = f.y1 + (f.y2 - f.y1) * Math.min(1, p * 3);
      const tx = f.x1 + (f.x2 - f.x1) * Math.max(0, p * 3 - 0.6), ty = f.y1 + (f.y2 - f.y1) * Math.max(0, p * 3 - 0.6);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    } else if (f.type === 'ring') {
      const e = 1 - Math.pow(1 - p, 3);
      ctx.strokeStyle = `rgba(229,72,77,${1 - p})`; ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath(); ctx.arc(f.x, f.y, 12 + 56 * e * scale, 0, 7); ctx.stroke();
      ctx.fillStyle = `rgba(28,28,30,${1 - p})`;
      for (let k = 0; k < 10; k++) { const ang = k * Math.PI / 5 + 0.3, rr = (14 + 66 * e) * scale;
        ctx.beginPath(); ctx.arc(f.x + Math.cos(ang) * rr, f.y + Math.sin(ang) * rr, 3 * (1 - p) + 0.5, 0, 7); ctx.fill(); }
    } else if (f.type === 'plus') {
      ctx.globalAlpha = 1 - p * p;
      ctx.fillStyle = '#e5484d'; ctx.textAlign = 'center';
      ctx.font = `800 ${Math.round(30 * Math.max(scale, .8))}px "Avenir Next","Nunito",system-ui,sans-serif`;
      ctx.fillText('+1', f.x, f.y - 46 * p);
    }
    ctx.restore();
  }
}

/* =====================================================================
   Main loop
   ===================================================================== */
let last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!paused) {
    // gun follows aim smoothly
    if (started || true) targetAngle = Math.atan2(aim.y - pivot.y, aim.x - pivot.x);
    curAngle += wrap(targetAngle - curAngle) * (1 - Math.exp(-S.turnSpeed * dt));
    recoil *= Math.exp(-18 * dt);
    shake *= Math.exp(-22 * dt);
    updateMosquito(dt, t);
  }
  const flip = Math.abs(curAngle) > Math.PI / 2 ? -1 : 1;
  gunEl.style.transform = `rotate(${curAngle}rad) translateX(${-recoil}px) scaleY(${flip})`;
  world.style.transform = shake > 0.05 ? `translate(${rand(-shake, shake)}px,${rand(-shake, shake)}px)` : '';
  renderMosquito(t);
  updateMosquitoAudio();
  drawFx(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* =====================================================================
   Input
   ===================================================================== */
let down = null;
const isUI = e => e.target.closest('.btn') || e.target === overlay;
const setAim = e => { aim.x = e.clientX; aim.y = e.clientY; };

stage.addEventListener('pointermove', e => { if (!isUI(e)) setAim(e); });
stage.addEventListener('pointerdown', e => {
  if (isUI(e)) return;
  setAim(e);
  if (e.pointerType === 'mouse') { if (e.button === 0) shoot(); }
  else down = { x: e.clientX, y: e.clientY, t: performance.now() };
});
stage.addEventListener('pointerup', e => {
  if (e.pointerType === 'mouse' || !down) return;
  setAim(e);
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 14 && performance.now() - down.t < 350) shoot();   // tap = shoot, drag = aim only
  down = null;
});
stage.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) shoot(); }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
});

/* =====================================================================
   Start / pause / restart
   ===================================================================== */
function start() {
  started = true; overlay.classList.add('hidden');
  // unlock audio on first gesture
  sndShot.load(); sndHit.load();
  sndLoop.volume = 0; sndLoop.play().then(() => sndLoop.pause()).catch(()=>{});
  spawn();
}
function togglePause() {
  if (!started) return;
  paused = !paused;
  overlay.textContent = 'Paused';
  overlay.classList.toggle('hidden', !paused);
  if (paused) sndLoop.pause();
  else { last = performance.now(); if (mq.alive) sndLoop.play().catch(()=>{}); }
}
function restart() {
  kills = 0; killsEl.textContent = 0; fx.length = 0;
  clearTimeout(respawnTimer);
  mq.alive = false; mqEl.style.opacity = 0;
  if (paused) { paused = false; overlay.classList.add('hidden'); }
  if (!started) return;
  respawnTimer = setTimeout(spawn, 400);
}
overlay.addEventListener('pointerdown', e => { e.stopPropagation(); started ? togglePause() : start(); });
$('btnPause').addEventListener('click', togglePause);
$('btnX').addEventListener('click', restart);
document.addEventListener('visibilitychange', () => { if (document.hidden && started && !paused) togglePause(); });
