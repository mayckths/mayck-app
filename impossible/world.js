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
  { name: 'Cubes, or the holes they left',       sky: [0x0c0c14, 0x1d1033], top: 0xf6f6ff, left: 0xff3cac, right: 0x2b86c5, accent: 0xffe66d, ink: 0xffffff, note: 4 },
  { name: 'A cube with a wrong edge',          sky: [0xbfe8d9, 0x8fd0c5], top: 0xfffaf0, left: 0xef5d60, right: 0x2d3a6b, accent: 0xffb703, ink: 0x1b2a41, note: 7 },
  { name: 'Three kinds of down',       sky: [0xf6c1d0, 0xc9a7eb], top: 0xffffff, left: 0x7b6cf6, right: 0x3d2c8d, accent: 0xff8552, ink: 0x2a1b4a, note: 9 },
];
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const SPACING = 36;                                        // distance between pieces
const UP = new THREE.Vector3(-1, 2, -1).normalize();       // "up the screen" in world space
const VIEW = new THREE.Vector3(1, 1, 1).normalize();       // toward the camera

// ---------- Renderer ----------
const canvas = $('stage');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true }); }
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

// Every piece below uses the same trick Escher and Penrose used: seen from exactly this angle, moving one unit
// along x, y and z together lands on the same spot of the screen. So a path that ends at start + (k, k, k)
// looks closed, although in space it never meets.
const Q120 = new THREE.Quaternion().setFromAxisAngle(VIEW, TAU / 3);     // turns x into y, y into z, z into x

// A cube with only some of its camera-facing sides, for the places where the illusion has to be stitched.
function faces(list) {
  const quads = {
    x: [.5, -.5, -.5, .5, .5, -.5, .5, .5, .5, .5, -.5, .5],
    y: [-.5, .5, -.5, -.5, .5, .5, .5, .5, .5, .5, .5, -.5],
    z: [-.5, -.5, .5, .5, -.5, .5, .5, .5, .5, -.5, .5, .5],
  }, normals = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, pos = [], nor = [];
  for (const f of list) {
    const q = quads[f];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); nor.push(...normals[f]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return g;
}
const stitch = new THREE.ShaderMaterial({ uniforms: tones, vertexShader, fragmentShader, depthTest: false, side: THREE.DoubleSide });
const brightOnTop = new THREE.ShaderMaterial({ uniforms: glow, vertexShader, fragmentShader, depthTest: false });
function fill(mesh, cells) {
  cells.forEach(([x, y, z], i) => { o3.position.set(x, y, z); o3.scale.set(1, 1, 1); o3.rotation.set(0, 0, 0); o3.updateMatrix(); mesh.setMatrixAt(i, o3.matrix); });
  mesh.instanceMatrix.needsUpdate = true;
}

// I. The Penrose triangle: three straight bars at right angles. The third ends five units nearer the eye than
// the first begins, and the corner is stitched so each bar seems to pass behind the next.
(function triangle() {
  const P = pieces[0], L = 5, g = new THREE.Group();
  g.scale.setScalar(1.55);
  g.position.set(-L * 0.67 * 1.55, -L * 0.33 * 1.55, 0);
  P.group.add(g);
  const cells = [], armCells = [];
  for (let i = 0; i <= L; i++) cells.push([i, 0, 0]);
  for (let i = 1; i <= L; i++) cells.push([L, i, 0]);
  for (let i = 1; i < L; i++) armCells.push([0, 0, i]);
  const bars = new THREE.InstancedMesh(cube, solid, cells.length);
  fill(bars, cells);
  g.add(bars);
  // The third bar is a real arm on a hinge. The eye never moves; the arm swings a quarter turn about the upright
  // bar, and the triangle only exists while the arm rests where its end lines up with the start of bar one.
  const arm = new THREE.Group();
  arm.position.set(L, L, 0);
  g.add(arm);
  const armBars = new THREE.InstancedMesh(cube, solid, armCells.length);
  fill(armBars, armCells);
  arm.add(armBars);
  const corner = new THREE.Mesh(faces(['y', 'z']), solid);        // the closing corner, without the side that would cap bar one
  corner.position.set(0, 0, L);
  arm.add(corner);
  const plainEnd = box(arm, 1, 1, 1, 0, 0, L);                    // the same end as an ordinary cube, while the arm is away
  const patches = [1, 2].map((i) => {                             // the start of bar one, redrawn over the end of bar three
    const m = new THREE.Mesh(faces(['y', 'z']), stitch);
    m.position.set(i, 0, 0); m.renderOrder = 2;
    g.add(m);
    return m;
  });
  const riders = [0, 1, 2].map(() => sphere(g, 0.26, brightOnTop));
  const CYCLE = 17;
  let last = 0, flow = 0, auto = 0;
  P.update = (t) => {
    const dt = clamp(t - last, 0, 0.1); last = t;
    const u = t % CYCLE;                                          // closed for ten seconds, then away and back
    auto = u < 10 ? 0 : u < 11.8 ? ease((u - 10) / 1.8) : u < 15 ? 1 : 1 - ease((u - 15) / 2);
    const open = Math.max(auto, nav.arm), closed = open < 0.001;
    arm.rotation.y = open * Math.PI / 2;
    corner.visible = closed; plainEnd.visible = !closed;
    for (const m of patches) m.visible = closed;
    flow += dt * 1.3 * (closed ? 1 : Math.max(0, 1 - open * 6));  // the lights only run while the loop exists
    riders.forEach((r, i) => {
      const s = ((flow + (i * 3 * L) / riders.length) % (3 * L) + 3 * L) % (3 * L);
      if (s <= 2 * L) r.position.set(Math.min(s, L), clamp(s - L, 0, L), 0);
      else r.position.set(L + (s - 2 * L) * Math.sin(arm.rotation.y), L, (s - 2 * L) * Math.cos(arm.rotation.y));
      r.position.addScaledVector(VIEW, 0.9);
      r.material = closed ? brightOnTop : bright; r.renderOrder = closed ? 3 : 0;
      r.scale.setScalar(0.52 * (1 + pulse * 0.5));
    });
  };
})();

// II. The endless staircase: eighteen identical steps, each a little higher than the last, that close into a ring.
// Flights of 6, 6, 3 and 3 steps: the ring ends three units nearer the eye, which is exactly where it began on screen.
(function stairs() {
  const P = pieces[1], g = new THREE.Group(), RISE = 1 / 6, K = 1.5;
  g.scale.setScalar(K);
  g.position.set(-3.4 * K, -1.2 * K, -2.6 * K);
  P.group.add(g);
  const flights = [[1, 0, 6], [0, 1, 6], [-1, 0, 3], [0, -1, 3]], steps = [];
  let x = 0, z = 0;
  for (const [dx, dz, n] of flights) for (let i = 0; i < n; i++) { steps.push([x, steps.length * RISE, z]); x += dx; z += dz; }
  steps.push([x, steps.length * RISE, z]);                 // the unseen 19th step: on screen it is the 1st
  const N = steps.length - 1;
  const mesh = new THREE.InstancedMesh(cube, solid, N);
  steps.slice(0, N).forEach(([sx, sy, sz], i) => { o3.position.set(sx, sy - 0.35, sz); o3.scale.set(1, 0.7, 1); o3.rotation.set(0, 0, 0); o3.updateMatrix(); mesh.setMatrixAt(i, o3.matrix); });
  g.add(mesh);
  const hoppers = [0, 1, 2, 3, 4, 5].map(() => box(g, 0.4, 0.4, 0.4, 0, 0, 0, bright));
  P.update = (t) => {
    hoppers.forEach((h, i) => {
      const s = ((t * 1.5 + (i * N) / hoppers.length) % N + N) % N, k = Math.floor(s), f = ease(s - k);
      const a = steps[k], b = steps[k + 1], hop = Math.sin(f * Math.PI);
      h.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + 0.2 + hop * (0.5 + pulse * 0.8), a[2] + (b[2] - a[2]) * f);
      h.rotation.set(0, f * Math.PI / 2, 0);
      h.scale.set(0.4 - hop * 0.06, 0.4 + hop * 0.12, 0.4 - hop * 0.06);
    });
  };
})();

// III. Convex and concave: a stepped corner of cubes, seen dead-on, is a flat pattern of diamonds. With the pale
// faces on top you read cubes; turn it a sixth of a circle and the same pattern becomes hollow corners.
(function convexConcave() {
  const P = pieces[2], g = new THREE.Group(), n = 5, cells = [];
  g.scale.setScalar(2.0);
  P.group.add(g);
  for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) for (let k = 0; k < n - i - j; k++) cells.push([i, j, k]);
  // Faces keep their own tone as the block turns, so the "lit from above" cue flips with it.
  const fixedTone = new THREE.ShaderMaterial({ uniforms: tones, vertexShader: vertexShader.replace('normalize(mat3(m) * normal)', 'normal'), fragmentShader });
  const fixedGlow = new THREE.ShaderMaterial({ uniforms: glow, vertexShader: vertexShader.replace('normalize(mat3(m) * normal)', 'normal'), fragmentShader });
  const mesh = new THREE.InstancedMesh(cube, fixedTone, cells.length);
  fill(mesh, cells);
  g.add(mesh);
  const hoppers = [0, 1, 2, 3].map(() => box(g, 0.36, 0.36, 0.36, 0, 0, 0, fixedGlow));
  P.update = (t) => {
    const u = t * 0.13, q = Math.floor(u), turn = (q + ease(clamp((u - q) * 2.2, 0, 1))) * (TAU / 6);
    g.quaternion.setFromAxisAngle(VIEW, turn);
    hoppers.forEach((h, i) => {                                   // each one walks a row of tops, down and back
      const span = n - 1 - i, v = ((t * 1.1 + i * 1.9) % (span * 2 || 1)), s = span ? (v < span ? v : span * 2 - v) : 0;
      const a = Math.min(Math.floor(s), Math.max(span - 1, 0)), f = ease(s - a), hop = Math.sin(f * Math.PI) * (0.4 + pulse * 0.7);
      h.position.set(a + f, n - 1 - i - (a + f) + 0.68 + hop, i);
      h.rotation.set(0, f * Math.PI / 2, 0);
    });
  };
})();

// IV. The impossible cube: an honest frame that turns all the way round, with two rules broken. Whichever upright
// is farthest from you is drawn in front of the two near top bars, and the two far bottom bars are drawn in front
// of the nearest upright. Nothing is drawn twice: the near bars are simply not painted where the far ones show
// (a stencil mask), so every joint stays clean. The roles hand over while the bars sit on the outline.
(function wrongCube() {
  const P = pieces[3], g = new THREE.Group(), S = 3.1, th = 0.8;
  P.group.add(g);
  const shader = { uniforms: tones, vertexShader, fragmentShader };
  // The mask uses the very same shader as the bars, so its depth matches theirs bit for bit.
  const mark = (bit) => new THREE.ShaderMaterial({ ...shader, colorWrite: false, depthWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilRef: bit, stencilWriteMask: bit, stencilZPass: THREE.ReplaceStencilOp });
  const yield_ = (bit) => new THREE.ShaderMaterial({ ...shader, stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: bit, stencilFuncMask: bit, stencilWriteMask: 0 });
  const markUpright = mark(1), markBottom = mark(2), topYields = yield_(1), uprightYields = yield_(2);
  const bars = [];
  const add = (kind, key, w, h, d, x, y, z) => {
    const mesh = box(g, w, h, d, x, y, z), ghost = box(g, w, h, d, x, y, z, kind === 'upright' ? markUpright : markBottom);
    ghost.renderOrder = 1; ghost.visible = false;
    bars.push({ kind, key, mesh, ghost });
  };
  for (const a of [-S, S]) {
    for (const b of [-S, S]) add('upright', a + ',' + b, th, S * 2 + th, th, a, 0, b);
    add('topX', a, S * 2 - th, th, th, 0, S, a); add('topZ', a, th, th, S * 2 - th, a, S, 0);
    add('botX', a, S * 2 - th, th, th, 0, -S, a); add('botZ', a, th, th, S * 2 - th, a, -S, 0);
  }
  P.update = (t) => {
    const a = t * 0.22 + 0.35, c = Math.cos(a), s = Math.sin(a);
    g.rotation.y = a;
    g.scale.setScalar(1 + pulse * 0.05);
    let fx = S, fz = S, least = Infinity;                         // find the corner farthest from the eye
    for (const x of [-S, S]) for (const z of [-S, S]) { const depth = x * (c - s) + z * (s + c); if (depth < least) { least = depth; fx = x; fz = z; } }
    for (const b of bars) {
      const farUpright = b.kind === 'upright' && b.key === fx + ',' + fz;
      const nearUpright = b.kind === 'upright' && b.key === -fx + ',' + -fz;
      const farBottom = (b.kind === 'botX' && b.key === fz) || (b.kind === 'botZ' && b.key === fx);
      const nearTop = (b.kind === 'topX' && b.key === -fz) || (b.kind === 'topZ' && b.key === -fx);
      b.ghost.visible = farUpright || farBottom;
      b.mesh.material = nearTop ? topYields : nearUpright ? uprightYields : solid;
      b.mesh.renderOrder = nearTop || nearUpright ? 2 : 0;
    }
  };
})();

// V. One staircase, two kinds of down. Each flight is climbed by two walkers: one stands on the treads, the other
// on the risers, and both are upright as far as they are concerned. Three flights give three gravities.
(function relativity() {
  const P = pieces[4], g = new THREE.Group(), n = 7, FIRST = 2, arms = [];   // walkers stay off the first steps, where the three flights overlap
  g.scale.setScalar(1.0);
  P.group.add(g);
  const q = new THREE.Quaternion();
  function walker(parent, sideways) {
    const w = new THREE.Group(), inner = new THREE.Group();
    box(inner, 0.3, 0.5, 0.3, 0, 0.25, 0, bright);
    const head = sphere(inner, 0.17); head.position.y = 0.68;
    inner.scale.setScalar(1.35);
    if (sideways) inner.rotation.z = -Math.PI / 2;                // this one's "up" is the flight's +x
    w.add(inner);
    parent.add(w);
    return w;
  }
  for (let k = 0; k < 3; k++) {
    const arm = new THREE.Group();
    arm.quaternion.copy(q);
    const cells = [];
    for (let i = 0; i < n; i++) for (const z of [0, 1]) { cells.push([i, -i, z]); cells.push([i, -i - 1, z]); }
    const m = new THREE.InstancedMesh(cube, solid, cells.length);
    fill(m, cells);
    arm.add(m);
    g.add(arm);
    arms.push({ k, onTreads: [walker(arm, false)], onRisers: [walker(arm, true)] });   // one per lane, so they never meet
    q.premultiply(Q120);
  }
  const walk = (w, t, lane, up) => {
    const span = n - 1 - FIRST, u = ((t % (span * 2)) + span * 2) % (span * 2), s = u < span ? u : span * 2 - u;
    const j = Math.min(Math.floor(s), span - 1), f = ease(s - j), at = FIRST + j + f;
    const hop = Math.sin(f * Math.PI) * (0.95 + pulse * 0.5);     // high enough to clear the corner of the step
    if (up === 'y') w.position.set(at, -at + 0.5 + hop, lane);
    else w.position.set(at + 0.5 + hop, -at, lane);
  };
  P.update = (t) => {
    P.group.quaternion.setFromAxisAngle(VIEW, t * 0.07);          // turning about the line of sight: no "up" is the real one
    for (const { k, onTreads, onRisers } of arms) {
      onTreads.forEach((w) => walk(w, t * 1.1 + k * 1.7, 0, 'y'));
      onRisers.forEach((w) => walk(w, t * 0.9 + k * 2.3 + 2.5, 1, 'x'));
    }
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
const nav = { pos: 0, target: 0, drag: 0, peek: 0, peekTarget: 0, idle: 0, arm: 0, armTarget: 0 };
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
  if (ptr.mode === 'peek') {
    // The triangle is never looked round: a sideways drag turns its arm instead, like a crank.
    if (Math.round(nav.pos) === 0) nav.armTarget = clamp(Math.abs(dx) / (window.innerWidth * 0.45), 0, 1);
    else nav.peekTarget = clamp(dx / window.innerWidth, -1, 1) * 1.1;
  }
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
  nav.drag = 0; nav.peekTarget = 0; nav.armTarget = 0; ptr = null;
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
  nav.arm += (nav.armTarget - nav.arm) * Math.min(1, dt * (nav.armTarget ? 12 : 4));
  if (!nav.armTarget && nav.arm < 0.002) nav.arm = 0;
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
