// Procedural model of the Mushi Potters "sunburst" bud vase.
// Round thrown body with throwing rings, narrow neck, flared trumpet lip.
// Glaze is painted into a generated texture in a worker (glaze-worker.js): celadon cream with ochre bands, cobalt
// rays brushed down from the neck (feathered edges, teal bleed), speckled blue lip.
import * as THREE from 'three';

const TAU = Math.PI * 2;

const VASE = {
  shoulderY: 1.894, // where the round body meets the neck
  rimY: 2.43,
  ring: 0.09, // throwing-ring spacing
};

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/* ---------------- profile ---------------- */

function buildProfile() {
  const raw = [];
  const marks = {};
  const p = (x, y) => raw.push(new THREE.Vector2(x, y));

  // underside + small foot (bare clay)
  p(0, 0.03); p(0.34, 0.03); p(0.4, 0.008); p(0.46, 0.0); p(0.5, 0.03);
  marks.foot = raw.length - 1;

  // round body with throwing rings
  const cy = 0.98, ry = 0.98;
  const f0 = -Math.acos(0.52), f1 = Math.acos(0.36);
  const N = 260;
  for (let i = 0; i <= N; i++) {
    const f = f0 + ((f1 - f0) * i) / N;
    const y = cy + ry * Math.sin(f);
    const ripple = 0.0011 * Math.sin((TAU * y) / VASE.ring) * smooth(0.1, 0.4, y) * (1 - smooth(1.7, 1.88, y));
    p(Math.cos(f) + ripple, y);
  }
  marks.shoulder = raw.length - 1;

  // neck flaring into the trumpet lip
  const neck = new THREE.CatmullRomCurve3(
    [[0.36, VASE.shoulderY], [0.26, 1.96], [0.215, 2.04], [0.22, 2.14], [0.28, 2.25], [0.38, 2.34], [0.47, 2.4]]
      .map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  neck.getPoints(60).slice(1).forEach((v) => p(v.x, v.y));
  marks.rimStart = raw.length - 1;

  // rolled rim
  const c = new THREE.Vector2(0.458, 2.413), rr = 0.018;
  const a0 = Math.atan2(2.4 - c.y, 0.47 - c.x);
  for (let i = 1; i <= 12; i++) {
    const a = a0 + (Math.PI * i) / 12;
    p(c.x + rr * Math.cos(a), c.y + rr * Math.sin(a));
  }
  marks.inner = raw.length - 1;

  // inside of the lip, down the neck to a hidden floor
  const inner = new THREE.CatmullRomCurve3(
    [[0.44, 2.42], [0.36, 2.36], [0.26, 2.27], [0.19, 2.17], [0.175, 2.08], [0.17, 1.98], [0.12, 1.9], [0, 1.86]]
      .map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  inner.getPoints(50).slice(1).forEach((v) => p(v.x, v.y));

  // resample by arc length so texture v == distance along the surface
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + raw[i].distanceTo(raw[i - 1]));
  const L = cum[cum.length - 1];
  const fr = {
    foot: cum[marks.foot] / L,
    shoulder: cum[marks.shoulder] / L,
    rimStart: cum[marks.rimStart] / L,
    inner: cum[marks.inner] / L,
  };
  const M = 640;
  const pts = [];
  let j = 0;
  for (let i = 0; i < M; i++) {
    const s = (L * i) / (M - 1);
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    pts.push(new THREE.Vector2().lerpVectors(raw[j], raw[j + 1], t));
  }
  const at = (v) => pts[Math.min(M - 1, Math.max(0, Math.round(v * (M - 1))))];
  return { pts, at, fr };
}

/* ---------------- glaze (painted in a worker) ---------------- */

const TEX = 2048;

function paintInWorker(profile) {
  const { pts, fr } = profile;
  const xs = new Float32Array(pts.map((p) => p.x));
  const ys = new Float32Array(pts.map((p) => p.y));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./glaze-worker.js', import.meta.url));
    worker.onmessage = (e) => { resolve(e.data.data); worker.terminate(); };
    worker.onerror = (err) => { reject(err); worker.terminate(); };
    worker.postMessage({ size: TEX, xs, ys, fr, shoulderY: VASE.shoulderY, rimY: VASE.rimY, ring: VASE.ring }, [xs.buffer, ys.buffer]);
  });
}

/* ---------------- assemble ---------------- */

export async function createPot(renderer) {
  const profile = buildProfile();
  const data = await paintInWorker(profile);

  const map = new THREE.DataTexture(data, TEX, TEX, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  map.needsUpdate = true;

  const glaze = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });

  const body = new THREE.Mesh(new THREE.LatheGeometry(profile.pts, 200), glaze);
  body.castShadow = true;
  body.receiveShadow = true;

  const pot = new THREE.Group();
  pot.add(body);
  // pivot about the middle so it tumbles nicely
  pot.position.y = -VASE.rimY / 2;
  const root = new THREE.Group();
  root.add(pot);
  root.userData.halfHeight = VASE.rimY / 2;
  return root;
}
