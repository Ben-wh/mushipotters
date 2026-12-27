import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

/*
 * The Crooked House, Lavenham: a procedural model.
 * Drawn as an ink elevation: white paper fills, ink edges, cobalt leaded lights.
 * Timber-framed, jettied first floor, a steep gable that leans left,
 * a tiled roof with a sagging ridge, a brick chimney, leaded windows and topiary pots.
 * Everything is built straight and square, then bent by crook() to give the famous lean.
 */

/* ---------- small helpers ---------- */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(11);
const M4 = () => new THREE.Matrix4();
const T = (x, y, z) => M4().makeTranslation(x, y, z);
const R = (x, y, z) => M4().makeRotationFromEuler(new THREE.Euler(x, y, z));
const mul = (...ms) => ms.reduce((a, b) => a.multiply(b), M4());
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- textures (painted on small canvases, tile seamlessly) ---------- */
function tex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
// line-drawing textures: fine ink courses on white paper, like a pen elevation
const INK = '#1b2530', COBALT = '#1724a0';
function makeTextures() {
  const paper = (g, s) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s); };
  // leaded lights: one diamond per tile, cobalt cames
  const lattice = tex(64, (g, s) => {
    paper(g, s);
    g.strokeStyle = COBALT; g.lineWidth = 2.2;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(s, s); g.moveTo(s, 0); g.lineTo(0, s); g.stroke();
  });
  // roof: tile courses with staggered joints
  const tiles = tex(256, (g, s) => {
    paper(g, s);
    const rows = 3, cols = 4, th = s / rows, tw = s / cols;
    g.strokeStyle = 'rgba(27,37,48,.55)'; g.lineWidth = 2;
    for (let r = 0; r < rows; r++) {
      const y = r * th + th - 2;
      g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
      g.lineWidth = 1.2;
      for (let c = 0; c <= cols; c++) {
        const x = c * tw + (r % 2) * tw / 2;
        g.beginPath(); g.moveTo(x, r * th + th * 0.45); g.lineTo(x, r * th + th - 2); g.stroke();
      }
      g.lineWidth = 2;
    }
  });
  const brick = tex(128, (g, s) => {
    paper(g, s);
    const rows = 4, bh = s / rows, bw = s / 2;
    g.strokeStyle = 'rgba(27,37,48,.4)'; g.lineWidth = 1.5;
    for (let r = 0; r < rows; r++) {
      g.beginPath(); g.moveTo(0, r * bh + 1); g.lineTo(s, r * bh + 1); g.stroke();
      for (let c = 0; c <= 2; c++) {
        const x = c * bw + (r % 2) * bw / 2;
        g.beginPath(); g.moveTo(x, r * bh); g.lineTo(x, r * bh + bh); g.stroke();
      }
    }
  });
  const planks = tex(128, (g, s) => {
    paper(g, s);
    g.strokeStyle = 'rgba(27,37,48,.45)'; g.lineWidth = 1.5;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * s / 4 + 1, 0); g.lineTo(i * s / 4 + 1, s); g.stroke(); }
  });
  return { lattice, tiles, brick, planks };
}

/* ---------- geometry collection: everything with one material is merged into one mesh ---------- */
const parts = {};
const seg = (s) => Math.max(1, Math.ceil(s / 0.45));
function push(key, g) { (parts[key] ||= []).push(g.index ? g.toNonIndexed() : g); }
function box(key, w, h, d, m) {
  const g = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  g.applyMatrix4(m);
  push(key, g);
}

/* A timber-framed wall in its own frame: face at local z = 0 pointing +z, u along +x, v = height. */
const FR = 0.09; // window / door frame width
function wall(M, width, y0, y1, { spacing = 0.42, rails = [], openings = [] } = {}) {
  const h = y1 - y0;
  box('plaster', width, h, 0.16, mul(M, T(width / 2, (y0 + y1) / 2, -0.08)));
  box('timber', width + 0.04, 0.18, 0.2, mul(M, T(width / 2, y0 + 0.09, -0.06)));   // sill beam
  box('timber', width + 0.04, 0.18, 0.2, mul(M, T(width / 2, y1 - 0.09, -0.06)));   // wall plate
  for (const u of [0.1, width - 0.1]) box('timber', 0.2, h, 0.22, mul(M, T(u, y0 + h / 2, -0.07)));

  const blocks = openings.map((o) => ({ u0: o.u0 - FR, u1: o.u1 + FR, v0: o.v0 - FR, v1: o.v1 + FR }));
  // close studding, broken around openings
  const n = Math.max(1, Math.round((width - 0.2) / spacing));
  const step = (width - 0.2) / n;
  for (let i = 1; i < n; i++) {
    const u = 0.1 + i * step;
    let runs = [[y0 + 0.18, y1 - 0.18]];
    for (const b of blocks) {
      if (u + 0.065 < b.u0 || u - 0.065 > b.u1) continue;
      runs = runs.flatMap(([a, z]) => [[a, Math.min(z, b.v0)], [Math.max(a, b.v1), z]]).filter(([a, z]) => z - a > 0.06);
    }
    for (const [a, z] of runs) box('timber', 0.13, z - a, 0.08, mul(M, T(u, (a + z) / 2, 0)));
  }
  for (const v of rails) {
    let runs = [[0.2, width - 0.2]];
    for (const b of blocks) {
      if (v + 0.07 < b.v0 || v - 0.07 > b.v1) continue;
      runs = runs.flatMap(([a, z]) => [[a, Math.min(z, b.u0)], [Math.max(a, b.u1), z]]).filter(([a, z]) => z - a > 0.06);
    }
    for (const [a, z] of runs) box('timber', z - a, 0.14, 0.08, mul(M, T((a + z) / 2, v, 0)));
  }
  for (const o of openings) {
    const w = o.u1 - o.u0, oh = o.v1 - o.v0, cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2;
    box('timber', w + 2 * FR, FR, 0.13, mul(M, T(cu, o.v1 + FR / 2, 0.015)));
    box('timber', w + 2 * FR + 0.06, FR, 0.16, mul(M, T(cu, o.v0 - FR / 2, 0.03)));
    for (const u of [o.u0 - FR / 2, o.u1 + FR / 2]) box('timber', FR, oh, 0.13, mul(M, T(u, cv, 0.015)));
    if (o.type === 'door') {
      box('door', w, oh, 0.05, mul(M, T(cu, cv, -0.01)));
      box('iron', 0.05, 0.05, 0.06, mul(M, T(o.u1 - 0.14, o.v0 + oh * 0.48, 0.03))); // latch
    } else {
      box('glass', w, oh, 0.02, mul(M, T(cu, cv, -0.005)));
      const lights = o.lights || 1;
      for (let i = 1; i < lights; i++) box('timber', 0.06, oh, 0.08, mul(M, T(o.u0 + (w * i) / lights, cv, 0.01)));
    }
  }
}

/* A triangular gable in its own frame (u centred on 0), studded and railed, plaster behind. */
function gable(M, base, hw, apex, { spacing = 0.42, rails = [] } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(-hw, base); shape.lineTo(hw, base); shape.lineTo(0, apex); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  g.translate(0, 0, -0.16);
  g.applyMatrix4(M);
  push('plaster', g);
  const slope = (apex - base) / hw;
  const n = Math.round((2 * hw) / spacing);
  for (let i = 1; i < n; i++) {
    const u = -hw + (i * 2 * hw) / n;
    const top = apex - slope * (Math.abs(u) + 0.07);
    if (top - base > 0.2) box('timber', 0.13, top - base, 0.08, mul(M, T(u, (base + top) / 2, 0)));
  }
  for (const v of rails) {
    const half = (apex - v) / slope - 0.06;
    if (half > 0.2) box('timber', half * 2, 0.14, 0.08, mul(M, T(0, v, 0)));
  }
}

/* The lean: built square, then pushed over as in the photo. The ground floor stays upright; the
   jettied floor and gable lean left (more the higher they go), dip a touch right, and the ridge sags slightly. */
function crook(g) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const jetty = smooth(2.4, 2.9, y);
    // like the photo: the ground floor stands plumb; above the jetty the upper floor leans left
    // and the gable leans further (~0.25 m at the tie beam, ~0.6 m at the apex)
    const up = Math.max(0, y - 2.6) * jetty;
    const lean = 0.085 * up + 0.006 * up * up;
    const sag = 0.07 * Math.sin(Math.PI * Math.min(1, Math.max(0, (z + 2.6) / 5.6))) * smooth(5.2, 8.1, y);
    p.setXYZ(i,
      x - lean,
      y - 0.015 * x * jetty - sag,
      z + 0.01 * up);
  }
  g.computeVertexNormals();
}

// world-aligned planar UVs so textures keep one scale across every beam and panel
function planarUV(g, su, sv) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); }
    else if (ay >= az) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u * su, v * sv);
  }
}

/* ---------- the house ---------- */
const D = 4.6;            // depth front to back
const ZF = D / 2;         // ground-floor front face
const ZJ = ZF + 0.32;     // jettied first-floor face
const ZG = ZJ + 0.15;     // gable face (jettied again)
const RIDGE = 8.05, GABLE_HW = 2.3, GABLE_BASE = 5.2, APEX = 8.0;
const PITCH = (APEX - GABLE_BASE) / GABLE_HW;

function buildShell() {
  const front = T(-2.1, 0, ZF);
  const right = (x, z) => mul(T(x, 0, z), R(0, Math.PI / 2, 0));
  const left = (x, z) => mul(T(x, 0, z), R(0, -Math.PI / 2, 0));
  const back = (x, z) => mul(T(x, 0, z), R(0, Math.PI, 0));

  // brick plinth and stone steps
  box('brick', 4.36, 0.28, 0.34, T(0, 0.14, ZF - 0.13));
  box('brick', 0.34, 0.28, D, T(2.13, 0.14, 0));
  box('brick', 0.34, 0.28, D, T(-2.13, 0.14, 0));
  box('brick', 4.36, 0.28, 0.34, T(0, 0.14, -ZF + 0.13));
  box('stone', 1.2, 0.16, 0.42, T(-0.6, 0.08, ZF + 0.2));
  box('stone', 1.05, 0.14, 0.2, T(-0.6, 0.23, ZF + 0.08));

  // ground floor: door left of centre, two leaded windows to the right
  wall(front, 4.2, 0.28, 2.55, {
    rails: [2.3],
    openings: [
      { type: 'door', u0: 1.05, u1: 1.9, v0: 0.32, v1: 2.18 },
      { type: 'window', u0: 2.4, u1: 3.0, v0: 1.0, v1: 2.05, lights: 2 },
      { type: 'window', u0: 3.2, u1: 3.8, v0: 1.0, v1: 2.05, lights: 2 },
    ],
  });
  wall(right(2.1, ZF), D, 0.28, 2.55, { spacing: 0.46, rails: [1.4] });
  wall(left(-2.1, -ZF), D, 0.28, 2.55, { spacing: 0.46, rails: [1.4] });
  wall(back(2.1, -ZF), 4.2, 0.28, 2.55, { spacing: 0.5, rails: [1.4],
    openings: [{ type: 'window', u0: 1.6, u1: 2.4, v0: 1.0, v1: 1.9, lights: 2 }] });

  // the jetty: bressumer beam, soffit and joist ends
  box('timber', 4.56, 0.26, 0.16, T(0, 2.68, ZJ + 0.02));
  box('timber', 4.4, 0.08, 0.36, T(0, 2.53, ZF + 0.17));
  for (let i = 0; i < 12; i++) box('timber', 0.12, 0.12, 0.34, T(-2.05 + i * 0.373, 2.43, ZF + 0.17));

  // first floor: the three-light leaded window
  wall(T(-2.2, 0, ZJ), 4.4, 2.81, 5.0, {
    rails: [3.35, 4.55],
    openings: [{ type: 'window', u0: 1.35, u1: 3.05, v0: 3.45, v1: 4.45, lights: 3 }],
  });
  wall(right(2.2, ZJ), D + 0.32, 2.55, 5.38, { rails: [3.9],
    openings: [{ type: 'window', u0: 1.4, u1: 2.3, v0: 3.4, v1: 4.3, lights: 2 }] });
  wall(left(-2.2, -ZF), D + 0.32, 2.55, 5.38, { rails: [3.9] });
  wall(back(2.2, -ZF), 4.4, 2.55, 5.2, { rails: [3.9] });

  // tie beam carrying the jettied gable, then the gable itself
  box('timber', 4.7, 0.24, 0.34, T(0, 5.08, ZJ + 0.0));
  gable(T(0, 0, ZG), GABLE_BASE, GABLE_HW, APEX, { rails: [6.55] });
  gable(back(0, -ZF), GABLE_BASE, GABLE_HW, APEX, { spacing: 0.55, rails: [6.55] });

  // roof: two tiled slopes, a ridge, bargeboards and a finial
  const eaveX = 2.6;
  const L = Math.hypot(eaveX, eaveX * PITCH);
  const ang = Math.atan(PITCH);
  const zLen = D + 0.15 + 0.35 + 0.35;
  const zMid = (ZG + 0.3 - ZF - 0.3) / 2;
  for (const sgn of [1, -1]) {
    const cx = (sgn * eaveX) / 2, cy = RIDGE - (eaveX * PITCH) / 2;
    const nx = Math.sin(ang) * sgn * 0.08, ny = Math.cos(ang) * 0.08;
    box('tile', L, 0.16, zLen, mul(T(cx + nx, cy + ny, zMid), R(0, 0, -sgn * ang)));
    // bargeboard tucked under the roof edge at the front
    box('timber', L - 0.1, 0.26, 0.07, mul(T(cx - nx * 1.2, cy - ny * 1.2, ZG + 0.16), R(0, 0, -sgn * ang)));
  }
  box('tile', 0.26, 0.26, zLen + 0.04, mul(T(0, RIDGE + 0.14, zMid), R(0, 0, Math.PI / 4)));
  box('timber', 0.1, 0.75, 0.1, T(0, APEX - 0.1, ZG + 0.2)); // finial / pendant

  // chimney stack on the right slope, towards the back
  box('brick', 0.8, 3.5, 0.62, T(1.05, 7.45, -1.05));
  box('brick', 0.92, 0.14, 0.74, T(1.05, 9.25, -1.05));
  for (const dx of [-0.19, 0.19]) {
    const pot = new THREE.CylinderGeometry(0.1, 0.13, 0.46, 8, 1);
    pot.translate(1.05 + dx, 9.55, -1.05);
    push('terracotta', pot);
  }
}

/* Outline of a rounded form (pots, topiary): an ink shell pushed out along the normals,
   drawn back-faces only, so just its rim shows around the white body. */
function hull(geo, width) {
  const g = mergeVertices(geo.clone().deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) + n.getX(i) * width, p.getY(i) + n.getY(i) * width, p.getZ(i) + n.getZ(i) * width);
  }
  return g;
}

/* topiary in pots along the front (these stay upright: they're not part of the crooked frame) */
function buildGarden(fill, ink, outline, washed) {
  const group = new THREE.Group();
  const potGeo = [], leafGeo = [];
  const bumpy = (geo, seed) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + 0.07 * Math.sin(x * 17 + seed) * Math.sin(y * 19 + seed * 2) + 0.04 * Math.sin(z * 23 + y * 7);
      p.setXYZ(i, x * k, y * k, z * k);
    }
    return geo;
  };
  const plant = (x, z, kind, s = 1) => {
    const pot = new THREE.CylinderGeometry(0.24 * s, 0.17 * s, 0.4 * s, 28, 1);
    pot.translate(x, 0.2 * s, z);
    potGeo.push(pot.toNonIndexed());
    const g = kind === 'cone'
      ? bumpy(new THREE.ConeGeometry(0.3 * s, 1.1 * s, 24, 8).toNonIndexed(), x * 3).translate(x, 0.95 * s, z)
      : bumpy(new THREE.IcosahedronGeometry(0.33 * s, 3), x * 3).translate(x, 0.68 * s, z);
    leafGeo.push(g);
  };
  plant(-1.65, ZF + 0.42, 'ball', 1);
  plant(0.22, ZF + 0.5, 'cone', 1);
  plant(0.78, ZF + 0.55, 'ball', 0.8);
  plant(1.32, ZF + 0.42, 'ball', 0.95);
  plant(1.85, ZF + 0.6, 'ball', 0.7);
  const pots = mergeGeometries(potGeo);
  const leaves = mergeGeometries(leafGeo);
  group.add(washed(new THREE.Mesh(pots, fill)), washed(new THREE.Mesh(leaves, fill)));
  group.add(washed.shade(pots), washed.shade(leaves));
  group.add(new THREE.Mesh(hull(pots, 0.018), outline), new THREE.Mesh(hull(leaves, 0.018), outline));
  group.add(lines(new THREE.EdgesGeometry(pots, 40), ink, [0.3, 0.6])); // pot rims
  return group;
}

/* ---------- the drawing animation ----------
 * Every ink segment gets a start time and a duration (0..1 of the drawing). The line shader grows
 * each segment from its start point as uDraw advances, so the house is sketched stroke by stroke.
 * Fills stay invisible (depth only) while it draws, then the tints, textures and blue shadows wash in.
 */
export const drawUniforms = { uDraw: { value: 0 }, uFill: { value: 0 } };

// add the grow-in hook to a LineMaterial
export function drawable(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDraw = drawUniforms.uDraw;
    sh.vertexShader = sh.vertexShader
      .replace('attribute vec3 instanceEnd;', 'attribute vec3 instanceEnd;\nattribute vec2 instanceDraw;\nuniform float uDraw;\nvarying float vDraw;')
      .replace('vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
        `float dk = clamp( ( uDraw - instanceDraw.x ) / instanceDraw.y, 0.0, 1.0 );
        vDraw = dk;
        vec4 end = modelViewMatrix * vec4( mix( instanceStart, instanceEnd, max( dk, 0.002 ) ), 1.0 );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying float vDraw;\nvoid main() {\n  if ( vDraw <= 0.0 ) discard;');
  };
  mat.customProgramCacheKey = () => 'drawable';
  return mat;
}

// pairs of points -> drawable line segments. Each stroke starts at its lower (then left) end;
// timing sweeps bottom-to-top and left-to-right within the phase [from, to] of the drawing.
const BOUNDS = { y0: 0, y1: 9.8, x0: -2.7, x1: 2.7 };
export function strokes(pos, mat, [from, to]) {
  const n = pos.length / 6;
  const out = new Float32Array(pos.length);
  const draw = new Float32Array(n * 2);
  const span = to - from;
  for (let i = 0; i < n; i++) {
    let a = [pos[i * 6], pos[i * 6 + 1], pos[i * 6 + 2]], b = [pos[i * 6 + 3], pos[i * 6 + 4], pos[i * 6 + 5]];
    if (b[1] < a[1] - 0.02 || (Math.abs(b[1] - a[1]) <= 0.02 && b[0] < a[0])) [a, b] = [b, a];
    out.set(a, i * 6); out.set(b, i * 6 + 3);
    const yn = (a[1] - BOUNDS.y0) / (BOUNDS.y1 - BOUNDS.y0);
    const xn = (a[0] - BOUNDS.x0) / (BOUNDS.x1 - BOUNDS.x0);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    draw[i * 2] = from + span * 0.85 * Math.min(1, Math.max(0, 0.72 * yn + 0.28 * xn));
    draw[i * 2 + 1] = Math.max(0.004, span * 0.06 * (len / 0.45)); // steady pen speed
  }
  const geo = new LineSegmentsGeometry().setPositions(out);
  geo.setAttribute('instanceDraw', new THREE.InstancedBufferAttribute(draw, 2));
  return new LineSegments2(geo, mat);
}
const lines = (edges, mat, phase) => strokes(edges.attributes.position.array, mat, phase);

export function createHouse() {
  for (const k of Object.keys(parts)) delete parts[k];
  const t = makeTextures();
  // white fills sit a hair behind the lines so every edge draws cleanly on top
  const fills = [];
  const basic = (o) => {
    const m = new THREE.MeshBasicMaterial({ color: '#ffffff', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...o });
    // tints and textures wash in from plain white once the drawing is done
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFill = drawUniforms.uFill;
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'uniform float uFill;\nvoid main() {')
        .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = mix( vec3( 1.0 ), diffuseColor.rgb, uFill );');
    };
    m.customProgramCacheKey = () => 'fill';
    fills.push(m);
    return m;
  };
  const fill = basic({});
  const mats = {
    plaster: fill,
    timber: basic({ color: '#f2efe9' }), // the faintest stone tint, so the frame reads
    glass: basic({ map: t.lattice }),
    tile: basic({ map: t.tiles }),
    brick: basic({ map: t.brick }),
    door: basic({ map: t.planks }),
  };
  const uvScale = { glass: [7, 5], tile: [0.75, 1.1], brick: [1.4, 2.6], door: [1.2, 1.2] };
  const ink = drawable(new LineMaterial({ color: INK, linewidth: 1.4, worldUnits: false }));
  const cobaltInk = drawable(new LineMaterial({ color: COBALT, linewidth: 1.4, worldUnits: false }));
  const outline = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide, transparent: true, opacity: 0 });
  // blue shadow wash: a see-through copy of each surface that only shows where shadow falls
  const wash = new THREE.ShadowMaterial({ color: '#2a47c8', opacity: 0.32, depthWrite: false });
  const washed = (mesh) => { mesh.castShadow = true; return mesh; };
  washed.shade = (g) => { const m = new THREE.Mesh(g, wash); m.receiveShadow = true; m.renderOrder = 1; return m; };

  // when each part is drawn: walls first, then the frame, openings, roof and chimney last
  const PHASE = {
    plaster: [0.0, 0.42], timber: [0.12, 0.72], door: [0.5, 0.75], iron: [0.6, 0.75],
    glass: [0.55, 0.85], stone: [0.05, 0.25], brick: [0.6, 0.95], tile: [0.62, 0.95], terracotta: [0.8, 1.0],
  };

  buildShell();

  const house = new THREE.Group();
  for (const [key, list] of Object.entries(parts)) {
    const g = mergeGeometries(list.map((x) => { const y = x.clone(); y.deleteAttribute('uv'); y.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2)); return y; }));
    planarUV(g, ...(uvScale[key] || [1, 1]));
    crook(g);
    house.add(washed(new THREE.Mesh(g, mats[key] || fill)), washed.shade(g));
    house.add(lines(new THREE.EdgesGeometry(g, 20), key === 'glass' ? cobaltInk : ink, PHASE[key] || [0.1, 0.6]));
  }
  house.add(buildGarden(fill, ink, outline, washed));
  house.userData.lineMaterials = [ink, cobaltInk];
  // draw: 0..1 of the sketch; fill: 0..1 of the colour wash afterwards
  house.userData.setDrawing = (draw, fill) => {
    drawUniforms.uDraw.value = draw;
    drawUniforms.uFill.value = fill;
    outline.opacity = Math.min(1, Math.max(0, (draw - 0.3) / 0.3)); // plant silhouettes ink in
    wash.opacity = 0.32 * fill;
    // until the colour washes in, fills only hide the lines behind them (the graph shows through)
    for (const m of fills) m.colorWrite = fill > 0;
  };
  house.userData.setDrawing(0, 0);
  return house;
}
