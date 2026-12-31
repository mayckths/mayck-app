// Slow Impossible: five isometric sculptures in slow motion. Plain ES module, no build step.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);
const $ = (id) => document.getElementById(id);
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- The five pieces: name, palette (sky top/bottom, the three face tones, accent, text) ----------
const PIECES = [
  { name: 'The triangle that is not', sky: [0x1b1f5e, 0x3a2a7a], top: 0xffd9a0, left: 0xff7a59, right: 0xb23a6b, accent: 0x7df9ff, ink: 0xffffff, note: 0 },
  { name: 'Stairs without an end',    sky: [0xf2b441, 0xf28f3b], top: 0xfff4d6, left: 0x1f8a8a, right: 0x14425c, accent: 0xff4d6d, ink: 0x14213d, note: 2 },
  { name: 'The breathing city',       sky: [0x0c0c14, 0x1d1033], top: 0xf6f6ff, left: 0xff3cac, right: 0x2b86c5, accent: 0xffe66d, ink: 0xffffff, note: 4 },
  { name: 'Clockwork gates',          sky: [0xbfe8d9, 0x8fd0c5], top: 0xfffaf0, left: 0xef5d60, right: 0x2d3a6b, accent: 0xffb703, ink: 0x1b2a41, note: 7 },
  { name: 'A tower that turns',       sky: [0xf6c1d0, 0xc9a7eb], top: 0xffffff, left: 0x7b6cf6, right: 0x3d2c8d, accent: 0xff8552, ink: 0x2a1b4a, note: 9 },
];
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const SPACING = 36;                                        // distance between pieces
const UP = new THREE.Vector3(-1, 2, -1).normalize();       // "up the screen" in world space
const VIEW = new THREE.Vector3(1, 1, 1).normalize();       // toward the camera

// ---------- Renderer ----------
const canvas = $('stage');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
catch (e) { $('fail').hidden = false; throw e; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 800);
function resize() {
  const w = window.innerWidth, h = window.innerHeight, a = w / h;
  renderer.setSize(w, h, false);
  const half = a < 1 ? 9.5 / a : 11;                       // fit the piece to the narrow side
  camera.left = -half * a; camera.right = half * a; camera.top = half; camera.bottom = -half;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- One shader for everything: each face takes one of three tones, by the way it points ----------
const tones = { uTop: { value: new THREE.Color() }, uLeft: { value: new THREE.Color() }, uRight: { value: new THREE.Color() } };
const glow = { uTop: { value: new THREE.Color() }, uLeft: { value: new THREE.Color() }, uRight: { value: new THREE.Color() } };
const vertexShader = `
  varying vec3 vN;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vN = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
  }`;
const fragmentShader = `
  uniform vec3 uTop; uniform vec3 uLeft; uniform vec3 uRight;
  varying vec3 vN;
  void main() {
    vec3 n = abs(normalize(vN));
    n = n * n;
    gl_FragColor = vec4((uTop * n.y + uLeft * n.x + uRight * n.z) / (n.x + n.y + n.z), 1.0);
    #include <colorspace_fragment>
  }`;
const solid = new THREE.ShaderMaterial({ uniforms: tones, vertexShader, fragmentShader });
const bright = new THREE.ShaderMaterial({ uniforms: glow, vertexShader, fragmentShader });

const cube = new THREE.BoxGeometry(1, 1, 1);
const ball = new THREE.SphereGeometry(0.5, 20, 14);
const o3 = new THREE.Object3D();
function box(parent, w, h, d, x, y, z, material = solid) {
  const m = new THREE.Mesh(cube, material);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function sphere(parent, r, material = bright) {
  const m = new THREE.Mesh(ball, material);
  m.scale.setScalar(r * 2);
  parent.add(m);
  return m;
}
const pieces = PIECES.map((p, i) => {
  const g = new THREE.Group();
  g.position.copy(UP).multiplyScalar(-i * SPACING);       // each next piece sits further down the screen
  scene.add(g);
  return { ...p, group: g, update: () => {} };
});
let pulse = 0;       // a tap sends this to 1; it fades and everything swells with it

// I. A triangle of three straight bars. From this one angle the far end lands exactly on the near end.
(function triangle() {
  const P = pieces[0], L = 7, g = new THREE.Group();
  g.scale.setScalar(1.3);
  g.position.set(-L * 0.62 * 1.3, -L * 0.42 * 1.3, -L * 0.1 * 1.3);
  P.group.add(g);
  const cells = [];
  for (let i = 0; i <= L; i++) cells.push([i, 0, 0]);
  for (let i = 1; i <= L; i++) cells.push([L, i, 0]);
  for (let i = 1; i <= L; i++) cells.push([L, L, i]);
  const bars = new THREE.InstancedMesh(cube, solid, cells.length);
  g.add(bars);
  const riders = [0, 1, 2, 3].map(() => sphere(g, 0.3));
  const moons = [0, 1, 2, 3, 4, 5].map(() => box(P.group, 0.5, 0.5, 0.5, 0, 0, 0, bright));
  P.update = (t) => {
    cells.forEach(([x, y, z], i) => {
      const s = 1 + pulse * 0.18 * Math.sin(i * 0.9 - t * 6);
      o3.position.set(x, y, z); o3.scale.setScalar(s); o3.rotation.set(0, 0, 0); o3.updateMatrix();
      bars.setMatrixAt(i, o3.matrix);
    });
    bars.instanceMatrix.needsUpdate = true;
    riders.forEach((r, i) => {
      const s = ((t * 1.6 + (i * 3 * L) / riders.length) % (3 * L) + 3 * L) % (3 * L);
      const x = Math.min(s, L), y = clamp(s - L, 0, L), z = clamp(s - 2 * L, 0, L);
      r.position.set(x, y, z).addScaledVector(VIEW, 0.95);   // nudged toward the eye, so the jump home is invisible
    });
    moons.forEach((m, i) => {
      const a = t * 0.35 + (i / moons.length) * TAU;
      m.position.set(Math.cos(a) * 7.5, Math.sin(a * 2 + i) * 1.2 - 1, Math.sin(a) * 7.5);
      m.rotation.set(t * 0.6 + i, t * 0.4, 0);
    });
    P.group.position.y += 0;   // (bobbing is applied to every piece below)
  };
})();

// II. Sixteen steps that climb all the way round and arrive where they began.
(function stairs() {
  const P = pieces[1], g = new THREE.Group();
  g.scale.setScalar(1.7);
  g.position.set(-3.3, -3.6, -3.3);
  P.group.add(g);
  const flights = [[1, 0, 6], [0, 1, 6], [-1, 0, 2], [0, -1, 2]], steps = [];
  let x = 0, z = 0;
  for (const [dx, dz, n] of flights) for (let i = 0; i < n; i++) { steps.push([x, steps.length * 0.25, z]); x += dx; z += dz; }
  steps.push([x, steps.length * 0.25, z]);                 // the unseen 17th step: on screen it is the 1st
  const N = steps.length - 1;
  const mesh = new THREE.InstancedMesh(cube, solid, N);
  g.add(mesh);
  const hoppers = [0, 1, 2, 3, 4].map(() => box(g, 0.42, 0.42, 0.42, 0, 0, 0, bright));
  const halo = [0, 1, 2].map((i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(7 + i * 0.9, 0.07, 6, 60), solid); r.rotation.x = Math.PI / 2; P.group.add(r); return r; });
  P.update = (t) => {
    for (let i = 0; i < N; i++) {
      const [sx, sy, sz] = steps[i];
      o3.position.set(sx, sy - 0.5 + pulse * 0.25 * Math.sin(i * 0.8 - t * 7), sz); o3.scale.set(1, 1, 1); o3.rotation.set(0, 0, 0); o3.updateMatrix();
      mesh.setMatrixAt(i, o3.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    hoppers.forEach((h, i) => {
      const s = ((t * 1.5 + (i * N) / hoppers.length) % N + N) % N, k = Math.floor(s), f = ease(s - k);
      const a = steps[k], b = steps[k + 1], hop = Math.sin(f * Math.PI);
      h.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + 0.21 + hop * 0.55, a[2] + (b[2] - a[2]) * f);
      h.rotation.set(0, f * Math.PI / 2, 0);
      h.scale.set(0.42 - hop * 0.06, 0.42 + hop * 0.12, 0.42 - hop * 0.06);
    });
    halo.forEach((r, i) => { r.rotation.z = t * (0.2 + i * 0.07) * (i % 2 ? -1 : 1); r.position.y = Math.sin(t * 0.6 + i * 2) * 2.5; r.rotation.x = Math.PI / 2 + Math.sin(t * 0.3 + i) * 0.25; });
  };
})();

// III. A block of towers that rise and fall like breath.
(function city() {
  const P = pieces[2], n = 9, gap = 1.12;
  const mesh = new THREE.InstancedMesh(cube, solid, n * n);
  P.group.add(mesh);
  const sparks = new THREE.InstancedMesh(cube, bright, 14);
  P.group.add(sparks);
  P.update = (t) => {
    let s = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = (i - (n - 1) / 2) * gap, z = (j - (n - 1) / 2) * gap, d = Math.hypot(x, z);
      const h = 2.6 + Math.sin(d * 1.1 - t * 1.4) * 1.5 + Math.sin(x * 0.9 + t * 0.7) * 0.7 + pulse * 2.2 * Math.sin(d * 1.6 - t * 9);
      o3.position.set(x, h / 2 - 3.2, z); o3.scale.set(0.92, Math.max(0.2, h), 0.92); o3.rotation.set(0, 0, 0); o3.updateMatrix();
      mesh.setMatrixAt(i * n + j, o3.matrix);
      if ((i * 7 + j * 3) % 6 === 0 && s < 14) {
        o3.position.set(x, h - 3.2 + 0.9 + Math.sin(t * 2 + i + j) * 0.25, z); o3.scale.setScalar(0.3); o3.rotation.set(t + i, t * 0.7 + j, 0); o3.updateMatrix();
        sparks.setMatrixAt(s++, o3.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true; sparks.instanceMatrix.needsUpdate = true;
  };
})();

// IV. Square gates, one inside the next, each turning a quarter at a time.
(function gates() {
  const P = pieces[3], rings = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(), s = 1.4 + i * 1.05, th = 0.34;
    box(g, s * 2 + th, th, th, 0, s, 0); box(g, s * 2 + th, th, th, 0, -s, 0);
    box(g, th, s * 2 - th, th, s, 0, 0); box(g, th, s * 2 - th, th, -s, 0, 0);
    P.group.add(g);
    rings.push(g);
  }
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.9), bright);
  P.group.add(heart);
  const moons = [0, 1, 2].map(() => sphere(P.group, 0.28));
  P.update = (t) => {
    rings.forEach((g, i) => {
      const u = t * 0.45 - i * 0.22, q = Math.floor(u), turn = (q + ease(clamp((u - q) * 1.6, 0, 1))) * (Math.PI / 2);
      g.rotation.set(i % 3 === 0 ? turn : 0, i % 3 === 1 ? turn : Math.PI / 4, i % 3 === 2 ? turn : 0);
      g.scale.setScalar(1 + pulse * 0.12 * Math.sin(i - t * 8));
    });
    heart.rotation.set(t * 0.7, t, 0);
    heart.scale.setScalar(1 + Math.sin(t * 2) * 0.12 + pulse * 0.5);
    moons.forEach((m, i) => { const a = t * 0.8 + (i * TAU) / 3; m.position.set(Math.cos(a) * 3.2, Math.sin(a * 1.5) * 3, Math.sin(a) * 3.2); });
  };
})();

// V. A tower of slabs; a slow twist travels up through it.
(function tower() {
  const P = pieces[4], n = 22;
  const mesh = new THREE.InstancedMesh(cube, solid, n);
  P.group.add(mesh);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.8, 4), bright);
  P.group.add(cap);
  const birds = new THREE.InstancedMesh(cube, bright, 10);
  P.group.add(birds);
  P.update = (t) => {
    for (let i = 0; i < n; i++) {
      const w = 3.4 - i * 0.07 + Math.sin(t * 1.1 - i * 0.5) * 0.35 + pulse * 0.6 * Math.sin(i - t * 8);
      o3.position.set(0, i * 0.56 - 6.4, 0); o3.scale.set(w, 0.5, w);
      o3.rotation.set(0, Math.sin(t * 0.7 - i * 0.28) * 1.4, 0); o3.updateMatrix();
      mesh.setMatrixAt(i, o3.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    cap.position.set(0, n * 0.56 - 5.2 + Math.sin(t * 1.3) * 0.4, 0);
    cap.rotation.y = t * 0.9;
    for (let i = 0; i < 10; i++) {
      const a = t * 0.5 + i * 0.63, r = 5 + Math.sin(i * 2.1) * 1.3;
      o3.position.set(Math.cos(a) * r, ((i * 1.37 + t * 0.8) % 14) - 7, Math.sin(a) * r);
      o3.scale.set(0.5, 0.08, 0.25); o3.rotation.set(0, -a, Math.sin(t * 6 + i) * 0.6); o3.updateMatrix();
      birds.setMatrixAt(i, o3.matrix);
    }
    birds.instanceMatrix.needsUpdate = true;
  };
})();

// Dust that drifts up past everything.
const DUST = 160, dustPos = new Float32Array(DUST * 3), dustSeed = new Float32Array(DUST * 3);
for (let i = 0; i < DUST * 3; i++) dustSeed[i] = Math.random();
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dustMat = new THREE.PointsMaterial({ size: 1.5 * Math.min(window.devicePixelRatio || 1, 2), sizeAttenuation: false, transparent: true, opacity: 0.7 });
const dust = new THREE.Points(dustGeo, dustMat);
dust.frustumCulled = false;
scene.add(dust);

// ---------- Where you are ----------
const nav = { pos: 0, target: 0, drag: 0, peek: 0, peekTarget: 0, idle: 0 };
const focus = new THREE.Vector3(), side = new THREE.Vector3(), cA = new THREE.Color(), cB = new THREE.Color();
const css = document.documentElement.style;
let shown = -1;
function mix(key, a, b, k, sub) {
  const va = sub === undefined ? a[key] : a[key][sub], vb = sub === undefined ? b[key] : b[key][sub];
  return cA.setHex(va).lerp(cB.setHex(vb), k);
}
function paint(p) {
  const i = clamp(Math.floor(p), 0, PIECES.length - 1), j = Math.min(i + 1, PIECES.length - 1), k = ease(clamp(p - i, 0, 1));
  const a = PIECES[i], b = PIECES[j];
  tones.uTop.value.copy(mix('top', a, b, k)); tones.uLeft.value.copy(mix('left', a, b, k)); tones.uRight.value.copy(mix('right', a, b, k));
  const acc = mix('accent', a, b, k);
  glow.uTop.value.copy(acc).lerp(cB.setHex(0xffffff), 0.45); glow.uLeft.value.copy(acc); glow.uRight.value.copy(acc).multiplyScalar(0.72);
  dustMat.color.copy(acc);
  css.setProperty('--accent', '#' + acc.getHexString());
  css.setProperty('--bg-top', '#' + mix('sky', a, b, k, 0).getHexString());
  css.setProperty('--bg-bottom', '#' + mix('sky', a, b, k, 1).getHexString());
  css.setProperty('--ink', '#' + mix('ink', a, b, k).getHexString());
  const now = Math.round(clamp(p, 0, PIECES.length - 1));
  if (now !== shown) {
    shown = now;
    $('title').textContent = PIECES[now].name;
    $('count').textContent = `${ROMAN[now]} / ${ROMAN[PIECES.length - 1]}`;
    [...$('dots').children].forEach((d, n) => d.setAttribute('aria-current', String(n === now)));
    chord(PIECES[now].note);
  }
}
function go(n) { nav.target = clamp(n, 0, PIECES.length - 1); nav.idle = 0; }

PIECES.forEach((p, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', `${ROMAN[i]}. ${p.name}`);
  b.innerHTML = '<i></i>';
  b.addEventListener('click', () => go(i));
  $('dots').append(b);
});

// ---------- Touch: swipe to travel, drag sideways to peek, tap to ring ----------
let ptr = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: '', t: performance.now() };
  nav.idle = 0;
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  if (!ptr.mode && Math.hypot(dx, dy) > 10) ptr.mode = Math.abs(dx) > Math.abs(dy) ? 'peek' : 'travel';
  if (ptr.mode === 'peek') nav.peekTarget = clamp(dx / window.innerWidth, -1, 1) * 1.1;
  if (ptr.mode === 'travel') nav.drag = clamp(-dy / (window.innerHeight * 0.55), -1, 1);
});
function release(e) {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (!ptr.mode && e.type === 'pointerup' && performance.now() - ptr.t < 500) ring();
  if (ptr.mode === 'travel') {
    const landed = nav.target + nav.drag;
    nav.pos = clamp(landed, -0.3, PIECES.length - 0.7);
    go(Math.abs(nav.drag) > 0.16 ? nav.target + Math.sign(nav.drag) : nav.target);
  }
  nav.drag = 0; nav.peekTarget = 0; ptr = null;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (Math.abs(e.deltaY) > 12 && performance.now() - (go.t || 0) > 600) { go.t = performance.now(); go(nav.target + Math.sign(e.deltaY)); } }, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'PageDown') go(nav.target + 1);
  else if (e.key === 'ArrowUp' || e.key === 'PageUp') go(nav.target - 1);
  else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); ring(); }
});
function ring() { pulse = 1; nav.idle = 0; bell(PIECES[shown < 0 ? 0 : shown].note + [0, 7, 12, 4][(Math.random() * 4) | 0], 0.16); }

// ---------- Sound: a soft drone and bells, only after you ask for it ----------
let ac = null, master = null, soundOn = false, drone = [];
const hz = (semi) => 146.83 * Math.pow(2, semi / 12);      // around D3
function bell(semi, vol = 0.1, delay = 0) {
  if (!ac || !soundOn) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o2.type = 'sine'; o.frequency.value = hz(semi + 12); o2.frequency.value = hz(semi + 12) * 2.76;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
  const g2 = ac.createGain(); g2.gain.value = 0.18;
  o.connect(g); o2.connect(g2).connect(g); g.connect(master);
  o.start(t); o2.start(t); o.stop(t + 2.7); o2.stop(t + 2.7);
}
function chord(semi) {
  if (!ac || !soundOn) return;
  drone.forEach((o, i) => o.frequency.setTargetAtTime(hz(semi - 12 + [0, 7, 12][i]) * (1 + (i - 1) * 0.003), ac.currentTime, 1.2));
  bell(semi, 0.09); bell(semi + 7, 0.07, 0.25); bell(semi + 12, 0.06, 0.5);
}
$('sound').addEventListener('click', (e) => {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.connect(ac.destination);
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; f.connect(master);
      drone = [0, 7, 12].map((s, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = i === 2 ? 'sine' : 'triangle'; o.frequency.value = hz(s - 12); g.gain.value = 0.05; o.connect(g).connect(f); o.start(); return o; });
    }
    ac.resume?.();
    soundOn = !soundOn;
    master.gain.setTargetAtTime(soundOn ? 1 : 0, ac.currentTime, 0.2);
    if (soundOn) chord(PIECES[Math.max(0, shown)].note);
  } catch (err) { soundOn = false; }
  e.currentTarget.setAttribute('aria-pressed', String(soundOn));
  e.currentTarget.textContent = soundOn ? 'Sound on' : 'Sound off';
});

// ---------- Loop ----------
const clock = new THREE.Clock();
let time = 0, nextBell = 3;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  pulse = Math.max(0, pulse - dt * 0.9);
  time += dt * (calm ? 0.35 : 1) * (1 + pulse * 1.8);

  // Left alone, it wanders on by itself.
  nav.idle += dt;
  if (!calm && !ptr && nav.idle > 22) { nav.idle = 0; nav.target = (nav.target + 1) % PIECES.length; }
  const want = nav.target + (ptr && ptr.mode === 'travel' ? nav.drag : 0);
  nav.pos += (want - nav.pos) * Math.min(1, dt * (ptr ? 14 : 2.6));
  nav.peek += (nav.peekTarget - nav.peek) * Math.min(1, dt * (nav.peekTarget ? 12 : 3.2));
  paint(nav.pos);

  focus.copy(UP).multiplyScalar(-nav.pos * SPACING);
  side.set(1, 1, 1).applyAxisAngle(THREE.Object3D.DEFAULT_UP, nav.peek).multiplyScalar(140);
  camera.position.copy(focus).add(side);
  camera.lookAt(focus);

  pieces.forEach((p, i) => {
    const near = Math.abs(i - nav.pos) < 1.4;
    p.group.visible = near;
    if (!near) return;
    p.group.position.copy(UP).multiplyScalar(-i * SPACING);
    p.group.position.y += Math.sin(time * 0.5 + i) * 0.35;
    p.update(time);
  });

  for (let i = 0; i < DUST; i++) {
    const a = dustSeed[i * 3], b = dustSeed[i * 3 + 1], c = dustSeed[i * 3 + 2];
    const rise = ((b + time * (0.01 + c * 0.02)) % 1) * 60 - 30;
    dustPos[i * 3] = focus.x + (a - 0.5) * 50 + UP.x * rise;
    dustPos[i * 3 + 1] = focus.y + UP.y * rise + (c - 0.5) * 6;
    dustPos[i * 3 + 2] = focus.z - (a - 0.5) * 50 + UP.z * rise;
  }
  dustGeo.attributes.position.needsUpdate = true;

  if (soundOn && (nextBell -= dt) <= 0) { nextBell = 2.5 + Math.random() * 4; bell(PIECES[Math.max(0, shown)].note + [0, 2, 4, 7, 9, 12, 14][(Math.random() * 7) | 0], 0.06); }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
window.slow = { nav, go };   // small handle for automated checks
frame();
