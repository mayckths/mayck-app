// Taxi Teusaquillo: drive a Bogotá taxi on the real street grid. Plain ES module, no build step.
// Map: teusaquillo.json, built from Overture Maps / OpenStreetMap data (see intro card for credit).
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const $ = (id) => document.getElementById(id);
const pesos = (n) => '$ ' + (Math.round(n / 100) * 100).toLocaleString('es-CO');

// ---------- Tuning ----------
const SHIFT_SECONDS = 240;
const HALF_WIDTH = [5.5, 5, 4.5, 4, 3.5];      // by road class: trunk, primary, secondary, tertiary, local
const CURB = 1.0;                              // how far past the lane edge you can go
const MAX_SPEED = 24;                          // m/s, about 85 km/h
const UNIT_PESOS = 130, START_UNITS = 28, MIN_UNITS = 50;   // game fare, not the real tariff
const CAR_COUNT = 22, BUS_COUNT = 5;
const PASSENGERS = ['Doña Rosa', 'Camilo', 'Valentina', 'Don Hernando', 'Juliana', 'Andrés', 'Lucía', 'Santiago', 'Marcela', 'Don Álvaro', 'Paola', 'Nicolás'];
const ASKS = ['Buenas. To {d}, please.', 'To {d}. I am running late.', '{d}, por favor. Take the fast way.', 'Hola. Can you take me to {d}?', 'I need to get to {d}.'];

// ---------- Renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
const FOG = 0xc9d6dc;
scene.fog = new THREE.Fog(FOG, 140, 640);
const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 6000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8f8a80, 1.7));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.9);
sun.position.set(-300, 500, 200);
scene.add(sun);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 66 : 52;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- Map state ----------
let M = null;                 // raw map
const edges = [];             // {a,b,name,cls,ow,pts,cum,len,hw}
let nodes = null;             // Float32Array x,z
const outOf = [], into = [];  // directed adjacency
const CELL = 50;
const grid = new Map();       // "cx,cz" -> [edgeIndex, segIndex, ...]
const places = [];
const tiles = [];

const cellKey = (cx, cz) => cx * 4096 + cz;
function buildNetwork() {
  nodes = Float32Array.from(M.nodes, (v) => v / 10);
  for (let i = 0; i < nodes.length / 2; i++) { outOf.push([]); into.push([]); }
  M.roads.forEach(([a, b, ni, cls, ow, raw], ei) => {
    const pts = Float32Array.from(raw, (v) => v / 10);
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
    const e = { i: ei, a, b, name: M.names[ni], cls, ow, pts, cum, len: cum[cum.length - 1], hw: HALF_WIDTH[cls] };
    edges.push(e);
    if (ow >= 0) { outOf[a].push({ e, to: b, dir: 1 }); into[b].push({ e, from: a, dir: 1 }); }
    if (ow <= 0) { outOf[b].push({ e, to: a, dir: -1 }); into[a].push({ e, from: b, dir: -1 }); }
    for (let s = 0; s < pts.length / 2 - 1; s++) {
      const x0 = Math.min(pts[s * 2], pts[s * 2 + 2]) - 14, x1 = Math.max(pts[s * 2], pts[s * 2 + 2]) + 14;
      const z0 = Math.min(pts[s * 2 + 1], pts[s * 2 + 3]) - 14, z1 = Math.max(pts[s * 2 + 1], pts[s * 2 + 3]) + 14;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = cellKey(cx + 2048, cz + 2048);
          let list = grid.get(k);
          if (!list) grid.set(k, (list = []));
          list.push(ei, s);
        }
      }
    }
  });
}

// Closest drivable spot: returns how far outside the road corridor (x,z) is (negative = inside).
const hit = { margin: 0, qx: 0, qz: 0, e: null, s: 0, t: 0, d: 0 };
function corridor(x, z) {
  const list = grid.get(cellKey(Math.floor(x / CELL) + 2048, Math.floor(z / CELL) + 2048));
  hit.e = null; hit.margin = Infinity;
  if (!list) return hit;
  for (let i = 0; i < list.length; i += 2) {
    const e = edges[list[i]], s = list[i + 1], p = e.pts;
    const ax = p[s * 2], az = p[s * 2 + 1], bx = p[s * 2 + 2], bz = p[s * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
    const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz);
    const margin = d - (e.hw + CURB);
    if (margin < hit.margin) { hit.margin = margin; hit.qx = qx; hit.qz = qz; hit.e = e; hit.s = s; hit.t = t; hit.d = d; }
  }
  return hit;
}
function pointOnEdge(e, dist, out) {
  const c = e.cum;
  let s = 0;
  while (s < c.length - 2 && c[s + 1] < dist) s++;
  const seg = c[s + 1] - c[s] || 1, t = clamp((dist - c[s]) / seg, 0, 1), p = e.pts;
  out.x = p[s * 2] + (p[s * 2 + 2] - p[s * 2]) * t;
  out.z = p[s * 2 + 1] + (p[s * 2 + 3] - p[s * 2 + 1]) * t;
  out.fx = (p[s * 2 + 2] - p[s * 2]) / seg;
  out.fz = (p[s * 2 + 3] - p[s * 2 + 1]) / seg;
  return out;
}

// ---------- World geometry ----------
function flatMesh(positions, color, y, opts = {}) {
  const g = new THREE.BufferGeometry();
  const arr = new Float32Array(positions.length / 2 * 3);
  for (let i = 0, j = 0; i < positions.length; i += 2, j += 3) { arr[j] = positions[i]; arr[j + 1] = y; arr[j + 2] = positions[i + 1]; }
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...opts }));
  scene.add(m);
  return m;
}
function pushRibbon(out, pts, hw) {
  for (let i = 0; i < pts.length - 2; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * hw, nz = (dx / l) * hw;
    out.push(ax + nx, az + nz, ax - nx, az - nz, bx + nx, bz + nz, bx + nx, bz + nz, ax - nx, az - nz, bx - nx, bz - nz);
  }
}
function pushDisc(out, x, z, r) {
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * TAU, a1 = ((k + 1) / 8) * TAU;
    out.push(x, z, x + Math.cos(a0) * r, z + Math.sin(a0) * r, x + Math.cos(a1) * r, z + Math.sin(a1) * r);
  }
}
function pushPolygon(out, flat) {
  const contour = [];
  for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i] / 10, flat[i + 1] / 10));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    out.push(contour[a].x, contour[a].y, contour[b].x, contour[b].y, contour[c].x, contour[c].y);
  }
}

function buildGround() {
  const [x0, z0, x1, z1] = M.bounds.map((v) => v / 10), pad = 900;
  flatMesh([x0 - pad, z0 - pad, x1 + pad, z0 - pad, x0 - pad, z1 + pad, x1 + pad, z0 - pad, x1 + pad, z1 + pad, x0 - pad, z1 + pad], 0xb7b2a6, 0);
  const park = [], water = [];
  M.parks.forEach((p) => pushPolygon(park, p));
  M.water.forEach((p) => pushPolygon(water, p));
  flatMesh(park, 0x6fa85a, 0.02);
  if (water.length) flatMesh(water, 0x5d8f9c, 0.03);

  const road = [], line = [];
  const maxHw = new Float32Array(nodes.length / 2);
  for (const e of edges) {
    pushRibbon(road, e.pts, e.hw);
    for (let i = 2; i < e.pts.length - 2; i += 2) pushDisc(road, e.pts[i], e.pts[i + 1], e.hw);
    maxHw[e.a] = Math.max(maxHw[e.a], e.hw); maxHw[e.b] = Math.max(maxHw[e.b], e.hw);
    if (e.ow === 0 && e.cls >= 2 && e.cls <= 3 && e.len > 30) pushRibbon(line, e.pts, 0.12);
  }
  for (let n = 0; n < maxHw.length; n++) pushDisc(road, nodes[n * 2], nodes[n * 2 + 1], maxHw[n]);
  flatMesh(road, 0x4a4e54, 0.05);
  flatMesh(line, 0xe3b91c, 0.07);
}

const WALLS = [0xb5532e, 0xa8492a, 0xc0623a, 0x9c4a30, 0xb5532e, 0xe6dcc6, 0xf0ede6, 0xd9b98a, 0xb9bcc0, 0xa9b7c0];
const TALL_WALLS = [0xb5532e, 0xc9ccd0, 0x9fb1bd, 0xe6dcc6, 0x8e9aa3, 0xa8492a];
function buildBuildings() {
  const TILE = 320, buckets = new Map(), col = new THREE.Color();
  for (const [h, flat] of M.buildings) {
    const key = Math.floor(flat[0] / 10 / TILE) + ',' + Math.floor(flat[1] / 10 / TILE);
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { pos: [], col: [] }));
    const n = flat.length / 2;
    const height = h + ((flat[0] * 7 + flat[1] * 13) % 30) / 10;
    col.setHex(pick(h >= 17 ? TALL_WALLS : WALLS));
    const r = col.r, g = col.g, bl = col.b;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = flat[i * 2] / 10, az = flat[i * 2 + 1] / 10, bx = flat[j * 2] / 10, bz = flat[j * 2 + 1] / 10;
      b.pos.push(ax, 0, az, bx, 0, bz, bx, height, bz, ax, 0, az, bx, height, bz, ax, height, az);
      const lo = 0.62, hi = 1;
      b.col.push(r * lo, g * lo, bl * lo, r * lo, g * lo, bl * lo, r * hi, g * hi, bl * hi, r * lo, g * lo, bl * lo, r * hi, g * hi, bl * hi, r * hi, g * hi, bl * hi);
    }
    const roof = [];
    pushPolygon(roof, flat);
    const tile = h <= 8 && Math.random() < 0.55;
    const rr = tile ? 0.62 : 0.5, rg = tile ? 0.3 : 0.51, rb = tile ? 0.22 : 0.53;
    for (let i = 0; i < roof.length; i += 2) { b.pos.push(roof[i], height, roof[i + 1]); b.col.push(rr, rg, rb); }
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  for (const b of buckets.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3));
    const c = new Uint8Array(b.col.length);
    for (let i = 0; i < c.length; i++) c[i] = Math.min(255, b.col[i] * 255);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3, true));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    scene.add(m);
    tiles.push(m);
  }
}

function buildTrees() {
  const n = M.trees.length / 2;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 3, 5), new THREE.MeshLambertMaterial({ color: 0x6b4a34 }), n);
  const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 0), new THREE.MeshLambertMaterial({ color: 0x4d8a4a, flatShading: true }), n);
  const o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const x = M.trees[i * 2] / 10, z = M.trees[i * 2 + 1] / 10, s = rand(0.8, 1.5);
    o.position.set(x, 1.5 * s, z); o.scale.setScalar(s); o.rotation.set(0, rand(0, TAU), 0); o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    o.position.y = 4.6 * s; o.scale.set(s, s * rand(0.9, 1.4), s); o.updateMatrix();
    crowns.setMatrixAt(i, o.matrix);
  }
  trunks.frustumCulled = crowns.frustumCulled = false;
  scene.add(trunks, crowns);
}

// The Cerros Orientales: in Bogotá the mountains are always east, so they double as your compass.
function buildCerros() {
  const [, z0, x1, z1] = M.bounds.map((v) => v / 10);
  const pos = [], N = 46, zA = z0 - 2600, zB = z1 + 2600, base = x1 + 1700;
  const ridge = (k) => 520 + Math.sin(k * 0.55) * 110 + Math.sin(k * 1.7 + 1) * 60 + Math.sin(k * 3.1) * 25;
  for (let k = 0; k < N; k++) {
    const za = zA + ((zB - zA) * k) / N, zb = zA + ((zB - zA) * (k + 1)) / N, ha = ridge(k), hb = ridge(k + 1);
    pos.push(base, 0, za, base + 900, ha, za, base, 0, zb, base, 0, zb, base + 900, ha, za, base + 900, hb, zb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x55765f, fog: false, side: THREE.DoubleSide, flatShading: true }));
  m.frustumCulled = false;
  scene.add(m);
  // Monserrate, the white church on the ridge.
  const church = new THREE.Mesh(new THREE.BoxGeometry(60, 45, 90), new THREE.MeshBasicMaterial({ color: 0xf4f1ea, fog: false }));
  const kz = Math.round(N * 0.72);
  church.position.set(base + 900, ridge(kz) + 20, zA + ((zB - zA) * kz) / N);
  scene.add(church);
}

// ---------- Vehicles ----------
function boxMesh(w, h, l, color, y, z = 0, extra = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshLambertMaterial({ color, ...extra }));
  m.position.set(0, y, z);
  return m;
}
const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10).rotateZ(Math.PI / 2);
const wheelMat = new THREE.MeshLambertMaterial({ color: 0x1b1d20 });
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false });
function buildCar(color, taxi) {
  // Models face -z (north) at heading 0.
  const g = new THREE.Group();
  g.add(boxMesh(1.72, 0.62, 3.9, color, 0.62));
  g.add(boxMesh(1.56, 0.56, 2.0, 0x26323a, 1.2, 0.2));
  g.add(boxMesh(1.6, 0.08, 1.9, color, 1.5, 0.2));
  for (const [x, z] of [[-0.8, -1.25], [0.8, -1.25], [-0.8, 1.25], [0.8, 1.25]]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.position.set(x, 0.32, z);
    g.add(w);
  }
  g.add(boxMesh(1.5, 0.16, 0.06, 0xfff6c8, 0.72, -1.96, { emissive: 0xfff6c8, emissiveIntensity: 0.6 }));
  g.add(boxMesh(1.5, 0.16, 0.06, 0xc0281f, 0.72, 1.96, { emissive: 0xc0281f, emissiveIntensity: 0.5 }));
  if (taxi) {
    g.add(boxMesh(0.62, 0.2, 0.26, 0xfdfdfd, 1.66, 0.1, { emissive: 0xffffff, emissiveIntensity: 0.4 }));
    g.add(boxMesh(1.74, 0.14, 3.92, 0x14171a, 0.36));
  }
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 4.5), shadowMat);
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.09;
  g.add(sh);
  scene.add(g);
  return g;
}
function buildBus() {
  const g = new THREE.Group();
  g.add(boxMesh(2.5, 2.5, 11.5, 0xc8202a, 1.75));
  g.add(boxMesh(2.52, 0.9, 10.6, 0x1e2a30, 2.2));
  g.add(boxMesh(2.52, 0.3, 11.52, 0xf0b400, 0.7));
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(3, 12.2), shadowMat);
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.09;
  g.add(sh);
  scene.add(g);
  return g;
}
const CAR_COLORS = [0xd9dcdf, 0x9aa1a8, 0x2b2f33, 0xf4f1ea, 0x8c2f2a, 0x2f5d8c, 0x6f7f6a, 0xb7b9bd];

const player = { x: 0, z: 0, h: 0, v: 0, steer: 0, mesh: null, crashCd: 0, shake: 0, road: null };
const input = { left: false, right: false, gas: false, brake: false };
const traffic = [];
const tmp = { x: 0, z: 0, fx: 0, fz: 1 };

function spawnTraffic(car, anywhere) {
  for (let tries = 0; tries < 40; tries++) {
    const e = pick(edges);
    if (car.bus && e.cls !== 0) continue;
    if (!car.bus && e.len < 25) continue;
    const mx = e.pts[0], mz = e.pts[1], d = Math.hypot(mx - player.x, mz - player.z);
    if (!anywhere && (d < 130 || d > 330)) continue;
    if (anywhere && d < 60) continue;
    car.e = e;
    car.dir = e.ow === 0 ? (Math.random() < 0.5 ? 1 : -1) : e.ow;
    car.s = rand(0, e.len);
    car.lane = e.ow === 0 ? e.hw * 0.5 : pick([-0.45, 0.45]) * e.hw;
    car.cruise = (car.bus ? 9 : rand(8, 12)) * (e.cls <= 1 ? 1.25 : 1);
    car.v = car.cruise; car.hold = 0; car.active = true;
    car.mesh.visible = true;
    return;
  }
  car.active = false; car.mesh.visible = false;
}
function buildTraffic() {
  for (let i = 0; i < CAR_COUNT + BUS_COUNT; i++) {
    const bus = i >= CAR_COUNT;
    const car = { bus, mesh: bus ? buildBus() : buildCar(pick(CAR_COLORS), false), x: 0, z: 0, h: 0, r: bus ? 4.6 : 2.1 };
    traffic.push(car);
    spawnTraffic(car, true);
  }
}
function updateTraffic(dt) {
  for (const c of traffic) {
    if (!c.active) { if (Math.random() < dt) spawnTraffic(c, false); continue; }
    const e = c.e;
    pointOnEdge(e, c.s, tmp);
    const fx = tmp.fx * c.dir, fz = tmp.fz * c.dir;
    c.x = tmp.x - fz * c.lane; c.z = tmp.z + fx * c.lane;
    // Brake for the taxi or another car right ahead.
    let target = c.cruise;
    const px = player.x - c.x, pz = player.z - c.z, ahead = px * fx + pz * fz, side = Math.abs(-px * fz + pz * fx);
    if (ahead > 0 && ahead < 11 + c.r && side < 2.4) target = 0;
    for (const o of traffic) {
      if (o === c || !o.active || o.e !== e || o.dir !== c.dir) continue;
      const gap = (o.s - c.s) * c.dir;
      if (gap > 0 && gap < 9 + o.r && Math.abs(o.lane - c.lane) < 2) target = Math.min(target, o.v * 0.8);
    }
    if (c.hold > 0) { c.hold -= dt; target = 0; }
    c.v += clamp(target - c.v, -14 * dt, 5 * dt);
    c.s += c.v * dt * c.dir;
    if (c.s > e.len || c.s < 0) {
      const at = c.s > e.len ? e.b : e.a;
      const options = outOf[at].filter((o) => o.e !== e && (!c.bus || o.e.cls <= 1));
      const next = options.length ? pick(options) : null;
      if (!next) { spawnTraffic(c, false); continue; }
      c.e = next.e; c.dir = next.dir; c.s = next.dir === 1 ? 0 : next.e.len;
      c.lane = next.e.ow === 0 ? next.e.hw * 0.5 : clamp(c.lane, -0.45 * next.e.hw, 0.45 * next.e.hw);
      c.cruise = (c.bus ? 9 : rand(8, 12)) * (next.e.cls <= 1 ? 1.25 : 1);
    }
    const want = Math.atan2(fx, -fz);
    let dh = ((want - c.h + Math.PI) % TAU + TAU) % TAU - Math.PI;
    c.h += clamp(dh, -dt * 4, dt * 4);
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = -c.h;
    if (Math.hypot(c.x - player.x, c.z - player.z) > 380) spawnTraffic(c, false);
  }
}

// ---------- Routing ----------
const route = { place: null, edge: null, s: 0, px: 0, pz: 0, D: null, next: null, pts: [], dist: 0 };
function setTarget(place) {
  const h = corridor(place.x, place.z), e = h.e;
  const s = e.cum[h.s] + (e.cum[h.s + 1] - e.cum[h.s]) * h.t;
  Object.assign(route, { place, edge: e, s, px: h.qx, pz: h.qz });
  const n = nodes.length / 2, D = new Float32Array(n).fill(Infinity), next = new Array(n).fill(null), done = new Uint8Array(n);
  D[e.a] = s; D[e.b] = e.len - s;
  for (;;) {            // plain Dijkstra, backwards from the target along one-way rules
    let u = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && D[i] < best) { best = D[i]; u = i; }
    if (u < 0) break;
    done[u] = 1;
    for (const link of into[u]) {
      const nd = D[u] + link.e.len;
      if (nd < D[link.from]) { D[link.from] = nd; next[link.from] = { e: link.e, to: u, dir: link.dir }; }
    }
  }
  route.D = D; route.next = next;
}
function pushEdgePts(out, e, dir, from, to) {   // from/to are point indexes, inclusive
  if (dir === 1) for (let i = from; i <= to; i++) out.push(e.pts[i * 2], e.pts[i * 2 + 1]);
  else for (let i = from; i >= to; i--) out.push(e.pts[i * 2], e.pts[i * 2 + 1]);
}
function updateRoute() {
  const h = corridor(player.x, player.z), e = h.e, out = route.pts;
  out.length = 0;
  out.push(player.x, player.z);
  if (!e || !route.D) return;
  if (e === route.edge) { out.push(route.px, route.pz); route.dist = Math.hypot(route.px - player.x, route.pz - player.z); return; }
  const here = e.cum[h.s] + (e.cum[h.s + 1] - e.cum[h.s]) * h.t, last = e.pts.length / 2 - 1;
  const viaB = (e.ow >= 0 ? 0 : 400) + (e.len - here) + route.D[e.b];
  const viaA = (e.ow <= 0 ? 0 : 400) + here + route.D[e.a];
  let n;
  if (viaB <= viaA) { pushEdgePts(out, e, 1, h.s + 1, last); n = e.b; route.dist = e.len - here + route.D[e.b]; }
  else { pushEdgePts(out, e, -1, h.s, 0); n = e.a; route.dist = here + route.D[e.a]; }
  if (!isFinite(route.dist)) { out.length = 2; out.push(route.px, route.pz); route.dist = Math.hypot(route.px - player.x, route.pz - player.z); return; }
  for (let guard = 0; guard < 400 && route.next[n]; guard++) {
    const step = route.next[n], last2 = step.e.pts.length / 2 - 1;
    pushEdgePts(out, step.e, step.dir, step.dir === 1 ? 1 : last2 - 1, step.dir === 1 ? last2 : 0);
    n = step.to;
  }
  out.push(route.px, route.pz);
}
const ROUTE_MAX = 900;
const routeGeo = new THREE.BufferGeometry();
routeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROUTE_MAX * 18), 3));
const routeMat = new THREE.MeshBasicMaterial({ color: 0xf6c400, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
const routeMesh = new THREE.Mesh(routeGeo, routeMat);
routeMesh.frustumCulled = false;
scene.add(routeMesh);
function drawRoute() {
  const flat = [];
  pushRibbon(flat, route.pts.length > ROUTE_MAX * 2 ? route.pts.slice(0, ROUTE_MAX * 2) : route.pts, 1.1);
  const arr = routeGeo.attributes.position.array;
  const n = Math.min(flat.length / 2, ROUTE_MAX * 6);
  for (let i = 0; i < n; i++) { arr[i * 3] = flat[i * 2]; arr[i * 3 + 1] = 0.12; arr[i * 3 + 2] = flat[i * 2 + 1]; }
  routeGeo.attributes.position.needsUpdate = true;
  routeGeo.setDrawRange(0, n);
}
// Light beam over the place you are heading to.
const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 90, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xf6c400, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, fog: false }));
beam.position.y = 45;
const ring = new THREE.Mesh(new THREE.RingGeometry(5.2, 6.4, 28), new THREE.MeshBasicMaterial({ color: 0xf6c400, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14;
scene.add(beam, ring);

// ---------- Game ----------
const game = { playing: false, over: false, time: SHIFT_SECONDS, earned: 0, rides: 0, starSum: 0, phase: 'pickup', passenger: '', from: null, to: null, tripDist: 0, slow: 0, stars: 5, units: 0, routeT: 0 };
let best = 0;
try { best = Number(localStorage.getItem('taxi-teusaquillo-best')) || 0; } catch (e) { /* storage is optional */ }

function setPhaseColor(hex) { routeMat.color.setHex(hex); beam.material.color.setHex(hex); ring.material.color.setHex(hex); }
function newFare() {
  const far = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  // Try a few nearby places and take the one with the shortest legal drive (one-way streets can make a close place far).
  let from = null, bestDrive = Infinity;
  for (let i = 0, tried = 0; i < 60 && tried < 5; i++) {
    const c = pick(places), d = far(c, player);
    if (c === game.to || d < 220 || d > 1000) continue;
    tried++;
    setTarget(c); updateRoute();
    if (route.dist < bestDrive) { bestDrive = route.dist; from = c; }
  }
  from = from || pick(places.filter((p) => p !== game.to));
  let to = null;
  for (let i = 0; i < 40 && !to; i++) { const c = pick(places); if (c !== from && far(c, from) > 550) to = c; }
  to = to || pick(places.filter((p) => p !== from));
  Object.assign(game, { phase: 'pickup', from, to, passenger: pick(PASSENGERS), tripDist: 0, slow: 0, stars: 5, units: 0 });
  setTarget(from);
  setPhaseColor(0xf6c400);
  $('goal').dataset.phase = 'pickup';
  $('meter').dataset.on = 'false';
  $('lamp').textContent = 'LIBRE';
  game.routeT = 0;
}
function say(text, seconds = 3.2) {
  const el = $('say');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(say.t);
  say.t = setTimeout(() => el.classList.remove('show'), seconds * 1000);
}
function fareNow() { return Math.max(MIN_UNITS, game.units) * UNIT_PESOS; }
function arrive() {
  if (game.phase === 'pickup') {
    game.phase = 'drop';
    setTarget(game.to);
    setPhaseColor(0x38d67a);
    $('goal').dataset.phase = 'drop';
    $('meter').dataset.on = 'true';
    $('lamp').textContent = 'OCUPADO';
    say(`${game.passenger}: “${pick(ASKS).replace('{d}', game.to.name)}”`, 4);
    sfx.door();
  } else {
    const fare = fareNow(), tip = game.stars > 3 ? Math.round((fare * 0.1 * (game.stars - 3)) / 100) * 100 : 0;
    game.earned += fare + tip; game.rides += 1; game.starSum += game.stars;
    say(`${game.to.name}. ${pesos(fare)}${tip ? ' plus ' + pesos(tip) + ' tip' : ''}. ${'★'.repeat(game.stars)}${'☆'.repeat(5 - game.stars)}`, 4);
    sfx.cash();
    newFare();
  }
  game.routeT = 0;
}
function crash(hard) {
  if (player.crashCd > 0) return;
  player.crashCd = 1.2;
  player.shake = hard ? 0.5 : 0.25;
  sfx.crash();
  if (game.phase === 'drop' && game.stars > 1) { game.stars -= 1; say(`${game.passenger}: “${pick(['¡Uy! Careful.', 'Easy, easy.', 'My coffee!', '¡Pilas!'])}”`, 2); }
}
function endShift() {
  game.over = true; game.playing = false;
  if (game.earned > best) { best = game.earned; try { localStorage.setItem('taxi-teusaquillo-best', String(best)); } catch (e) { /* optional */ } }
  $('oRides').textContent = game.rides;
  $('oEarned').textContent = pesos(game.earned);
  $('oStars').textContent = game.rides ? (game.starSum / game.rides).toFixed(1) + ' ★' : 'No rides';
  $('oBest').textContent = pesos(best);
  $('over').hidden = false;
  $('again').focus();
  engine(0, false);
}
function startShift(saved) {
  const home = places.find((p) => p.name === 'Park Way') || places[0];
  const h = corridor(home.x, home.z);
  const fx = h.e.pts[h.s * 2 + 2] - h.e.pts[h.s * 2], fz = h.e.pts[h.s * 2 + 3] - h.e.pts[h.s * 2 + 1];
  Object.assign(player, { x: h.qx, z: h.qz, h: Math.atan2(fx, -fz), v: 0, steer: 0, crashCd: 0 });
  camH = player.h;
  Object.assign(game, { over: false, time: SHIFT_SECONDS, earned: 0, rides: 0, starSum: 0, to: null });
  if (saved && saved.time > 5) { game.time = saved.time; game.earned = saved.earned | 0; game.rides = saved.rides | 0; game.starSum = saved.starSum | 0; }
  newFare();
  $('over').hidden = true;
}

function updatePlayer(dt) {
  const p = player;
  const steerTarget = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  p.steer += clamp(steerTarget - p.steer, -dt * 7, dt * 7);
  if (input.gas) p.v += 8.5 * (1 - Math.max(0, p.v) / MAX_SPEED) * dt;
  if (input.brake) p.v -= (p.v > 0.3 ? 17 : 5) * dt;
  if (!input.gas && !input.brake) p.v -= Math.sign(p.v) * Math.min(Math.abs(p.v), 2.4 * dt);
  p.v = clamp(p.v, -6, MAX_SPEED);
  const grip = clamp(Math.abs(p.v) / 5, 0, 1) * (1 - 0.5 * clamp(Math.abs(p.v) / MAX_SPEED, 0, 1));
  p.h += p.steer * 2.1 * grip * Math.sign(p.v || 1) * dt;
  const fx = Math.sin(p.h), fz = -Math.cos(p.h);
  p.x += fx * p.v * dt; p.z += fz * p.v * dt;

  // Stay on the street: slide along the curb, and count a hard hit as a crash.
  const h = corridor(p.x, p.z);
  if (h.e) {
    p.road = h.e;
    if (h.margin > 0 && h.d > 0.001) {
      const nx = (p.x - h.qx) / h.d, nz = (p.z - h.qz) / h.d;
      p.x -= nx * h.margin; p.z -= nz * h.margin;
      const into = (fx * nx + fz * nz) * p.v;
      if (into > 5) { crash(into > 10); p.v *= 0.35; } else p.v *= 1 - Math.min(0.9, dt * 2.2);
    }
  }
  // Other vehicles.
  for (const c of traffic) {
    if (!c.active) continue;
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + 1.2;
    if (d < min && d > 0.001) {
      p.x += (dx / d) * (min - d); p.z += (dz / d) * (min - d);
      if (Math.abs(p.v) > 3) crash(Math.abs(p.v) > 11);
      p.v *= -0.3; c.hold = 1.5; c.v = 0;
    }
  }
  p.crashCd -= dt;
  p.mesh.position.set(p.x, 0, p.z);
  p.mesh.rotation.y = -p.h;
  p.mesh.rotation.z = -p.steer * grip * 0.05;
}

let camH = 0;
function updateCamera(dt) {
  const p = player;
  let dh = ((p.h - camH + Math.PI) % TAU + TAU) % TAU - Math.PI;
  camH += dh * Math.min(1, dt * 4.5);
  const fx = Math.sin(camH), fz = -Math.cos(camH), back = 8.5 + Math.abs(p.v) * 0.12;
  let sx = 0, sy = 0;
  if (p.shake > 0) { p.shake -= dt; sx = rand(-1, 1) * p.shake; sy = rand(-1, 1) * p.shake; }
  camera.position.set(p.x - fx * back + sx, 4.4 + sy, p.z - fz * back);
  camera.lookAt(p.x + fx * 9, 1.4, p.z + fz * 9);
}

// ---------- HUD ----------
const mapCtx = $('map').getContext('2d');
let stamp = 1;
const seen = new Uint32Array(8192);
function drawMap() {
  const g = mapCtx, R = 118, range = 250, k = R / range;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#20252a';
  g.fillRect(0, 0, 236, 236);
  g.translate(R, R); g.rotate(-camH); g.scale(k, k); g.translate(-player.x, -player.z);
  g.lineCap = 'round'; g.lineJoin = 'round';
  stamp++;
  const c0 = Math.floor((player.x - range * 1.45) / CELL), c1 = Math.floor((player.x + range * 1.45) / CELL);
  const r0 = Math.floor((player.z - range * 1.45) / CELL), r1 = Math.floor((player.z + range * 1.45) / CELL);
  for (let pass = 0; pass < 2; pass++) {
    g.beginPath();
    for (let cx = c0; cx <= c1; cx++) for (let cz = r0; cz <= r1; cz++) {
      const list = grid.get(cellKey(cx + 2048, cz + 2048));
      if (!list) continue;
      for (let i = 0; i < list.length; i += 2) {
        const ei = list[i], e = edges[ei];
        if ((e.cls <= 1) !== (pass === 1) || seen[ei] === stamp * 2 + pass) continue;
        seen[ei] = stamp * 2 + pass;
        g.moveTo(e.pts[0], e.pts[1]);
        for (let j = 2; j < e.pts.length; j += 2) g.lineTo(e.pts[j], e.pts[j + 1]);
      }
    }
    g.strokeStyle = pass ? '#aab2ba' : '#59616a';
    g.lineWidth = pass ? 13 : 8;
    g.stroke();
  }
  const phaseColor = game.phase === 'pickup' ? '#f6c400' : '#38d67a';
  if (route.pts.length >= 4) {
    g.beginPath();
    g.moveTo(route.pts[0], route.pts[1]);
    for (let j = 2; j < route.pts.length; j += 2) g.lineTo(route.pts[j], route.pts[j + 1]);
    g.strokeStyle = phaseColor; g.lineWidth = 11; g.stroke();
  }
  // Target: pinned to the rim when it is off the map.
  let tx = route.px - player.x, tz = route.pz - player.z;
  const td = Math.hypot(tx, tz), lim = range * 0.9;
  if (td > lim) { tx *= lim / td; tz *= lim / td; }
  g.fillStyle = phaseColor; g.strokeStyle = '#14171a'; g.lineWidth = 5;
  g.beginPath(); g.arc(player.x + tx, player.z + tz, 17, 0, TAU); g.fill(); g.stroke();
  // You, and where east (the mountains) is.
  g.setTransform(1, 0, 0, 1, R, R);
  g.fillStyle = '#f4f1ea'; g.strokeStyle = '#14171a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill(); g.stroke();
  g.rotate(-camH);
  g.fillStyle = '#f4f1ea'; g.font = '700 20px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('N', 0, -R + 16);
}
const hud = { street: '', units: -1, fare: -1, clock: '', earned: -1, title: '', sub: '' };
function setText(id, key, value) { if (hud[key] !== value) { hud[key] = value; $(id).textContent = value; } }
function drawHud() {
  setText('street', 'street', (player.road && player.road.name) || 'Sin nombre');
  setText('units', 'units', game.phase === 'drop' ? game.units : 0);
  setText('fare', 'fare', game.phase === 'drop' ? pesos(fareNow()) : '$ 0');
  const t = Math.max(0, Math.ceil(game.time));
  setText('clock', 'clock', `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`);
  setText('earned', 'earned', pesos(game.earned));
  const d = route.dist, far = d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m';
  const near = Math.hypot(route.px - player.x, route.pz - player.z) < 26;
  if (game.phase === 'pickup') {
    setText('goalTitle', 'title', `Pick up ${game.passenger}`);
    setText('goalSub', 'sub', near ? 'Stop next to the beam.' : `${game.from.name} · ${far}`);
  } else {
    setText('goalTitle', 'title', game.to.name);
    setText('goalSub', 'sub', near ? 'Stop next to the beam.' : `Drop off ${game.passenger} · ${far}`);
  }
}

// ---------- Sound ----------
let ac = null, muted = false, eng = null;
function startAudio() {
  if (ac) return;
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    ac.resume?.();
    const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0;
    o.connect(f).connect(g).connect(ac.destination); o.start();
    eng = { o, g };
  } catch (e) { ac = null; }
}
function engine(speed, on) {
  if (!eng) return;
  eng.o.frequency.setTargetAtTime(48 + Math.abs(speed) * 6.5, ac.currentTime, 0.08);
  eng.g.gain.setTargetAtTime(on && !muted ? 0.035 : 0, ac.currentTime, 0.1);
}
function tone(f0, f1, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
}
const sfx = {
  crash: () => { tone(160, 45, 0.3, 'square', 0.16); tone(900, 200, 0.12, 'sawtooth', 0.07); },
  door: () => { tone(220, 160, 0.08, 'square', 0.08); tone(660, 880, 0.15, 'sine', 0.1, 0.12); },
  cash: () => { tone(988, 988, 0.09, 'sine', 0.12); tone(1319, 1319, 0.25, 'sine', 0.12, 0.09); },
  tick: () => tone(1500, 1400, 0.03, 'square', 0.03),
};

// ---------- Input ----------
function bindPedal(id, key) {
  const el = $(id);
  const set = (on) => { input[key] = on; el.classList.toggle('on', on); };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); set(true); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => set(false));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPedal('left', 'left'); bindPedal('right', 'right'); bindPedal('gas', 'gas'); bindPedal('brake', 'brake');
const KEYS = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'gas', w: 'gas', W: 'gas', ArrowDown: 'brake', s: 'brake', S: 'brake', ' ': 'brake' };
window.addEventListener('keydown', (e) => { const k = KEYS[e.key]; if (k && game.playing) { input[k] = true; e.preventDefault(); } });
window.addEventListener('keyup', (e) => { const k = KEYS[e.key]; if (k) input[k] = false; });
window.addEventListener('blur', () => { input.left = input.right = input.gas = input.brake = false; });

$('play').addEventListener('click', () => {
  startAudio();
  $('intro').hidden = true;
  game.playing = true;
  say('Passenger waiting. Follow the yellow line.', 4);
});
$('again').addEventListener('click', () => { startShift(); game.playing = true; });
$('sound').addEventListener('click', (e) => {
  startAudio();
  muted = !muted;
  e.currentTarget.setAttribute('aria-pressed', String(muted));
  e.currentTarget.setAttribute('aria-label', muted ? 'Turn sound on' : 'Mute sound');
});

// ---------- Loop ----------
const clock = new THREE.Clock();
let frameNo = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  frameNo++;
  if (game.playing) {
    game.time -= dt;
    updatePlayer(dt);
    updateTraffic(dt);
    if (game.phase === 'drop') {
      game.tripDist += Math.abs(player.v) * dt;
      if (Math.abs(player.v) < 2) game.slow += dt;
      const units = START_UNITS + Math.floor(game.tripDist / 100) + Math.floor(game.slow / 24);
      if (units !== game.units) { game.units = units; sfx.tick(); }
    }
    game.routeT -= dt;
    if (game.routeT <= 0) { game.routeT = 0.35; updateRoute(); drawRoute(); }
    const near = Math.hypot(route.px - player.x, route.pz - player.z);
    if (near < 15 && Math.abs(player.v) < 1.6) arrive();
    if (game.time <= 0) endShift();
    engine(player.v, true);
  } else if (M) {
    updateTraffic(dt);
  }
  if (M) {
    beam.position.set(route.px, 45, route.pz);
    ring.position.set(route.px, 0.14, route.pz);
    ring.scale.setScalar(1 + Math.sin(performance.now() / 260) * 0.08);
    updateCamera(dt);
    for (const t of tiles) {
      const c = t.geometry.boundingSphere;
      t.visible = Math.hypot(c.center.x - player.x, c.center.z - player.z) < 660 + c.radius;
    }
    if (frameNo % 2 === 0) drawMap();
    if (game.from) drawHud();
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------- Boot ----------
async function boot(saved) {
  requestAnimationFrame(frame);
  try {
    const res = await fetch('teusaquillo.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    M = await res.json();
  } catch (err) {
    $('play').textContent = 'Map failed to load';
    $('goalTitle').textContent = 'The street map did not load. Reload the page to try again.';
    return;
  }
  buildNetwork();
  for (const [name, x, z] of M.places) places.push({ name, x: x / 10, z: z / 10 });
  buildGround();
  buildBuildings();
  buildTrees();
  buildCerros();
  player.mesh = buildCar(0xf6c400, true);
  startShift(saved);
  buildTraffic();
  updateRoute(); drawRoute();
  $('play').disabled = false;
  $('play').textContent = 'Start the shift';
  window.claude?.hot?.snapshot?.(() => ({ time: game.time, earned: game.earned, rides: game.rides, starSum: game.starSum }));
}
// Small handle for automated checks.
window.taxi = { game, player, route, input };
if (window.claude?.hot?.ready) window.claude.hot.ready((d) => boot(d ?? {}));
else boot(window.claude?.hot?.data ?? {});
