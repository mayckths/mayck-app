// Whisker Island: a tiny 3D cat feeding sim. Plain ES module, no build step.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const $ = (id) => document.getElementById(id);

// ---------- Tuning ----------
const ISLAND_R = 8.4;          // walkable radius
const DAY_SECONDS = 75;
const MAX_CATS = 6;
const KIBBLE_GAIN = 50;
const FISH_GAIN = 100;
const FISHING_SECONDS = 2.6;
const STARVE_SECONDS = 24;     // how long a cat waits at zero before leaving
const CAT_ROSTER = [
  { name: 'Mochi',   coat: 0xf2a154, belly: 0xfff1dc },
  { name: 'Sardine', coat: 0x8d93a6, belly: 0xe6e8ee },
  { name: 'Biscuit', coat: 0xf6ead2, belly: 0xffffff },
  { name: 'Pickle',  coat: 0x3a3442, belly: 0x5a5366 },
  { name: 'Noodle',  coat: 0xc98a5a, belly: 0xf3dcc4 },
  { name: 'Olive',   coat: 0x6f6a4f, belly: 0xd9d3b4 },
];

// ---------- Renderer, scene, camera ----------
const canvas = $('world');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  $('fail').hidden = false;
  $('intro').hidden = true;
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);
const cam = { az: 0.65, el: 0.62, zoom: 1 };

const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7a5a, 1.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 60 });
sun.shadow.bias = -0.0015;
scene.add(sun);

function placeCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2;
  const hf = Math.atan(Math.tan(vf) * camera.aspect);
  const fit = 7.7;
  const dist = Math.max(fit / Math.tan(hf), (fit * 0.8) / Math.tan(vf)) * cam.zoom;
  const ce = Math.cos(cam.el), se = Math.sin(cam.el);
  camera.position.set(Math.sin(cam.az) * ce * dist, se * dist, Math.cos(cam.az) * ce * dist);
  camera.lookAt(0, -0.6, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', placeCamera);

// ---------- Mesh helpers ----------
const mat = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
function mesh(geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const targets = [];   // invisible, generous tap areas
function addHit(parent, radius, y, target) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), hitMat);
  m.position.y = y;
  m.userData.target = target;
  parent.add(m);
  targets.push(m);
  return m;
}

// ---------- Canvas-drawn sprites (bubbles, hearts, signs) ----------
const INK = '#2a2140';
function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function heartPath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx, cy + s * 0.9);
  g.bezierCurveTo(cx - s * 1.5, cy - s * 0.1, cx - s * 0.75, cy - s * 1.1, cx, cy - s * 0.35);
  g.bezierCurveTo(cx + s * 0.75, cy - s * 1.1, cx + s * 1.5, cy - s * 0.1, cx, cy + s * 0.9);
  g.closePath();
}
function bubbleBase(g, s, fill) {
  g.lineWidth = s * 0.06; g.strokeStyle = INK; g.fillStyle = fill; g.lineJoin = 'round';
  g.beginPath();
  g.arc(s / 2, s * 0.44, s * 0.36, Math.PI * 0.62, Math.PI * 2.38);
  g.lineTo(s / 2, s * 0.95);
  g.closePath();
  g.fill(); g.stroke();
}
const texHungry = canvasTexture(128, (g, s) => {
  bubbleBase(g, s, '#fff6e4');
  g.fillStyle = '#f0623c'; g.strokeStyle = INK; g.lineWidth = 4;
  g.beginPath(); g.ellipse(s * 0.46, s * 0.44, s * 0.17, s * 0.105, 0, 0, TAU); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(s * 0.6, s * 0.44); g.lineTo(s * 0.74, s * 0.34); g.lineTo(s * 0.74, s * 0.54); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = INK; g.beginPath(); g.arc(s * 0.38, s * 0.42, 4, 0, TAU); g.fill();
});
const texAlert = canvasTexture(128, (g, s) => {
  bubbleBase(g, s, '#d8383f');
  g.fillStyle = '#fff'; g.font = `900 ${s * 0.5}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('!', s / 2, s * 0.46);
});
const texHeart = canvasTexture(96, (g, s) => {
  heartPath(g, s / 2, s / 2, s * 0.3);
  g.fillStyle = '#f0623c'; g.fill(); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
});
function makeSprite(tex, scale) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.setScalar(scale);
  sp.renderOrder = 10;
  return sp;
}
function makeSign(text) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#fff6e4'; g.strokeStyle = INK; g.lineWidth = 8; g.lineJoin = 'round';
  g.beginPath(); g.roundRect(8, 8, 240, 72, 22); g.fill(); g.stroke();
  g.fillStyle = INK; g.font = '800 40px Figtree, "Avenir Next", "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 46);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(1.7, 0.64, 1);
  sp.renderOrder = 9;
  return sp;
}

// ---------- The island ----------
const obstacles = [];   // circles that walkers slide around
const world = new THREE.Group();
scene.add(world);

function buildIsland() {
  const grass = mesh(new THREE.CylinderGeometry(9, 9, 0.6, 44), mat(0x86c66a), 0, -0.3, 0, false);
  world.add(grass);
  const rim = mesh(new THREE.CylinderGeometry(9.05, 8.6, 0.5, 44), mat(0x6aa955), 0, -0.75, 0, false);
  world.add(rim);
  const rock = mesh(new THREE.CylinderGeometry(8.6, 1.2, 6.5, 9, 3), mat(0x8a6a52), 0, -4.2, 0, false);
  const pos = rock.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {   // rough it up a little
    if (pos.getY(i) < 3) { pos.setX(i, pos.getX(i) * rand(0.82, 1.1)); pos.setZ(i, pos.getZ(i) * rand(0.82, 1.1)); }
  }
  rock.geometry.computeVertexNormals();
  world.add(rock);

  // Worn footpath between the cottage, the bowls and the crate.
  const pathMat = mat(0xe3cf9c);
  [[-2.6, -2.6, 1.0], [-1.6, -1.3, 1.1], [-0.4, 0.1, 1.3], [0.4, 1.4, 1.9], [1.9, -0.6, 1.0], [3.0, -1.6, 1.0]].forEach(([x, z, r]) => {
    const p = mesh(new THREE.CylinderGeometry(r, r, 0.04, 14), pathMat, x, 0.01, z, false);
    world.add(p);
  });

  // Flowers and tufts.
  const petal = [0xfff1a8, 0xff9b8a, 0xffffff, 0xc9a6ff];
  for (let i = 0; i < 46; i++) {
    const a = rand(0, TAU), r = rand(2.5, 8.2), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x + 3.2, z + 4.6) < 2.6 || Math.hypot(x + 4.6, z - 3.2) < 2.1) continue;
    if (i % 3 === 0) {
      world.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22, 5), mat(0x4f8f45), x, 0.11, z, false));
      world.add(mesh(new THREE.IcosahedronGeometry(0.09, 0), mat(petal[i % petal.length]), x, 0.26, z, false));
    } else {
      const t = mesh(new THREE.ConeGeometry(0.09, 0.26, 4), mat(0x6fb25a), x, 0.13, z, false);
      t.rotation.y = rand(0, TAU);
      world.add(t);
    }
  }
}

function buildCottage(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = 0.5;
  g.add(mesh(new THREE.BoxGeometry(3.2, 2.1, 2.6), mat(0xfff1d6), 0, 1.05, 0));
  const roof = mesh(new THREE.ConeGeometry(2.75, 1.7, 4), mat(0xf0623c), 0, 2.95, 0);
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 0.86;
  g.add(roof);
  g.add(mesh(new THREE.BoxGeometry(0.45, 1.0, 0.45), mat(0xb9a58c), 0.9, 3.0, -0.3));
  g.add(mesh(new THREE.BoxGeometry(0.7, 1.25, 0.08), mat(0x3f7f86), 0, 0.63, 1.32));
  g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xffd36b), 0.22, 0.62, 1.38, false));
  const glass = mat(0xbfe6ea, { emissive: 0x335a60, emissiveIntensity: 0.25 });
  g.add(mesh(new THREE.BoxGeometry(0.6, 0.6, 0.08), glass, -1.0, 1.2, 1.32, false));
  g.add(mesh(new THREE.BoxGeometry(0.6, 0.6, 0.08), glass, 1.0, 1.2, 1.32, false));
  g.add(mesh(new THREE.BoxGeometry(1.2, 0.1, 0.7), mat(0xb9a58c), 0, 0.05, 1.6));
  world.add(g);
  obstacles.push({ x, z, r: 2.25 });
}

function buildTree(x, z, s = 1) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(s);
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.2, 6), mat(0x8a5a3c), 0, 0.6, 0));
  g.add(mesh(new THREE.IcosahedronGeometry(0.95, 0), mat(0x4f9a5b), 0, 1.75, 0));
  g.add(mesh(new THREE.IcosahedronGeometry(0.65, 0), mat(0x62b06a), 0.25, 2.55, 0.1));
  g.rotation.y = rand(0, TAU);
  world.add(g);
  obstacles.push({ x, z, r: 0.45 * s });
}

const crate = { kind: 'crate', x: 4.3, z: -2.4, reach: 1.75 };
function buildCrate() {
  const g = new THREE.Group();
  g.position.set(crate.x, 0, crate.z);
  g.rotation.y = -0.4;
  g.add(mesh(new THREE.BoxGeometry(1.3, 0.8, 1.0), mat(0xc58b4e), 0, 0.4, 0));
  g.add(mesh(new THREE.BoxGeometry(1.36, 0.1, 1.06), mat(0x9a6634), 0, 0.82, 0));
  const bag = mesh(new THREE.BoxGeometry(0.55, 0.8, 0.34), mat(0xf2c14e), -0.2, 1.25, 0);
  bag.rotation.z = 0.12;
  g.add(bag);
  g.add(mesh(new THREE.BoxGeometry(0.4, 0.3, 0.36), mat(0xf0623c), -0.2, 1.25, 0, false));
  g.add(mesh(new THREE.IcosahedronGeometry(0.3, 0), mat(0xa8672f), 0.38, 1.0, 0.05));
  const sign = makeSign('Kibble');
  sign.position.set(0, 2.25, 0);
  g.add(sign);
  addHit(g, 1.15, 0.8, crate);
  world.add(g);
  obstacles.push({ x: crate.x, z: crate.z, r: 0.95 });
}

const pond = { kind: 'pond', x: -4.7, z: 3.3, reach: 2.45 };
let pondWater;
function buildPond() {
  const g = new THREE.Group();
  g.position.set(pond.x, 0, pond.z);
  g.add(mesh(new THREE.CylinderGeometry(1.85, 1.85, 0.05, 22), mat(0xd9c79a), 0, 0.02, 0, false));
  pondWater = mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.06, 22), mat(0x4fb3bf, { emissive: 0x1d6570, emissiveIntensity: 0.3 }), 0, 0.05, 0, false);
  g.add(pondWater);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + rand(-0.15, 0.15);
    const s = mesh(new THREE.IcosahedronGeometry(rand(0.2, 0.34), 0), mat(0xa9a6a0), Math.cos(a) * 1.75, 0.12, Math.sin(a) * 1.75);
    s.rotation.set(rand(0, 3), rand(0, 3), 0);
    g.add(s);
  }
  [[0.5, 0.4], [-0.6, -0.3], [0.1, -0.8]].forEach(([px, pz]) =>
    g.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 8), mat(0x5fae5f), px, 0.1, pz, false)));
  g.add(mesh(new THREE.IcosahedronGeometry(0.09, 0), mat(0xffb3c8), 0.5, 0.18, 0.4, false));
  const sign = makeSign('Fish');
  sign.position.set(0, 1.5, 0);
  g.add(sign);
  addHit(g, 1.75, 0.2, pond);
  world.add(g);
  obstacles.push({ x: pond.x, z: pond.z, r: 1.7 });
}

const bowls = [];
function buildBowl(x, z, color) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.27, 0.17, 16), mat(color), 0, 0.085, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 16), mat(0x40364f), 0, 0.165, 0, false));
  const kibble = mesh(new THREE.SphereGeometry(0.27, 10, 6, 0, TAU, 0, Math.PI / 2), mat(0xa8672f), 0, 0.15, 0, false);
  const fish = new THREE.Group();
  const fBody = mesh(new THREE.SphereGeometry(0.16, 8, 6), mat(0xff9b8a), 0, 0, 0, false);
  fBody.scale.set(1.5, 0.55, 0.8);
  const fTail = mesh(new THREE.ConeGeometry(0.1, 0.16, 4), mat(0xff7b6a), 0.28, 0, 0, false);
  fTail.rotation.z = Math.PI / 2;
  fish.add(fBody, fTail);
  fish.position.y = 0.24;
  g.add(kibble, fish);
  const bowl = { kind: 'bowl', x, z, reach: 0.95, food: 0, type: 'kibble', cat: null, kibble, fish };
  addHit(g, 0.7, 0.2, bowl);
  world.add(g);
  bowls.push(bowl);
  drawBowl(bowl);
}
function drawBowl(b) {
  b.kibble.visible = b.food > 0 && b.type === 'kibble';
  b.kibble.scale.set(1, b.food >= 2 ? 0.75 : 0.35, 1);
  b.fish.visible = b.food > 0 && b.type === 'fish';
}

const clouds = new THREE.Group();
function buildClouds() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.9 });
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Group();
    const n = 3 + (i % 3);
    for (let j = 0; j < n; j++) {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.8, 1.5), 1), m);
      s.position.set(j * 1.2 - n * 0.6, rand(-0.2, 0.3), rand(-0.4, 0.4));
      s.scale.y = 0.7;
      c.add(s);
    }
    const a = (i / 7) * TAU, r = rand(15, 22);
    c.position.set(Math.cos(a) * r, rand(-6, 3), Math.sin(a) * r);
    c.rotation.y = -a;
    clouds.add(c);
  }
  scene.add(clouds);
}

// ---------- The human ----------
const player = { x: 1.2, z: -0.6, heading: 0, intent: null, intentAge: 0, busy: null, carrying: null, walkT: 0 };
function buildHuman() {
  const g = new THREE.Group();
  const skin = mat(0xe8b48a), shirt = mat(0x3f7f86), pants = mat(0x2a2140);
  const legGeo = new THREE.CylinderGeometry(0.085, 0.075, 0.5, 6);
  legGeo.translate(0, -0.25, 0);
  const legL = mesh(legGeo, pants, -0.11, 0.5, 0), legR = mesh(legGeo, pants, 0.11, 0.5, 0);
  const torso = mesh(new THREE.CapsuleGeometry(0.2, 0.3, 3, 8), shirt, 0, 0.8, 0);
  const armGeo = new THREE.CylinderGeometry(0.06, 0.055, 0.42, 6);
  armGeo.translate(0, -0.2, 0);
  const armL = mesh(armGeo, shirt, -0.27, 0.98, 0), armR = mesh(armGeo, shirt, 0.27, 0.98, 0);
  const head = mesh(new THREE.SphereGeometry(0.2, 10, 8), skin, 0, 1.28, 0);
  const hair = mesh(new THREE.SphereGeometry(0.215, 10, 8, 0, TAU, 0, Math.PI * 0.55), mat(0x5a3a2a), 0, 1.3, -0.02);
  const bun = mesh(new THREE.SphereGeometry(0.09, 8, 6), mat(0x5a3a2a), 0, 1.5, -0.08);
  const eyeM = mat(0x2a2140);
  const eyes = [mesh(new THREE.SphereGeometry(0.025, 6, 4), eyeM, -0.07, 1.29, 0.185, false), mesh(new THREE.SphereGeometry(0.025, 6, 4), eyeM, 0.07, 1.29, 0.185, false)];
  // What you carry.
  const kibble = new THREE.Group();
  kibble.add(mesh(new THREE.BoxGeometry(0.3, 0.38, 0.2), mat(0xf2c14e)));
  kibble.add(mesh(new THREE.BoxGeometry(0.22, 0.14, 0.21), mat(0xf0623c), 0, 0, 0, false));
  const fish = new THREE.Group();
  const fb = mesh(new THREE.SphereGeometry(0.15, 8, 6), mat(0xff9b8a));
  fb.scale.set(1.6, 0.7, 0.6);
  const ft = mesh(new THREE.ConeGeometry(0.1, 0.16, 4), mat(0xff7b6a), 0.28, 0, 0);
  ft.rotation.z = Math.PI / 2;
  fish.add(fb, ft);
  kibble.position.set(0, 0.82, 0.3);
  fish.position.set(0, 0.82, 0.32);
  g.add(legL, legR, torso, armL, armR, head, hair, bun, ...eyes, kibble, fish);
  g.scale.setScalar(1.15);
  scene.add(g);
  Object.assign(player, { group: g, legL, legR, armL, armR, kibbleMesh: kibble, fishMesh: fish });
}

// ---------- Cats ----------
const cats = [];
function buildCat(spec) {
  const g = new THREE.Group();
  const coat = mat(spec.coat), belly = mat(spec.belly), dark = mat(0x2a2140);
  const body = mesh(new THREE.SphereGeometry(0.2, 10, 8), coat, 0, 0.27, 0);
  body.scale.set(1, 0.9, 1.65);
  const chest = mesh(new THREE.SphereGeometry(0.13, 8, 6), belly, 0, 0.22, 0.2, false);
  const head = new THREE.Group();
  head.position.set(0, 0.43, 0.3);
  head.add(mesh(new THREE.SphereGeometry(0.165, 10, 8), coat));
  const earGeo = new THREE.ConeGeometry(0.065, 0.13, 4);
  head.add(mesh(earGeo, coat, -0.09, 0.15, 0), mesh(earGeo, coat, 0.09, 0.15, 0));
  head.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), belly, 0, -0.05, 0.12, false));
  head.add(mesh(new THREE.SphereGeometry(0.024, 6, 4), dark, -0.065, 0.03, 0.148, false));
  head.add(mesh(new THREE.SphereGeometry(0.024, 6, 4), dark, 0.065, 0.03, 0.148, false));
  head.add(mesh(new THREE.SphereGeometry(0.018, 6, 4), mat(0xff9b8a), 0, -0.02, 0.185, false));
  const legGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.2, 5);
  legGeo.translate(0, -0.1, 0);
  const legs = [[-0.1, 0.2], [0.1, 0.2], [-0.1, -0.2], [0.1, -0.2]].map(([lx, lz]) => mesh(legGeo, coat, lx, 0.2, lz));
  const tailGeo = new THREE.CylinderGeometry(0.03, 0.04, 0.42, 5);
  tailGeo.translate(0, 0.21, 0);
  const tail = mesh(tailGeo, coat, 0, 0.32, -0.3);
  tail.rotation.x = -0.7;
  g.add(body, chest, head, tail, ...legs);
  const bubble = makeSprite(texHungry, 0.62);
  bubble.position.y = 1.05;
  bubble.visible = false;
  g.add(bubble);
  g.scale.setScalar(1.25);
  scene.add(g);
  const cat = {
    kind: 'cat', spec, group: g, body, head, tail, legs, bubble, reach: 1.0,
    x: 0, z: 0, heading: rand(0, TAU), hunger: 80, state: 'idle', timer: rand(0.5, 2),
    destX: 0, destZ: 0, bowl: null, meal: null, starve: 0, petCd: 0, meowCd: rand(2, 6),
    phase: rand(0, TAU), rate: rand(0.9, 1.15), moving: false,
  };
  cat.hit = addHit(g, 0.5, 0.3, cat);
  cats.push(cat);
  return cat;
}
function removeCat(cat) {
  scene.remove(cat.group);
  const i = targets.indexOf(cat.hit);
  if (i >= 0) targets.splice(i, 1);
  cats.splice(cats.indexOf(cat), 1);
  if (cat.bowl) cat.bowl.cat = null;
  rebuildChips();
}
function freeSpot() {
  for (let n = 0; n < 30; n++) {
    const a = rand(0, TAU), r = rand(0.5, ISLAND_R - 1.2), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + 0.5)) return [x, z];
  }
  return [0, 0];
}

// ---------- Game state ----------
const game = { playing: false, day: 1, time: 0, hearts: 0, hintStep: 0, over: false, usedRoster: 0 };
let best = 0;
try { best = Number(localStorage.getItem('whisker-best')) || 0; } catch (e) { /* storage is optional */ }

function hungerRate() { return Math.min(3.1, 1.7 + (game.day - 1) * 0.16); }

function addCat(hunger, atEdge) {
  const spec = CAT_ROSTER[game.usedRoster % CAT_ROSTER.length];
  game.usedRoster++;
  const cat = buildCat(spec);
  cat.hunger = hunger;
  if (atEdge) {
    const a = rand(0, TAU);
    cat.x = Math.cos(a) * (ISLAND_R - 0.3); cat.z = Math.sin(a) * (ISLAND_R - 0.3);
    [cat.destX, cat.destZ] = freeSpot();
    cat.state = 'wander';
  } else {
    [cat.x, cat.z] = freeSpot();
  }
  rebuildChips();
  return cat;
}

function resetGame(saved) {
  while (cats.length) removeCat(cats[0]);
  Object.assign(game, { day: 1, time: 0, hearts: 0, over: false, usedRoster: 0, hintStep: 0 });
  Object.assign(player, { x: 1.2, z: -0.6, heading: 0, intent: null, busy: null, carrying: null });
  bowls.forEach((b) => { b.food = 0; b.cat = null; b.type = 'kibble'; drawBowl(b); });
  if (saved && Array.isArray(saved.cats) && saved.cats.length) {
    game.day = saved.day | 0 || 1;
    game.time = Number(saved.time) || 0;
    game.hearts = saved.hearts | 0;
    game.hintStep = 9;
    saved.cats.slice(0, MAX_CATS).forEach((c) => { game.usedRoster = c.i | 0; addCat(clamp(Number(c.h) || 50, 5, 100), false); });
    game.usedRoster = saved.next | 0 || cats.length;
  } else {
    [84, 62, 46].forEach((h) => addCat(h, false));
    bowls[0].food = 1; drawBowl(bowls[0]);
  }
  setCarrying(player.carrying);
  $('over').hidden = true;
  drawHud(true);
}

// ---------- HUD ----------
const chipEls = new Map();
function rebuildChips() {
  const ul = $('cats');
  ul.textContent = '';
  chipEls.clear();
  cats.forEach((cat) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip sticker';
    b.innerHTML = '<span class="dot"></span><span class="nm"></span><span class="st"></span><span class="bar"><i></i></span>';
    b.querySelector('.dot').style.background = '#' + cat.spec.coat.toString(16).padStart(6, '0');
    b.querySelector('.nm').textContent = cat.spec.name;
    b.addEventListener('click', () => { if (game.playing) setIntent({ type: 'use', target: cat }); });
    li.append(b);
    ul.append(li);
    chipEls.set(cat, { b, st: b.querySelector('.st'), bar: b.querySelector('.bar i'), mood: '' });
  });
}
function moodOf(cat) {
  if (cat.state === 'leave') return ['gone', 'leaving'];
  if (cat.state === 'eat' || cat.state === 'handfed') return ['full', 'eating'];
  if (cat.hunger < 25) return ['starving', 'starving'];
  if (cat.hunger < 55) return ['peckish', 'hungry'];
  return ['full', 'happy'];
}
let lastHearts = -1, lastDay = -1;
function drawHud(force) {
  cats.forEach((cat) => {
    const el = chipEls.get(cat);
    if (!el) return;
    el.bar.style.transform = `scaleX(${(clamp(cat.hunger, 0, 100) / 100).toFixed(3)})`;
    const [mood, label] = moodOf(cat);
    if (force || el.mood !== label) {
      el.mood = label;
      el.b.dataset.mood = mood;
      el.st.textContent = label;
      el.b.setAttribute('aria-label', `${cat.spec.name}, ${label}. Go to ${cat.spec.name}.`);
    }
  });
  if (force || lastHearts !== game.hearts) { lastHearts = game.hearts; $('hearts').textContent = game.hearts; }
  if (force || lastDay !== game.day) { lastDay = game.day; $('dayNum').textContent = 'Day ' + game.day; }
  $('dayBar').style.transform = `scaleX(${(game.time / DAY_SECONDS).toFixed(3)})`;
  const fill = $('hands').querySelector('.fill');
  fill.style.transform = `scaleX(${player.busy ? (player.busy.t / player.busy.dur).toFixed(3) : 0})`;
}
function setCarrying(item) {
  player.carrying = item;
  player.kibbleMesh.visible = item === 'kibble';
  player.fishMesh.visible = item === 'fish';
  $('hands').dataset.item = item || 'none';
  $('handsText').textContent = item === 'kibble' ? 'Carrying kibble' : item === 'fish' ? 'Carrying a fish' : 'Hands empty';
}
let toastTimer = 0;
function toast(text, seconds = 2.6) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), seconds * 1000);
}

// ---------- Sound (tiny synth, starts on first tap) ----------
let ac = null, muted = false;
function tone(f0, f1, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  meow: (p = 1) => { tone(520 * p, 900 * p, 0.11, 'triangle', 0.1); tone(900 * p, 470 * p, 0.3, 'triangle', 0.1, 0.11); },
  pop: () => tone(420, 760, 0.09, 'sine', 0.14),
  pour: () => { for (let i = 0; i < 5; i++) tone(rand(900, 1500), rand(500, 800), 0.05, 'square', 0.04, i * 0.05); },
  splash: () => { tone(300, 120, 0.25, 'sine', 0.12); tone(1200, 400, 0.18, 'triangle', 0.05, 0.05); },
  yum: () => { tone(660, 660, 0.09, 'sine', 0.12); tone(880, 880, 0.09, 'sine', 0.12, 0.1); tone(1320, 1320, 0.16, 'sine', 0.1, 0.2); },
  purr: () => { for (let i = 0; i < 8; i++) tone(70, 60, 0.05, 'sawtooth', 0.05, i * 0.06); },
  sad: () => { tone(440, 300, 0.3, 'triangle', 0.1); tone(300, 200, 0.4, 'triangle', 0.1, 0.3); },
  day: () => { tone(523, 523, 0.14, 'sine', 0.1); tone(659, 659, 0.14, 'sine', 0.1, 0.14); tone(784, 784, 0.3, 'sine', 0.1, 0.28); },
};
function startAudio() {
  if (ac) return;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); ac.resume?.(); } catch (e) { ac = null; }
}

// ---------- Particles ----------
const hearts = [];
function spawnHearts(x, z, n) {
  for (let i = 0; i < n; i++) {
    const sp = makeSprite(texHeart, 0.34);
    sp.position.set(x + rand(-0.25, 0.25), 0.9 + i * 0.12, z + rand(-0.25, 0.25));
    scene.add(sp);
    hearts.push({ sp, life: 0, delay: i * 0.12 });
  }
}
const marker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.32, 24), new THREE.MeshBasicMaterial({ color: 0xfff6e4, transparent: true, opacity: 0, depthWrite: false }));
marker.rotation.x = -Math.PI / 2;
marker.position.y = 0.06;
scene.add(marker);
let markerLife = 0;

// ---------- Movement ----------
function resolve(e, r) {
  for (const o of obstacles) {
    const dx = e.x - o.x, dz = e.z - o.z, d = Math.hypot(dx, dz), min = o.r + r;
    if (d < min && d > 0.0001) { e.x = o.x + (dx / d) * min; e.z = o.z + (dz / d) * min; }
  }
  const d = Math.hypot(e.x, e.z);
  if (d > ISLAND_R) { e.x *= ISLAND_R / d; e.z *= ISLAND_R / d; }
}
function turnToward(current, target, amount) {
  let d = ((target - current + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return current + clamp(d, -amount, amount);
}
function stepToward(e, tx, tz, speed, dt, r) {
  const dx = tx - e.x, dz = tz - e.z, d = Math.hypot(dx, dz);
  if (d < 0.0001) return 0;
  const s = Math.min(d, speed * dt);
  e.x += (dx / d) * s; e.z += (dz / d) * s;
  resolve(e, r);
  e.heading = turnToward(e.heading, Math.atan2(dx, dz), dt * 12);
  return d - s;
}

function setIntent(intent) {
  if (player.busy) return;
  player.intent = intent;
  player.intentAge = 0;
}

function interact(t) {
  if (t.kind === 'crate') {
    setCarrying('kibble');
    sfx.pop();
    hint(1, 'Now tap a bowl to fill it.');
  } else if (t.kind === 'pond') {
    sfx.splash();
    $('handsText').textContent = 'Fishing…';
    player.busy = { t: 0, dur: FISHING_SECONDS, done: () => { setCarrying('fish'); sfx.pop(); toast('Caught one. Drop it in a bowl or hand it to a cat.'); } };
  } else if (t.kind === 'bowl') {
    if (!player.carrying) { toast('Your hands are empty. Grab kibble or catch a fish first.'); return; }
    if (t.cat && t.cat.state === 'eat') { toast(`${t.cat.spec.name} is eating from that one.`); return; }
    if (player.carrying === 'kibble') {
      if (t.food >= 2 && t.type === 'kibble') { toast('That bowl is already full.'); return; }
      if (t.food > 0 && t.type === 'fish') { toast('There is still a fish in that bowl.'); return; }
      t.type = 'kibble'; t.food = 2;
    } else {
      if (t.food > 0 && t.type === 'fish') { toast('There is still a fish in that bowl.'); return; }
      t.type = 'fish'; t.food = 1;
    }
    drawBowl(t);
    setCarrying(null);
    sfx.pour();
    hint(2, 'Nice. Try the pond next. Cats love fish.');
  } else if (t.kind === 'cat') {
    if (t.state === 'leave') return;
    const name = t.spec.name;
    if (player.carrying) {
      if (t.state === 'eat' || t.state === 'handfed') { toast(`${name} is already eating.`); return; }
      if (t.hunger > 85) { toast(`${name} is full and not interested.`); return; }
      if (t.bowl) { t.bowl.cat = null; t.bowl = null; }
      t.state = 'handfed'; t.timer = 1.5; t.meal = player.carrying;
      setCarrying(null);
    } else if (t.petCd <= 0) {
      t.petCd = 7;
      game.hearts += 1;
      spawnHearts(t.x, t.z, 1);
      sfx.purr();
    } else {
      toast(`${name} has had enough pets for now.`, 1.6);
    }
  }
}
function hint(step, text) {
  if (game.hintStep === step - 1) { game.hintStep = step; toast(text, 4); }
}

function updatePlayer(dt) {
  const p = player;
  let walking = false;
  if (p.busy) {
    p.busy.t += dt;
    if (p.busy.t >= p.busy.dur) { const done = p.busy.done; p.busy = null; done(); }
  } else if (p.intent) {
    p.intentAge += dt;
    const it = p.intent, use = it.type === 'use';
    const tx = use ? it.target.x : it.x, tz = use ? it.target.z : it.z;
    const reach = use ? it.target.reach : 0.06;
    const d = Math.hypot(tx - p.x, tz - p.z);
    if (use && it.target.kind === 'cat' && !cats.includes(it.target)) {
      p.intent = null;
    } else if (d <= reach) {
      p.intent = null;
      if (use) { p.heading = Math.atan2(tx - p.x, tz - p.z); interact(it.target); }
    } else if (p.intentAge > 12) {
      p.intent = null;
    } else {
      stepToward(p, tx, tz, 3.4, dt, 0.3);
      walking = true;
    }
  }
  p.walkT = walking ? p.walkT + dt * 11 : 0;
  const swing = walking ? Math.sin(p.walkT) * 0.7 : 0;
  p.legL.rotation.x = swing; p.legR.rotation.x = -swing;
  const holding = p.carrying ? -1.15 : null;
  p.armL.rotation.x = holding ?? -swing * 0.8;
  p.armR.rotation.x = p.busy ? -1.4 + Math.sin(performance.now() / 180) * 0.15 : holding ?? swing * 0.8;
  p.group.position.set(p.x, walking ? Math.abs(Math.sin(p.walkT)) * 0.04 : 0, p.z);
  p.group.rotation.y = p.heading;
}

function updateCat(cat, dt, live) {
  const hungryNow = cat.hunger < 55;
  cat.moving = false;
  if (live) {
    cat.petCd -= dt;
    if (cat.state !== 'eat' && cat.state !== 'handfed' && cat.state !== 'leave') {
      cat.hunger = Math.max(0, cat.hunger - hungerRate() * cat.rate * dt);
    }
    if (cat.hunger <= 0 && cat.state !== 'leave') {
      cat.starve += dt;
      if (cat.starve > STARVE_SECONDS) {
        if (cat.bowl) { cat.bowl.cat = null; cat.bowl = null; }
        cat.state = 'leave';
        const a = Math.atan2(cat.z, cat.x);
        cat.destX = Math.cos(a) * (ISLAND_R + 0.4); cat.destZ = Math.sin(a) * (ISLAND_R + 0.4);
        toast(`${cat.spec.name} gave up and went next door for dinner.`, 3.5);
        sfx.sad();
      }
    } else if (cat.hunger > 0) {
      cat.starve = Math.max(0, cat.starve - dt * 2);
    }
    // Look for a bowl with food in it.
    if (hungryNow && !cat.bowl && (cat.state === 'idle' || cat.state === 'wander' || cat.state === 'beg')) {
      let pick = null, bestD = Infinity;
      for (const b of bowls) {
        if (b.food <= 0 || b.cat) continue;
        const d = Math.hypot(b.x - cat.x, b.z - cat.z);
        if (d < bestD) { bestD = d; pick = b; }
      }
      if (pick) { pick.cat = cat; cat.bowl = pick; cat.state = 'toBowl'; }
      else if (cat.hunger < 30 && cat.state !== 'beg') cat.state = 'beg';
    }
    if (hungryNow && cat.state !== 'eat' && cat.state !== 'handfed' && cat.state !== 'leave') {
      cat.meowCd -= dt;
      if (cat.meowCd <= 0) { cat.meowCd = rand(5, 10); sfx.meow(rand(0.85, 1.25)); }
    }
  }

  switch (cat.state) {
    case 'idle':
      cat.timer -= dt;
      if (cat.timer <= 0) { [cat.destX, cat.destZ] = freeSpot(); cat.state = 'wander'; }
      break;
    case 'wander': {
      const left = stepToward(cat, cat.destX, cat.destZ, 1.1, dt, 0.25);
      cat.moving = true;
      cat.timer += dt;
      if (left < 0.15 || cat.timer > 9) { cat.state = 'idle'; cat.timer = rand(1.5, 5); }
      break;
    }
    case 'beg': {
      if (!hungryNow) { cat.state = 'idle'; cat.timer = 1; break; }
      const d = Math.hypot(player.x - cat.x, player.z - cat.z);
      if (d > 1.25) { stepToward(cat, player.x, player.z, 2.3, dt, 0.25); cat.moving = true; }
      else cat.heading = turnToward(cat.heading, Math.atan2(player.x - cat.x, player.z - cat.z), dt * 6);
      break;
    }
    case 'toBowl': {
      const b = cat.bowl;
      if (!b || b.food <= 0) { if (b) b.cat = null; cat.bowl = null; cat.state = 'idle'; cat.timer = 0.5; break; }
      const d = Math.hypot(b.x - cat.x, b.z - cat.z);
      if (d > 0.62) { stepToward(cat, b.x, b.z, 2.5, dt, 0.25); cat.moving = true; }
      else { cat.heading = Math.atan2(b.x - cat.x, b.z - cat.z); cat.state = 'eat'; cat.timer = 2.3; cat.meal = b.type; }
      break;
    }
    case 'eat':
    case 'handfed':
      if (!live) break;
      cat.timer -= dt;
      if (cat.timer <= 0) {
        const fish = cat.meal === 'fish';
        cat.hunger = Math.min(100, cat.hunger + (fish ? FISH_GAIN : KIBBLE_GAIN));
        cat.starve = 0;
        game.hearts += fish ? 3 : 1;
        spawnHearts(cat.x, cat.z, fish ? 3 : 1);
        sfx.yum();
        if (cat.state === 'eat' && cat.bowl) { cat.bowl.food -= 1; cat.bowl.cat = null; drawBowl(cat.bowl); cat.bowl = null; }
        cat.state = 'idle'; cat.timer = rand(1.5, 3.5);
      }
      break;
    case 'leave': {
      const dx = cat.destX - cat.x, dz = cat.destZ - cat.z, d = Math.hypot(dx, dz);
      cat.x += (dx / (d || 1)) * 2 * dt; cat.z += (dz / (d || 1)) * 2 * dt;
      cat.heading = turnToward(cat.heading, Math.atan2(dx, dz), dt * 8);
      cat.moving = true;
      cat.group.scale.multiplyScalar(1 - dt * 0.5);
      if (d < 0.25 || cat.group.scale.x < 0.3) { removeCat(cat); return; }
      break;
    }
  }

  // Pose.
  const t = performance.now() / 1000 + cat.phase;
  const eating = cat.state === 'eat' || cat.state === 'handfed';
  const sit = cat.state === 'idle' || (cat.state === 'beg' && !cat.moving);
  cat.body.rotation.x = sit ? -0.38 : 0;
  cat.body.position.y = sit ? 0.3 : 0.27;
  cat.head.position.y = eating ? 0.24 + Math.sin(t * 14) * 0.025 : sit ? 0.5 : 0.43;
  cat.head.position.z = eating ? 0.36 : 0.3;
  cat.head.rotation.x = eating ? 0.6 : cat.state === 'beg' && sit ? -0.35 : 0;
  cat.tail.rotation.z = Math.sin(t * (eating ? 6 : 2.2)) * 0.45;
  const sw = cat.moving ? Math.sin(t * 16) * 0.6 : 0;
  cat.legs[0].rotation.x = sw; cat.legs[3].rotation.x = sw;
  cat.legs[1].rotation.x = -sw; cat.legs[2].rotation.x = -sw;
  cat.group.position.set(cat.x, 0, cat.z);
  cat.group.rotation.y = cat.heading;

  const b = cat.bubble;
  const show = !eating && cat.state !== 'leave' && cat.hunger < 40;
  b.visible = show;
  if (show) {
    const urgent = cat.hunger <= 12;
    if (b.material.map !== (urgent ? texAlert : texHungry)) b.material.map = urgent ? texAlert : texHungry;
    b.position.y = 1.05 + Math.sin(t * (urgent ? 9 : 3)) * 0.05;
  }
}

// ---------- Day and sky ----------
const SKY = [
  { t: 0.0, top: 0x8fc7e8, bottom: 0xffd9b0, sun: 0xfff0d8, power: 2.5 },
  { t: 0.4, top: 0x58b0ea, bottom: 0xcdeeff, sun: 0xffffff, power: 2.9 },
  { t: 0.8, top: 0x6f5fb0, bottom: 0xffa07c, sun: 0xffb58c, power: 2.2 },
  { t: 1.0, top: 0x453c86, bottom: 0xe98082, sun: 0xff9a84, power: 1.6 },
];
const cA = new THREE.Color(), cB = new THREE.Color();
function paintSky() {
  const t = game.time / DAY_SECONDS;
  let i = 0;
  while (i < SKY.length - 2 && t > SKY[i + 1].t) i++;
  const a = SKY[i], b = SKY[i + 1], k = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const css = document.documentElement.style;
  css.setProperty('--sky-top', '#' + cA.setHex(a.top).lerp(cB.setHex(b.top), k).getHexString());
  css.setProperty('--sky-bottom', '#' + cA.setHex(a.bottom).lerp(cB.setHex(b.bottom), k).getHexString());
  sun.color.setHex(a.sun).lerp(cB.setHex(b.sun), k);
  sun.intensity = a.power + (b.power - a.power) * k;
  hemi.intensity = 1.0 + sun.intensity * 0.2;
  const ang = 0.5 + t * 2.1;
  sun.position.set(Math.cos(ang) * 14, 16 - t * 7, Math.sin(ang) * 14 + 4);
}
function nextDay() {
  game.day += 1;
  game.time = 0;
  sfx.day();
  if (cats.length < MAX_CATS) {
    const cat = addCat(70, true);
    toast(`Day ${game.day}. Word got around: ${cat.spec.name} moved in.`, 4);
  } else {
    toast(`Day ${game.day}. Appetites are growing.`, 3.5);
  }
}
function endGame() {
  game.over = true;
  game.playing = false;
  if (game.hearts > best) { best = game.hearts; try { localStorage.setItem('whisker-best', String(best)); } catch (e) { /* optional */ } }
  const days = game.day === 1 ? '1 day' : `${game.day} days`;
  $('overText').textContent = `Every cat has gone next door. You kept the island fed for ${days} and earned ${game.hearts} hearts. Your best is ${best}.`;
  $('over').hidden = false;
  $('again').focus();
}

// ---------- Input ----------
const pointers = new Map();
let drag = null, pinch = 0;
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

function tapAt(cx, cy) {
  if (!game.playing) return;
  ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(targets, false);
  if (hits.length) {
    const target = hits[0].object.userData.target;
    setIntent({ type: 'use', target });
    marker.position.set(target.x, 0.06, target.z);
    markerLife = 1;
    return;
  }
  if (ray.ray.intersectPlane(ground, hitPoint) && Math.hypot(hitPoint.x, hitPoint.z) < 9.2) {
    const goal = { x: hitPoint.x, z: hitPoint.z };
    resolve(goal, 0.35);
    setIntent({ type: 'move', x: goal.x, z: goal.z });
    marker.position.set(goal.x, 0.06, goal.z);
    markerLife = 1;
  }
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) drag = { x0: e.clientX, y0: e.clientY, moved: false, t: performance.now() };
  else { drag = null; pinch = 0; }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 1 && drag) {
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 9) drag.moved = true;
    if (drag.moved) {
      cam.az -= dx * 0.007;
      cam.el = clamp(cam.el + dy * 0.004, 0.32, 1.25);
      placeCamera();
    }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) { cam.zoom = clamp(cam.zoom * (pinch / d), 0.45, 1.5); placeCamera(); }
    pinch = d;
  }
});
function pointerEnd(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  pinch = 0;
  if (drag && !drag.moved && e.type === 'pointerup' && performance.now() - drag.t < 600) tapAt(e.clientX, e.clientY);
  drag = null;
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cam.zoom = clamp(cam.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.45, 1.5);
  placeCamera();
}, { passive: false });

$('play').addEventListener('click', () => {
  startAudio();
  $('intro').hidden = true;
  game.playing = true;
  sfx.meow();
  if (game.hintStep === 0) toast('Tap the kibble crate to grab some food.', 5);
});
$('again').addEventListener('click', () => {
  resetGame();
  game.playing = true;
  toast('Fresh start. The cats are back, and hungry.');
});
$('sound').addEventListener('click', (e) => {
  startAudio();
  muted = !muted;
  e.currentTarget.setAttribute('aria-pressed', String(muted));
  e.currentTarget.setAttribute('aria-label', muted ? 'Turn sound on' : 'Mute sound');
});

// ---------- Loop ----------
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const live = game.playing && !game.over;
  if (live) {
    game.time += dt;
    if (game.time >= DAY_SECONDS) nextDay();
    updatePlayer(dt);
  }
  for (let i = cats.length - 1; i >= 0; i--) updateCat(cats[i], dt, live);
  if (live && cats.length === 0) endGame();

  for (let i = hearts.length - 1; i >= 0; i--) {
    const h = hearts[i];
    if (h.delay > 0) { h.delay -= dt; h.sp.visible = false; continue; }
    h.sp.visible = true;
    h.life += dt;
    h.sp.position.y += dt * 0.9;
    h.sp.material.opacity = clamp(1.4 - h.life, 0, 1);
    if (h.life > 1.4) { scene.remove(h.sp); h.sp.material.dispose(); hearts.splice(i, 1); }
  }
  if (markerLife > 0) {
    markerLife -= dt * 1.8;
    marker.material.opacity = Math.max(0, markerLife) * 0.9;
    marker.scale.setScalar(1 + (1 - markerLife) * 0.8);
  }
  clouds.rotation.y += dt * 0.012;
  if (pondWater) pondWater.position.y = 0.05 + Math.sin(performance.now() / 700) * 0.008;
  paintSky();
  drawHud(false);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------- Boot ----------
function start(saved) {
  buildIsland();
  buildCottage(-3.2, -4.6);
  buildTree(5.6, 3.6, 1.1);
  buildTree(-6.6, -1.0, 0.9);
  buildTree(1.8, -6.9, 1.0);
  buildCrate();
  buildPond();
  buildBowl(0.2, 1.2, 0xf0623c);
  buildBowl(1.7, 2.3, 0x3f7f86);
  buildBowl(-1.2, 2.5, 0xf2c14e);
  buildClouds();
  buildHuman();
  resetGame(saved && saved.cats ? saved : null);
  placeCamera();
  paintSky();
  // Keep progress across a republish of the page.
  window.claude?.hot?.snapshot?.(() => ({
    day: game.day, time: game.time, hearts: game.hearts, next: game.usedRoster,
    cats: cats.filter((c) => c.state !== 'leave').map((c) => ({ i: CAT_ROSTER.indexOf(c.spec), h: Math.round(c.hunger) })),
  }));
  requestAnimationFrame(frame);
}
// Small handle for automated checks: where a thing sits on screen.
window.whisker = {
  screenOf(kind, i = 0) {
    const t = kind === 'crate' ? crate : kind === 'pond' ? pond : kind === 'bowl' ? bowls[i] : cats[i];
    const v = new THREE.Vector3(t.x, 0.3, t.z).project(camera);
    return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
  },
};
if (window.claude?.hot?.ready) window.claude.hot.ready((d) => start(d ?? {}));
else start(window.claude?.hot?.data ?? {});
