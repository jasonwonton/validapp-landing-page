/* The Brands page's moving examples. A challenge is a few settings; the code below draws it, ten seconds a loop.
   Everyone in them is drawn, and none of these challenges exist. */
const INK = '#14110f', W = 400;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, u) => a + (b - a) * u;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOut = u => 1 - Math.pow(1 - u, 3);
const easeIO = u => u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
const back = u => { const c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
const rnd = i => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const P = d => new Path2D(d);
const ell = (x, y, a, b, r = 0) => { const p = new Path2D(); p.ellipse(x, y, a, b, r, 0, 7); return p; };
function rr(x, y, w, h, r) { const p = new Path2D(); p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r); p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath(); return p; }
function shade(hex, k) { const n = parseInt(hex.slice(1), 16), f = v => Math.round(clamp(k < 0 ? v * (1 + k) : v + (255 - v) * k, 0, 255)); return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`; }
/* One black outline around a group of shapes, then their colours. */
function group(c, shapes, lw = 5) { c.lineJoin = c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = lw * 2; for (const [p] of shapes) c.stroke(p); for (const [p, f] of shapes) { c.fillStyle = f; c.fill(p); } }
function line(c, p, col, w) { c.lineCap = c.lineJoin = 'round'; c.strokeStyle = col; c.lineWidth = w; c.stroke(p); }
function word(c, txt, x, y, size, fill = '#fff', stroke = INK, sw = 8, align = 'center') { c.font = `${size}px Jua, ui-rounded, sans-serif`; c.textAlign = align; c.textBaseline = 'middle'; c.lineJoin = 'round'; if (stroke) { c.strokeStyle = stroke; c.lineWidth = sw; c.strokeText(txt, x, y); } c.fillStyle = fill; c.fillText(txt, x, y); }

/* ---------- Drawn people ---------- */
const PEOPLE = {
  maya: { name: 'maya', skin: '#9A6240', hair: '#241519', style: 'puffs', shirt: '#FF7AC6', bg: 'bedroom', top: -112 },
  zoe: { name: 'zoe', skin: '#D39A6C', hair: '#2B1B14', style: 'long', shirt: '#FFD23F', bg: 'park', top: -114 },
  sam: { name: 'sam', skin: '#6A4430', hair: '#17100E', style: 'afro', shirt: '#7BD88F', bg: 'court', top: -146 },
  you: { name: 'you', skin: '#E9B88D', hair: '#4A2F5C', style: 'bob', shirt: '#1FB5AC', bg: 'room', top: -116 },
};
const HEAD = P('M-78,-20C-80,-88-42,-104 0,-104C42,-104 80,-88 78,-20C78,42 46,94 0,94C-46,94-78,42-78,-20Z');
const SHIRT = P('M-172,900L-166,222C-158,176-96,156-40,138C-24,158 24,158 40,138C96,156 158,176 166,222L172,900Z');
const NECK = P('M-26,60L-28,140C-22,158 22,158 28,140L26,60Z');
function hairBack(c, p) {
  const h = p.hair;
  if (p.style === 'puffs') group(c, [[ell(-72, -84, 42, 42), h], [ell(72, -84, 42, 42), h]]);
  if (p.style === 'long') group(c, [[P('M-86,-40C-92,-120 92,-120 86,-40C92,40 98,120 84,176C50,190 -50,190 -84,176C-98,120-92,40-86,-40Z'), h]]);
  if (p.style === 'afro') group(c, [[ell(0, -44, 112, 104), h]]);
  if (p.style === 'bob') group(c, [[P('M-90,-30C-96,-124 96,-124 90,-30C96,30 98,60 88,84C60,96 -60,96 -88,84C-98,60-96,30-90,-30Z'), h]]);
}
function hairFront(c, p) {
  const h = p.hair, lite = shade(h, .22);
  if (p.style === 'puffs') { group(c, [[P('M-80,-22C-84,-98-40,-114 0,-114C40,-114 84,-98 80,-22C70,-62 40,-78 0,-78C-40,-78-70,-62-80,-22Z'), h]]); line(c, P('M0,-110L0,-80'), lite, 3); }
  if (p.style === 'long') { group(c, [[P('M-84,20C-92,-90-44,-116 0,-114C44,-116 92,-90 84,20C78,-34 50,-66 2,-82C-46,-66-78,-34-84,20Z'), h]]); line(c, P('M-44,-96C-58,-84-68,-66-72,-46'), lite, 4); }
  if (p.style === 'afro') { c.fillStyle = h; c.fill(P('M-80,-18C-90,-120 90,-120 80,-18C70,-58 44,-70 0,-70C-44,-70-70,-58-80,-18Z')); line(c, P('M-80,-18C-70,-58-44,-70 0,-70C44,-70 70,-58 80,-18'), INK, 5); c.fillStyle = lite; for (let i = 0; i < 16; i++) { c.beginPath(); c.arc(-62 + rnd(i) * 124, -122 + rnd(i + 40) * 40 + Math.abs(-62 + rnd(i) * 124) * .22, 3, 0, 7); c.fill(); } }
  if (p.style === 'bob') { group(c, [[P('M-84,-4C-96,-96-46,-118 0,-116C46,-118 96,-96 84,-4C80,-22 74,-36 66,-46C40,-40-40,-40-66,-46C-74,-36-80,-22-84,-4Z'), h]]); line(c, P('M-52,-90C-34,-102-12,-106 8,-104'), lite, 5); }
}
function face(c, p, ex) {
  const lx = ex.lookX || 0, ly = ex.lookY || 0, dark = shade(p.skin, -.32);
  c.fillStyle = 'rgba(255,90,110,.28)'; c.fill(ell(-51, 30, 14, 9)); c.fill(ell(51, 30, 14, 9));
  line(c, P('M-5,16C-3,24 5,24 7,18'), dark, 4.5);
  const bd = ex.brow || 0, bt = ex.browTilt || 0;
  for (const s of [-1, 1]) line(c, P(`M${s * 46},${-28 - bd + bt * 4}Q${s * 33},${-37 - bd} ${s * 20},${-29 - bd - bt * 4}`), p.hair, 6.5);
  for (const s of [-1, 1]) {
    const e = Array.isArray(ex.eyes) ? ex.eyes[s < 0 ? 0 : 1] : ex.eyes || 'normal', x = s * 32;
    if (e === 'normal' || e === 'sleepy') { c.fillStyle = INK; c.fill(ell(x + lx, 1 + ly, 9, 11.5)); c.fillStyle = '#fff'; c.fill(ell(x + lx - 2.6, -3.5 + ly, 3.3, 3.9)); if (e === 'sleepy') { c.fillStyle = p.skin; c.fill(rr(x - 15, -16, 30, 18, 3)); line(c, P(`M${x - 13},2L${x + 13},2`), INK, 5); } }
    if (e === 'wide') { group(c, [[ell(x, -1, 15, 18), '#fff']], 4); c.fillStyle = INK; c.fill(ell(x + lx * 1.5, -1 + ly * 1.5, 7, 8)); }
    if (e === 'happy') line(c, P(`M${x - 13},5Q${x},-13 ${x + 13},5`), INK, 6.5);
    if (e === 'closed') line(c, P(`M${x - 13},-1Q${x},12 ${x + 13},-1`), INK, 6);
  }
  const m = ex.mouth || 'smile';
  if (m === 'smile') line(c, P('M-20,46Q0,66 20,46'), INK, 6);
  if (m === 'flat') line(c, P('M-15,52L15,52'), INK, 6);
  if (m === 'press') line(c, P('M-13,53Q0,47 13,53'), INK, 6);
  if (m === 'frown') line(c, P('M-18,58Q0,42 18,58'), INK, 6);
  if (m === 'wobble') line(c, P('M-22,52L-13,46L-4,54L5,46L14,54L22,48'), INK, 5.5);
  if (m === 'o') group(c, [[ell(0, 53, 10, 13), '#7A1F2B']], 3.5);
  if (m === 'open') { const k = ex.mk == null ? 1 : ex.mk, g = ell(0, 56, 9 + 15 * k, 5 + 24 * k); group(c, [[g, '#7A1F2B']], 4); c.save(); c.clip(g); c.fillStyle = '#FF7B8A'; c.fill(ell(0, 60 + 24 * k, 15, 12)); c.restore(); }
  if (m === 'grin') { const g = P('M-28,42Q0,50 28,42Q24,76 0,76Q-24,76-28,42Z'); group(c, [[g, '#7A1F2B']], 4); c.save(); c.clip(g); c.fillStyle = '#fff'; c.fillRect(-30, 38, 60, 15); c.fillStyle = '#FF7B8A'; c.fill(ell(0, 78, 16, 11)); c.restore(); }
  if (m === 'tongue') { group(c, [[P('M-22,44Q0,54 22,44Q18,64 0,64Q-18,64-22,44Z'), '#7A1F2B']], 4); group(c, [[P('M-9,56L9,56L9,74Q0,86-9,74Z'), '#FF7B8A']], 3.5); }
}
function person(c, p, o) {
  c.save(); c.translate(o.bx, o.by); c.scale(o.s, o.s);
  c.save(); c.translate((o.hx - o.bx) / o.s, (o.hy - o.by) / o.s); c.rotate(o.r); c.scale(o.hs || 1, o.hs || 1); hairBack(c, p); c.restore();
  group(c, [[SHIRT, p.shirt]]); group(c, [[NECK, shade(p.skin, -.14)]]); c.fillStyle = shade(p.shirt, -.16); c.fill(P('M-166,222C-150,250-140,420-140,900L-180,900Z')); c.fill(P('M166,222C150,250 140,420 140,900L180,900Z'));
  c.restore();
  c.save(); c.translate(o.hx, o.hy); c.rotate(o.r); c.scale(o.s * (o.hs || 1), o.s * (o.hs || 1));
  group(c, [[ell(-79, 6, 13, 18), p.skin], [ell(79, 6, 13, 18), p.skin], [HEAD, p.skin]]);
  face(c, p, o.ex || {}); hairFront(c, p); c.restore();
}

/* ---------- Rooms (soft, no outlines, so the person reads first) ---------- */
function room(c, kind, H, t) {
  const g = (a, b) => { const q = c.createLinearGradient(0, 0, 0, H); q.addColorStop(0, a); q.addColorStop(1, b); return q; };
  if (kind === 'bedroom') { c.fillStyle = g('#8E7BD8', '#B79BEA'); c.fillRect(0, 0, W, H); c.fillStyle = '#7C69C6'; c.fill(rr(24, H * .13, 92, 118, 8)); c.fillStyle = '#FFD98A'; c.fill(rr(34, H * .13 + 10, 72, 98, 5)); c.fillStyle = '#FF8FB8'; c.fill(ell(70, H * .13 + 58, 24, 24)); c.fillStyle = '#A58CE0'; c.fillRect(282, H * .27, 130, 12); ['#FF9AA8', '#7ED6D0', '#FFD98A', '#9FB8FF'].forEach((k, i) => { c.fillStyle = k; c.fillRect(300 + i * 20, H * .27 - 46 - (i % 2) * 8, 15, 46 + (i % 2) * 8); }); for (let i = 0; i < 11; i++) { const x = i * 40, y = 26 + Math.sin(i * .9) * 9 + H * .045; c.fillStyle = `rgba(255,236,170,${.55 + .4 * Math.sin(t * 2 + i)})`; c.fill(ell(x, y, 6, 6)); } }
  if (kind === 'park') { c.fillStyle = g('#9FE0FF', '#DFF7E6'); c.fillRect(0, 0, W, H); c.fillStyle = 'rgba(255,255,255,.85)'; for (const [x, y, k] of [[70, .12, 1], [320, .2, .8]]) { const xx = x + Math.sin(t * .2) * 8; c.fill(ell(xx, H * y, 40 * k, 16 * k)); c.fill(ell(xx - 16 * k, H * y - 10 * k, 20 * k, 16 * k)); c.fill(ell(xx + 14 * k, H * y - 13 * k, 24 * k, 20 * k)); } c.fillStyle = '#8FD08A'; c.fill(ell(90, H * .75, 260, H * .22)); c.fillStyle = '#75BE78'; c.fill(ell(330, H * .82, 260, H * .24)); c.fillStyle = '#9A6B45'; c.fillRect(338, H * .4, 20, H * .25); c.fillStyle = '#5FAE68'; c.fill(ell(348, H * .36, 60, 62)); c.fill(ell(388, H * .41, 48, 46)); }
  if (kind === 'court') { c.fillStyle = g('#FFC98F', '#F5A765'); c.fillRect(0, 0, W, H); c.fillStyle = '#E98F4C'; c.fillRect(0, H * .66, W, H); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 6; c.stroke(ell(200, H * .9, 210, 90)); c.fillStyle = '#fff'; c.fill(rr(258, H * .1, 118, 82, 8)); c.strokeStyle = '#E2574C'; c.lineWidth = 6; c.stroke(rr(292, H * .1 + 28, 50, 38, 4)); c.strokeStyle = '#E2574C'; c.lineWidth = 7; c.stroke(ell(317, H * .1 + 84, 26, 7)); }
  if (kind === 'room') { c.fillStyle = g('#FFE3C2', '#F8C9A8'); c.fillRect(0, 0, W, H); c.fillStyle = '#BFE9F5'; c.fill(rr(258, H * .11, 116, 136, 10)); c.strokeStyle = '#fff'; c.lineWidth = 9; c.stroke(rr(258, H * .11, 116, 136, 10)); c.beginPath(); c.moveTo(316, H * .11); c.lineTo(316, H * .11 + 136); c.stroke(); c.fillStyle = '#6BB58B'; for (let i = 0; i < 5; i++) c.fill(ell(52 + (i - 2) * 17, H * .4 - Math.abs(2 - i) * -10, 12, 42, (i - 2) * .35)); c.fillStyle = '#E98B6B'; c.fill(P(`M22,${H * .4 + 34}L84,${H * .4 + 34}L76,${H * .4 + 88}L30,${H * .4 + 88}Z`)); }
}

/* ---------- Statue Cat ---------- */
function cat(c, x, y, k, pose, t, col, flip = 1) {
  const d = shade(col, -.2), belly = shade(col, .55); c.save(); c.translate(x, y); c.scale(k * flip, k);
  if (pose === 'loaf') {
    const b = 1 + .035 * Math.sin(t * 2.4); c.scale(1, b);
    const tail = P('M-46,-14C-74,-10-72,10-40,2C-22,-2-10,0 2,2'); line(c, tail, INK, 24); 
    group(c, [[P('M-60,2C-66,-46-24,-62 8,-56C46,-54 62,-28 58,2Z'), col], [ell(34, -36, 27, 23), col], [P('M16,-50L14,-74L34,-58Z'), col], [P('M40,-58L56,-74L58,-46Z'), col]]);
    line(c, tail, col, 14); line(c, P('M-34,-50L-30,-34M-16,-56L-14,-40M2,-57L3,-44'), d, 5);
    c.fillStyle = '#FFB3C0'; c.fill(P('M20,-54L19,-65L29,-57Z')); c.fill(P('M44,-57L53,-65L53,-52Z'));
    const open = Math.sin(t * 0) > 1; line(c, P('M22,-36Q27,-31 32,-36M42,-36Q47,-31 52,-36'), INK, 3.6); c.fillStyle = '#FF7B8A'; c.fill(ell(37, -29, 4, 3)); line(c, P('M31,-24Q34,-21 37,-25Q40,-21 43,-24'), INK, 2.8);
  } else if (pose === 'peek' || pose === 'alert') {
    group(c, [[P('M-60,2C-66,-46-24,-62 8,-56C46,-54 62,-28 58,2Z'), col], [ell(34, -46, 27, 23), col], [P('M16,-60L12,-86L34,-68Z'), col], [P('M40,-68L58,-86L58,-56Z'), col]]);
    line(c, P('M-34,-50L-30,-34M-16,-56L-14,-40M2,-57L3,-44'), d, 5); c.fillStyle = '#FFB3C0'; c.fill(P('M20,-64L18,-76L29,-67Z')); c.fill(P('M44,-67L54,-76L53,-62Z'));
    c.fillStyle = '#fff'; c.fill(ell(27, -46, 7, 8)); c.fill(ell(47, -46, 7, 8)); c.fillStyle = INK; c.fill(ell(28, -45, 3.6, 5.5)); c.fill(ell(48, -45, 3.6, 5.5)); c.fillStyle = '#FF7B8A'; c.fill(ell(37, -38, 4, 3)); line(c, P('M32,-33Q37,-30 42,-33'), INK, 2.8);
  } else {
    const jump = pose === 'jump', a = t * 13, L = jump ? [[-34, -58], [-20, -50], [26, 46], [40, 52]] : [[-26, Math.sin(a) * 13 - 26], [-18, Math.sin(a + 3.1) * 13 - 18], [24, Math.sin(a + 1.5) * 13 + 24], [30, Math.sin(a + 4.6) * 13 + 30]];
    const legs = new Path2D(); for (const [x0, x1] of L) { legs.moveTo(x0, -28); legs.lineTo(x1, jump ? (x1 < 0 ? -2 : -18) : -6); }
    const tail = P(`M-40,-40C-66,-44-66,-78 ${-54 + Math.sin(t * 6) * 8},-92`); line(c, legs, INK, 21); line(c, tail, INK, jump ? 28 : 21);
    group(c, [[P('M-46,-30C-50,-56-20,-58 6,-56C40,-58 52,-40 44,-22C30,-12-34,-12-46,-30Z'), col], [ell(46, -58, 25, 22), col], [P('M28,-70L24,-96L46,-78Z'), col], [P('M52,-78L70,-94L70,-66Z'), col]]);
    line(c, legs, col, 11); line(c, tail, col, jump ? 18 : 11); line(c, P('M-26,-54L-23,-40M-10,-56L-8,-42M6,-56L7,-44'), d, 5); c.fillStyle = '#FFB3C0'; c.fill(P('M32,-74L30,-86L42,-77Z')); c.fill(P('M56,-77L66,-85L65,-72Z'));
    c.fillStyle = belly; if (jump) { c.fillStyle = '#fff'; c.fill(ell(40, -60, 8, 10)); c.fill(ell(59, -60, 8, 10)); } c.fillStyle = INK; c.fill(ell(jump ? 41 : 40, -59, 4, jump ? 4 : 6)); c.fill(ell(jump ? 60 : 58, -59, 4, jump ? 4 : 6)); c.fillStyle = '#FF7B8A'; c.fill(ell(51, -50, 4, 3));
    if (jump) line(c, P('M46,-43Q51,-49 56,-43'), INK, 3); else line(c, P('M45,-45Q51,-41 57,-45'), INK, 2.8);
  } c.restore();
}
const CAT_ON = 2.3;
const fxCat = {
  pose(t, S) {
    if (S.spook != null && t > S.spook) return { ex: { eyes: 'wide', mouth: 'o', brow: 9, lookX: 5 }, r: .05 * Math.sin((t - S.spook) * 9) * Math.exp(-(t - S.spook)) };
    if (t < .5) return { ex: { mouth: 'smile' } };
    if (t < CAT_ON) return { ex: { eyes: 'normal', lookX: -6, lookY: t > 1.5 ? -5 : 3, mouth: 'flat', brow: 4 } };
    const near = t > S.T - 1.6;
    return { ex: near ? { eyes: 'happy', mouth: 'grin', brow: 5 } : { eyes: t % 3.1 < .14 ? 'closed' : 'normal', lookY: -6, lookX: Math.sin(t * .8) * 4, mouth: t % 4 > 2.6 ? 'wobble' : 'press', brow: 6 } };
  },
  front(c, S, t) {
    const o = S.o, k = S.s * S.r.size, sh = { x: o.bx - 96 * S.s, y: o.by + 172 * S.s }, top = S.onHead(0, S.p.top + 14);
    if (t < .75) { const u = easeOut(seg(t, .15, .75)); cat(c, lerp(-90, sh.x, u), lerp(S.H * .95, sh.y, u) - Math.sin(u * 3.14) * 60, k, 'jump', t, S.r.color); }
    else if (t < 1.65) { const u = seg(t, .75, 1.65); cat(c, sh.x + 26 * S.s * u, sh.y - 5 * u, k, 'walk', t, S.r.color); }
    else if (t < CAT_ON) { const u = easeIO(seg(t, 1.65, CAT_ON)); cat(c, lerp(sh.x + 26 * S.s, top.x, u), lerp(sh.y - 5, top.y, u) - Math.sin(u * 3.14) * 74 * S.s, k, 'jump', t, S.r.color); }
    else if (S.spook != null && t > S.spook) { const u = seg(t, S.spook, S.spook + .75); if (u < 1) cat(c, lerp(top.x, W + 110, u), top.y - Math.sin(u * 2.6) * 120 * S.s + u * 130, k, 'jump', t, S.r.color); if (t < S.spook + .9) for (let i = 0; i < 7; i++) { const a = -2.8 + i * .42, q = 60 + 60 * easeOut(seg(t, S.spook, S.spook + .4)); line(c, P(`M${top.x + Math.cos(a) * q},${top.y + Math.sin(a) * q}L${top.x + Math.cos(a) * (q + 22)},${top.y + Math.sin(a) * (q + 22)}`), '#fff', 7); } }
    else {
      const sq = 1 - .3 * Math.exp(-(t - CAT_ON) * 5) * Math.cos((t - CAT_ON) * 16), awake = t < 3.9 || S.jitter > .45;
      c.save(); c.translate(top.x, top.y); c.rotate(o.r); c.scale(1 / Math.sqrt(sq), sq); cat(c, 0, 0, k, awake ? 'peek' : 'loaf', t, S.r.color); c.restore();
      if (!awake) for (let i = 0; i < 3; i++) { const u = ((t * .42 + i / 3) % 1); c.globalAlpha = Math.sin(u * 3.14); word(c, 'z', top.x + (60 + u * 38 + Math.sin(u * 7) * 8) * k, top.y - (46 + u * 88) * k, 20 + u * 20, '#fff', INK, 7); c.globalAlpha = 1; }
      if (t > S.T - 1.6) for (let i = 0; i < 9; i++) { const u = clamp((t - S.T + 1.6) * .8 - i * .03); if (u > 0) heart(c, top.x + (rnd(i) - .5) * 230, top.y - 20 - u * 130 * (0.5 + rnd(i + 9)), 9 + rnd(i + 3) * 9, 1 - u * .55); }
    }
  },
  hud(c, S, t) {
    if (t < CAT_ON || t > S.T - 1.6 || (S.spook != null && t > S.spook)) return;
    const u = seg(t, CAT_ON, S.T - 1.6), w = 210, x = 200 - w / 2, y = S.hudY; group(c, [[rr(x, y, w, 22, 11), '#fff']], 4); c.save(); c.clip(rr(x, y, w, 22, 11)); c.fillStyle = S.jitter > .45 ? '#FF5C6C' : '#FF7AC6'; c.fillRect(x, y, w * u, 22); c.restore();
    word(c, S.jitter > .45 ? 'Careful!' : 'Shhh', 200, y - 20, 24);
  },
  badge: S => S.spook != null ? `Lasted ${Math.max(1, Math.round(S.spook * S.r.seconds / 10))} seconds` : 'Asleep!',
};
function heart(c, x, y, r, a = 1) { c.save(); c.globalAlpha *= a; c.translate(x, y); c.scale(r / 10, r / 10); group(c, [[P('M0,10C-16,-2-12,-14-4,-12C-1,-11 0,-8 0,-7C0,-8 1,-11 4,-12C12,-14 16,-2 0,10Z'), '#FF5C8A']], 2.6); c.restore(); }

/* ---------- Weather Head ---------- */
const WX = ['rain', 'sun', 'snow', 'wind'], LAND = 2.4;
function puff(c, x, y, k, col, pop = 1) { c.save(); c.translate(x, y); c.scale(k * pop, k * pop); group(c, [[ell(-46, 6, 34, 28), col], [ell(46, 6, 34, 28), col], [ell(-16, -16, 36, 34), col], [ell(24, -12, 32, 30), col], [rr(-62, 4, 124, 32, 16), col]]); c.fillStyle = 'rgba(255,255,255,.5)'; c.fill(ell(-24, -28, 14, 8, -.5)); c.restore(); }
function sunDisc(c, x, y, k, t) { c.save(); c.translate(x, y); c.scale(k, k); c.save(); c.rotate(t * .7); const p = new Path2D(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; p.moveTo(Math.cos(a) * 52, Math.sin(a) * 52); p.lineTo(Math.cos(a) * 68, Math.sin(a) * 68); } line(c, p, INK, 19); line(c, p, '#FFD23F', 9); c.restore(); group(c, [[ell(0, 0, 42, 42), '#FFD23F']]); c.fillStyle = INK; c.fill(ell(-13, -4, 4.5, 6)); c.fill(ell(13, -4, 4.5, 6)); line(c, P('M-13,10Q0,23 13,10'), INK, 5); c.restore(); }
function wxIcon(c, kind, x, y, k, t, col) {
  if (kind === 'sun') return sunDisc(c, x, y, k * .92, t);
  puff(c, x, y, k, kind === 'rain' ? shade(col, -.28) : kind === 'snow' ? shade(col, .15) : col); c.save(); c.translate(x, y); c.scale(k, k);
  if (kind === 'rain') for (const [a, b] of [[-34, 50], [0, 56], [34, 50]]) group(c, [[P(`M${a},${b - 11}C${a + 11},${b + 3} ${a + 8},${b + 12} ${a},${b + 12}C${a - 8},${b + 12} ${a - 11},${b + 3} ${a},${b - 11}Z`), '#4AA8FF']], 3.5);
  if (kind === 'snow') for (const [a, b] of [[-34, 52], [0, 58], [34, 52]]) group(c, [[ell(a, b, 8, 8), '#fff']], 3.5);
  if (kind === 'wind') { const p = P('M-60,52L18,52C38,52 34,32 20,36M-40,68L40,68C62,68 58,90 42,84'); line(c, p, INK, 15); line(c, p, '#fff', 7); } c.restore();
}
const fxWeather = {
  at(S) { return S.onHead(0, S.p.top - 74); },
  pose(t, S) {
    const w = S.res, q = t - LAND;
    if (t < LAND) return { ex: { eyes: 'normal', lookY: -7, mouth: t % 1 < .5 ? 'smile' : 'o', brow: 7 } };
    if (q < .7) return { ex: { eyes: 'wide', mouth: 'o', brow: 10 }, dy: -8 * Math.sin(q * 4.4) };
    if (w === 'snow') return { ex: { eyes: q % 2 < 1 ? 'closed' : 'wide', mouth: 'wobble', brow: 3, browTilt: 1.5 }, dx: Math.sin(t * 46) * 3.2, r: Math.sin(t * 2) * .03 };
    if (w === 'rain') return { ex: { eyes: q < 1.6 ? 'closed' : 'happy', mouth: q < 1.6 ? 'frown' : 'grin', brow: 2, browTilt: q < 1.6 ? 1.6 : 0 }, dy: q < 1.6 ? 9 : Math.sin(t * 7) * 6, r: Math.sin(t * 3.5) * .07 };
    if (w === 'sun') return { ex: { eyes: 'happy', mouth: 'grin', brow: 4 }, r: Math.sin(t * 2.6) * .1, dx: Math.sin(t * 2.6) * 12 };
    return { ex: { eyes: ['closed', 'sleepy'], mouth: 'wobble', brow: 5, browTilt: 1 }, r: .14 + Math.sin(t * 6) * .035, dx: 22 + Math.sin(t * 5) * 9 };
  },
  back(c, S, t) { if (t < LAND) return; const u = seg(t, LAND, LAND + .5), H = S.H, w = S.res; c.globalAlpha = u; c.fillStyle = { rain: 'rgba(24,50,96,.5)', snow: 'rgba(170,205,240,.55)', sun: 'rgba(255,196,60,.42)', wind: 'rgba(170,190,170,.4)' }[w]; c.fillRect(0, 0, W, H); if (w === 'sun') { const a = this.at(S); c.save(); c.translate(a.x, a.y); c.rotate(t * .25); c.fillStyle = 'rgba(255,246,190,.5)'; for (let i = 0; i < 12; i++) { c.rotate(Math.PI / 6); c.beginPath(); c.moveTo(-14, 0); c.lineTo(-62, -900); c.lineTo(62, -900); c.lineTo(14, 0); c.fill(); } c.restore(); } c.globalAlpha = 1; },
  front(c, S, t) {
    const a = this.at(S), k = S.s * 1.02 * S.r.size, o = S.o, H = S.H, w = S.res, q = t - LAND;
    if (t < LAND) { const n = Math.floor(9.5 * (1 - Math.pow(1 - t / LAND, 2.2))), f = 9.5 * (1 - Math.pow(1 - t / LAND, 2.2)) % 1, i = (WX.indexOf(w) - 9 + n + 40) % 4; const sy = Math.max(.15, Math.abs(Math.cos(f * 3.14))); c.save(); c.translate(a.x, a.y); c.scale(1, lerp(sy, 1, seg(t, 1.9, LAND))); wxIcon(c, WX[i], 0, 0, k, t, S.r.color); c.restore(); return; }
    const pop = q < .5 ? back(q / .5) * .35 + .65 : 1, tint = u => { c.globalAlpha = u; };
    if (w === 'rain') {
      const p = new Path2D(); for (let i = 0; i < 64; i++) { const x = rnd(i) * 440 - 10, y = (rnd(i + 99) * H + t * (720 + rnd(i) * 260)) % (H + 60) - 40; p.moveTo(x, y); p.lineTo(x - 5, y + 26); } tint(seg(q, 0, .5) * .85); line(c, p, '#CDE9FF', 4); c.globalAlpha = 1;
      if (q > 1.4) S.head(c, () => { c.translate(0, lerp(-260, 0, back(seg(q, 1.4, 1.95)))); group(c, [[P('M-116,-48C-60,-84 60,-84 116,-48C124,-34 60,-46 0,-46C-60,-46-124,-34-116,-48Z'), S.r.prop], [P('M-74,-66C-72,-140-34,-152 0,-152C34,-152 72,-140 74,-66C30,-78-30,-78-74,-66Z'), S.r.prop]]); line(c, P('M-40,-128C-28,-138-14,-141 0,-141'), 'rgba(255,255,255,.7)', 7); });
      for (let i = 0; i < 9; i++) { const u = (t * 2.2 + rnd(i)) % 1, pt = S.onHead((rnd(i + 5) - .5) * 190, -70 - rnd(i + 7) * 60); c.globalAlpha = 1 - u; line(c, P(`M${pt.x - 5 - u * 9},${pt.y - u * 12}l-4,-5M${pt.x + 5 + u * 9},${pt.y - u * 12}l4,-5`), '#fff', 3.5); c.globalAlpha = 1; }
    }
    if (w === 'snow') {
      if (q > 1) S.head(c, () => { c.translate(0, lerp(-240, 0, back(seg(q, 1, 1.5)))); group(c, [[P('M-84,-52C-86,-140-36,-150 0,-150C36,-150 86,-140 84,-52Z'), S.r.prop2], [rr(-92, -70, 184, 34, 16), '#fff'], [ell(0, -158, 21, 21), '#fff']]); line(c, P('M-44,-128L-50,-78M0,-140L0,-78M44,-128L50,-78'), shade(S.r.prop2, -.2), 6); });
      const pile = seg(q, 2, 7); if (pile > 0) { const l = (x) => ({ x: o.bx + x * S.s, y: o.by + (172 + Math.abs(x) * .12) * S.s }); for (const x of [-108, 108]) { const p = l(x); group(c, [[ell(p.x, p.y + 6, 44 * S.s, 26 * S.s * pile), '#fff']], 4); } }
      c.fillStyle = '#fff'; for (let i = 0; i < 80; i++) { const y = (rnd(i + 9) * H + t * (70 + rnd(i) * 90)) % (H + 30) - 15, x = rnd(i) * 420 - 10 + Math.sin(t * 1.5 + i) * 16; c.globalAlpha = seg(q, 0, .7) * .95; c.fill(ell(x, y, 2.5 + rnd(i + 3) * 5, 2.5 + rnd(i + 3) * 5)); } c.globalAlpha = 1;
    }
    if (w === 'sun' && q > .9) S.head(c, () => { c.translate(0, lerp(-300, 0, back(seg(q, .9, 1.5)))); group(c, [[rr(-60, -20, 52, 40, 17), '#20304A'], [rr(8, -20, 52, 40, 17), '#20304A'], [rr(-12, -14, 24, 9, 4), '#20304A']], 5); line(c, P('M-48,-8L-34,-12M20,-8L34,-12'), 'rgba(255,255,255,.85)', 6); });
    if (w === 'wind') {
      const p = new Path2D(); for (let i = 0; i < 9; i++) { const y = rnd(i) * H, x = (rnd(i + 4) * 600 + t * 620) % 640 - 120; p.moveTo(x, y); p.quadraticCurveTo(x + 40, y - 12, x + 86, y); } line(c, p, 'rgba(255,255,255,.75)', 5);
      const n = 16, up = [], dn = []; for (let i = 0; i <= n; i++) { const x = i * 11, y = Math.sin(t * 9 - i * .55) * (3 + i * 1.6) - i * 2.5; up.push([x, y - 13]); dn.unshift([x, y + 13]); } c.save(); c.translate(o.bx + 34 * S.s, o.by + 122 * S.s); c.scale(S.s, S.s); const rib = P('M' + up.concat(dn).map(v => v.map(z => z.toFixed(1)).join(',')).join('L') + 'Z'); group(c, [[rib, S.r.prop2], [rr(-78, -16, 90, 32, 16), S.r.prop2]]); c.restore();
      for (let i = 0; i < 16; i++) { const x = (rnd(i) * 520 + t * (330 + rnd(i) * 200)) % 540 - 70, y = (rnd(i + 8) * H + Math.sin(t * 3 + i) * 34); c.save(); c.translate(x, y); c.rotate(t * 5 + i); group(c, [[P('M-13,0Q0,-12 13,0Q0,12-13,0Z'), ['#F08A3C', '#E2574C', '#F5C542', '#8FBF5A'][i % 4]]], 2.6); c.restore(); }
    }
    if (w !== 'sun') wxIcon(c, w, a.x - (w === 'wind' ? o.dx || 0 : 0), a.y - (q > 1 ? 38 * S.s : 0) + Math.sin(t * 3) * 4, k * pop, t, S.r.color); else sunDisc(c, a.x, a.y - 8 + Math.sin(t * 3) * 4, k * pop, t);
  },
  hud(c, S, t) { const q = t - LAND; if (q < 0 || t > S.T - 1.6) return; const u = back(seg(q, 0, .35)); c.save(); c.translate(200, S.hudY + 6); c.rotate(-.04); c.scale(u, u); word(c, { rain: 'RAIN!', snow: 'SNOW!', sun: 'SUNNY!', wind: 'WINDY!' }[S.res], 0, -14, 44, '#FFE066', INK, 12); word(c, 'Act it out', 0, 20, 21); c.restore(); },
  badge: S => `I got ${S.res === 'sun' ? 'sunshine' : S.res}`,
};

const FX = { cat: fxCat, weather: fxWeather };
/* Draws one moment of one challenge. t is seconds on a 10 second clock. */
function render(cv, v, t, mode) {
  const k = cv.width / W, c = cv.getContext('2d'), H = cv.height / k; c.setTransform(k, 0, 0, k, 0, 0);
  const s = v.s || clamp(H / 760, .6, 1), p = PEOPLE[v.who], T = 10, fx = FX[v.r.fx], S = { H, s, p, r: v.r, res: v.res, seq: v.seq || [0, 1, 2], spook: v.spook, jitter: v.jitter || 0, T, minTop: v.minTop || 0, live: v.live, dare: v.showDare !== false, hits: v.hits || (v.r.fx === 'rule' && mode === 'play' ? (v.r.mode === 'dont' ? SLIP : AUTO) : []) };
  S.fail = q => S.r.mode === 'dont' && S.hits.length > 0 && q >= S.hits[0][0]; S.count = n => ['frogs', 'flowers', 'mine'].includes(S.r.then) ? n * 2 : n;
  const pose = mode !== 'play' ? { ex: { mouth: 'smile', eyes: t % 3.4 < .14 ? 'closed' : 'normal' } } : fx.pose(t, S), hd = v.head || { x: 0, y: 0 }, lift = pose.lift || 0;
  const cx = 200, cy = H * (v.cy || .475), bob = Math.sin(t * 1.9) * 2;
  const o = S.o = { bx: cx + hd.x * .8 + (pose.dx || 0) * .3, by: cy + hd.y * .8 - lift, hx: cx + hd.x + (pose.dx || 0), hy: cy + hd.y + (pose.dy || 0) + bob - lift, hs: pose.hs || 1, r: (pose.r || 0) + (hd.x * .0009), s, ex: pose.ex, dx: pose.dx };
  S.onHead = (x, y) => { const q = s * o.hs; return { x: o.hx + (x * Math.cos(o.r) - y * Math.sin(o.r)) * q, y: o.hy + (x * Math.sin(o.r) + y * Math.cos(o.r)) * q }; };
  S.head = (cc, fn) => { cc.save(); cc.translate(o.hx, o.hy); cc.rotate(o.r); cc.scale(s, s); fn(); cc.restore(); };
  S.hudY = Math.min(H - (v.hudUp || 60), cy + 232 * s); if (fx.look) S.p = mode === 'play' ? fx.look(S, t) : p;
  if (v.r.back) v.r.back(c, H); else room(c, p.bg, H, t); if (mode === 'room') return; if (mode === 'person') { person(c, p, o); return; } if (mode !== 'idle' && fx.back) fx.back(c, S, t); person(c, S.p, o);
  fx.front(c, S, t); fx.hud(c, S, t, v);
  if (t < 2 && v.showDare !== false) { c.globalAlpha = Math.min(1, t * 5) * (1 - seg(t, 1.7, 2)); wrap(c, v.r.dare, 200, S.hudY, 30); c.globalAlpha = 1; }
  const eb = v.spook != null ? v.spook + .8 : S.fail(99) ? S.hits[0][0] + 1.2 : T - 1.6; if (t > eb) endBadge(c, fx.badge(S), 200, S.hudY, t - eb);
}
function wrap(c, txt, x, y, size) { c.font = `${size}px Jua, sans-serif`; const ws = txt.split(' '), L = ['']; for (const w of ws) { const n = (L[L.length - 1] + ' ' + w).trim(); if (c.measureText(n).width > 300) L.push(w); else L[L.length - 1] = n; } L.forEach((l, i) => word(c, l, x, y + (i - (L.length - 1) / 2) * size * 1.12, size)); }
function endBadge(c, txt, x, y, q) { const u = back(seg(q, 0, .35)); c.font = '33px Jua, sans-serif'; const w = Math.max(200, c.measureText(txt).width + 52); c.save(); c.translate(x, y); c.rotate(-.045); c.scale(u, u); c.fillStyle = INK; c.fill(rr(-w / 2 + 1, -35, w + 6, 84, 26)); group(c, [[rr(-w / 2, -40, w, 80, 24), '#fff']], 4); word(c, txt, 0, 0, 33, '#000', null); c.restore(); }

/* ---------- Open your mouth, frogs jump out ---------- */
const shade2 = h => { const n = parseInt(h.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255; return '#' + ((g << 16) | (r << 8) | b).toString(16).padStart(6, '0'); };
const TRIG = {
  mouth: { say: 'open my mouth', not: 'open your mouth', go: 'Open your mouth!', tap: 'open mouth', re: /mouth|jaw|yawn/i, ex: k => k > .3 ? { mouth: 'open', mk: k, eyes: 'wide', brow: 8 * k } : { mouth: 'smile' } },
};
const THEN = {
  frogs: { say: 'frogs jump out', dare: 'How many frogs can you get?', title: 'Frog Party', one: 'frog', re: /frog|toad|animal/i },
};
const AUTO = [[2.1, .45], [3.3, .4], [4.3, .4], [5.2, .35], [6, .35], [6.7, .35], [7.4, .35]], SLIP = [[6.3, 1]];
const actK = (S, t) => { let k = 0; for (const [h, d] of S.hits) if (t > h - .12 && t < h + d + .16) k = Math.max(k, Math.min(seg(t, h - .12, h), 1 - seg(t, h + d, h + d + .16))); return k; };
const past = (S, t) => S.hits.filter(h => h[0] <= t);
function frog(c, x, y, k, r, jump, col = '#5CCB5F') {
  const d = shade(col, -.25); c.save(); c.translate(x, y); c.rotate(r); c.scale(k, k);
  if (jump) { const L = P('M-20,-10L-34,16L-20,26M20,-10L34,16L20,26'); line(c, L, INK, 17); line(c, L, col, 8); }
  group(c, [[ell(0, -14, 29, 21), col], [ell(-23, -1, 12, 7), col], [ell(23, -1, 12, 7), col], [ell(-14, -33, 11, 11), col], [ell(14, -33, 11, 11), col]], 4);
  c.fillStyle = '#fff'; c.fill(ell(-14, -34, 7, 7)); c.fill(ell(14, -34, 7, 7)); c.fillStyle = INK; c.fill(ell(-13, -34, 3.6, 4.4)); c.fill(ell(15, -34, 3.6, 4.4));
  c.fillStyle = shade(col, .6); c.fill(ell(0, -7, 17, 10)); if (jump) group(c, [[ell(0, -17, 9, 6), '#7A1F2B']], 2.4); else line(c, P('M-13,-17Q0,-7 13,-17'), INK, 3.2); c.restore();
}
const SEAT = S => [[0, S.p.top + 6, 1], [-128, 176, 0], [128, 176, 0], [-52, S.p.top + 24, 1], [54, S.p.top + 24, 1], [-88, 160, 0], [90, 160, 0], [0, S.p.top - 32, 1], [-150, 208, 0], [150, 208, 0], [-26, S.p.top - 66, 1], [28, S.p.top - 66, 1], [0, 190, 0], [-60, 200, 0], [60, 200, 0]];
const fxRule = {
  pose(t, S) {
    const k = actK(S, t), T = TRIG[S.r.when], n = past(S, t).length, out = { ex: { ...T.ex(k) } }, late = t > S.T - 1.6 && !S.live;
    if (S.r.when === 'tilt') out.r = .34 * k * (S.r.mode === 'dont' ? 1 : n % 2 ? 1 : -1); else if (S.r.when !== 'blink') out.dy = -7 * k;
    if (S.r.mode === 'dont' && !S.hits.some(h => h[0] - .12 < t)) { out.ex = { eyes: S.r.when === 'blink' ? 'wide' : t % 2.7 < .14 ? 'closed' : 'normal', mouth: S.r.when === 'smile' && t % 3 > 2 ? 'wobble' : t % 3.4 > 2.2 ? 'wobble' : 'press', brow: 6, lookX: Math.sin(t * 1.3) * 5 }; if (late) out.ex = { eyes: 'happy', mouth: 'grin', brow: 6 }; }
    else if (late && k < .1) out.ex = { eyes: 'happy', mouth: 'grin', brow: 6 };
    return out;
  },
  front(c, S, t) {
    const o = S.o, k = actK(S, t), when = S.r.when, th = S.r.then, dont = S.r.mode === 'dont', hits = past(S, t), ks = S.s * S.r.size;
    if (th === 'frogs' || th === 'mine') {
      const seats = SEAT(S), L = []; hits.forEach(([h], i) => { const m = dont ? 9 : 2; for (let j = 0; j < m; j++) L.push([h + j * (dont ? .07 : .12), i * 2 + j]); });
      const from = when === 'mouth' || when === 'loud' ? { x: o.hx, y: o.hy + 54 * S.s } : { x: 200, y: S.H + 40 };
      for (const [h, id] of L) { if (t < h) continue; const st = seats[id % seats.length], a = st[2] ? S.onHead(st[0], st[1]) : { x: o.bx + st[0] * S.s, y: o.by + st[1] * S.s }, u = seg(t, h, h + .6), e = u, x = lerp(from.x, a.x, e), y = lerp(from.y, a.y, e) - Math.sin(u * 3.14) * 130 * S.s, sq = u < 1 ? 1 : 1 - .3 * Math.exp(-(t - h - .6) * 7) * Math.cos((t - h - .6) * 18); if (id >= seats.length && u >= 1) continue; c.save(); c.translate(x, y); c.scale(1, sq); const g = ks * (.5 + .5 * Math.min(1, u * 2.5)) * .95, a0 = u < 1 ? Math.sin(u * 6) * .5 * (id % 2 ? 1 : -1) : (st[2] ? o.r : 0); if (th === 'mine') { const A = S.r.art, z = 84 * g / Math.max(A.width, A.height); c.rotate(u < 1 ? a0 * .8 : a0 + (rnd(id) - .5) * .5); c.drawImage(A, -A.width * z / 2, u < 1 ? -A.height * z / 2 : -A.height * z * .94, A.width * z, A.height * z); } else frog(c, 0, 0, g, a0, u < 1, id % 3 === 2 ? shade2(S.r.color) : S.r.color); c.restore(); }
    }
  },
  hud(c, S, t) {
    if (t < 2 && S.dare) return; const end = S.fail(t) ? 0 : S.T - 1.6; if (!end || (t > end && !S.live)) return; const T = TRIG[S.r.when];
    if (S.r.mode === 'dont') { const n = Math.max(1, Math.ceil((end - t) * S.r.seconds / 10)); word(c, `Don't ${T.not}`, 200, S.hudY - 12, 25); word(c, String(n), 200, S.hudY + 28, 44, '#FFE066', INK, 11); return; }
    const hits = past(S, t), n = hits.length; if (!n) return word(c, T.go, 200, S.hudY, 32); const q = t - hits.at(-1)[0], u = 1 + .5 * Math.exp(-q * 9); c.save(); c.translate(200, S.hudY); c.scale(u, u); word(c, String(S.count(n)), 0, 0, 58, '#FFE066', INK, 13); c.restore();
  },
  badge(S) { const n = S.count(S.hits.length), o = THEN[S.r.then].one; if (S.r.mode === 'dont') return S.hits.length ? `Lasted ${Math.max(1, Math.round(S.hits[0][0] * S.r.seconds / 10))} seconds` : 'Made it!'; return o === 'size' ? `Head size ${n}` : n === 0 ? `No ${o}s. Again!` : `${n} ${o}${n === 1 ? '' : 's'}!`; },
};
FX.rule = fxRule;

/* ---------- The page ---------- */
const EXAMPLES = {
  frogs: { who: 'sam', r: { fx: 'rule', when: 'mouth', then: 'frogs', mode: 'do', dare: 'How many frogs can you get?', color: '#5CCB5F' }, cy: .5 },
  cat: { who: 'maya', r: { fx: 'cat', dare: "Don't wake the cat", color: '#FFA94D' }, cy: .52 },
  weather: { who: 'zoe', r: { fx: 'weather', dare: 'Get your weather. Act it out', color: '#FFFFFF', prop: '#FFD23F', prop2: '#FF5C6C' }, res: WX, cy: .54 },
};
const LOOP = 10.5, REST = 6; // REST is a moment with something happening in every example.
const button = document.querySelector('.vs-pause'), visible = new Set(), clocks = new Map();
let turn = null, last = 0, frame = 0, paused = matchMedia('(prefers-reduced-motion: reduce)').matches;

function paint(canvas) {
  const x = EXAMPLES[canvas.dataset.challenge], box = canvas.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), w = Math.round(box.width * d), h = Math.round(box.height * d), t = clocks.get(canvas);
  if (!w || !h) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  render(canvas, { r: { size: 1, seconds: 10, ...x.r }, who: x.who, res: x.res?.[Math.floor(t / LOOP) % x.res.length], cy: x.cy, minTop: 50 }, Math.min(t % LOOP, 10), 'play');
}
/* The big one always plays. The small ones take turns, so they never compete. */
const small = [...document.querySelectorAll('canvas[data-challenge]')].filter(canvas => !canvas.closest('.vs-big'));
function playing() {
  const ready = small.filter(canvas => visible.has(canvas));
  if (!ready.includes(turn)) begin(ready[0]);
  else if (clocks.get(turn) % LOOP > LOOP - .1 && ready.length > 1) begin(ready[(ready.indexOf(turn) + 1) % ready.length]);
  return [...visible].filter(canvas => canvas === turn || !small.includes(canvas));
}
// Whoever goes next starts from the top, with the next surprise. Whoever just finished rests on a good moment.
function begin(canvas) {
  if (turn) { clocks.set(turn, Math.floor(clocks.get(turn) / LOOP) * LOOP + REST); paint(turn); }
  turn = canvas || null; if (turn) clocks.set(turn, (Math.floor(clocks.get(turn) / LOOP) + 1) * LOOP);
}
function tick(now) {
  const step = last ? Math.min(.1, (now - last) / 1000) : 0; last = now;
  for (const canvas of playing()) { clocks.set(canvas, clocks.get(canvas) + step); paint(canvas); }
  frame = requestAnimationFrame(tick);
}
function run() { cancelAnimationFrame(frame); last = 0; button.setAttribute('aria-pressed', String(paused)); if (!paused && visible.size) frame = requestAnimationFrame(tick); }
document.fonts.load('20px Jua').finally(() => {
  const all = [...document.querySelectorAll('canvas[data-challenge]')], watch = new IntersectionObserver(entries => { for (const e of entries) visible[e.isIntersecting ? 'add' : 'delete'](e.target); run(); });
  for (const canvas of all) { clocks.set(canvas, REST); paint(canvas); watch.observe(canvas); }
  button.hidden = false; button.addEventListener('click', () => { paused = !paused; run(); }); addEventListener('resize', () => all.forEach(paint));
});
