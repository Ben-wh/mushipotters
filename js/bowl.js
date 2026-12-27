import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/*
 * Commissions: the noodle bowl (navy outside, teal running over the rim, chopsticks across).
 * Its entrance is tied to scroll: as the section comes up the bowl rises into frame, swings
 * round and tips towards you to show the glaze inside; once in place it keeps turning slowly.
 * Renders only while on screen. ?q=1 shows it fully in place (for screenshots).
 */
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---------------- noise + texture painting ---------------- */

function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// value noise, wrapping every `per` cells in x (so textures tile around a lathe)
function vnoise(x, y, per) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (k) => ((k % per) + per) % per;
  const a = hash(w(xi), yi), b = hash(w(xi + 1), yi), c = hash(w(xi), yi + 1), d = hash(w(xi + 1), yi + 1);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, per, oct = 4) {
  let s = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * vnoise(x, y, per); norm += amp; x *= 2; y *= 2; per *= 2; amp *= 0.5; }
  return s / norm;
}
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// paint a texture where u runs around the pot (0..1) and v up it (0 = bottom, 1 = top)
function paint(w, h, fn) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1); // DataTexture row 0 is the bottom (v = 0)
    for (let x = 0; x < w; x++) {
      const c = fn(x / w, v);
      const i = (y * w + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
  }
  return texture(new THREE.DataTexture(data, w, h, THREE.RGBAFormat));
}
function texture(tex) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* ---------------- geometry helpers ---------------- */

// lathe with the seam at the back and texture v = height (y0..y1), so painted bands stay level
function lathe(pts, y0, y1, segs = 160) {
  const g = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs, Math.PI, TAU);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setY(i, clamp((pos.getY(i) - y0) / (y1 - y0)));
  return g;
}
const curve = (pts, n) => new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getPoints(n).map((v) => [v.x, v.y]);
const glazeMat = (map, o = {}) => new THREE.MeshPhysicalMaterial({ map, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1, ...o });
const flat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.12, ...o });


/* ---------------- the noodle bowl ---------------- */
function noodleBowl() {
  const H = 0.5;
  const navy = [22, 32, 46], navyHi = [42, 72, 92], teal = [66, 138, 148], tealHi = [140, 200, 200];
  const outMap = paint(1024, 256, (u, v) => {
    if (v < 0.09) return [176, 166, 150]; // bare foot
    const c = mix(navy, navyHi, Math.pow(fbm(u * 10, v * 6, 10), 2) * 1.6);
    const tealEdge = 0.8 - Math.pow(vnoise(u * 28, 1.7, 28), 2.5) * 0.5;
    const k = smooth(tealEdge - 0.04, tealEdge + 0.04, v);
    return mix(c, mix(teal, tealHi, vnoise(u * 60, v * 8, 60)), k * 0.9);
  });
  const inMap = paint(1024, 256, (u, v) => {
    const c = mix([150, 206, 200], [184, 224, 214], fbm(u * 8, v * 5, 8));
    const dark = 0.8 - Math.pow(vnoise(u * 26, 5.1, 26), 2) * 0.32;
    const k = smooth(dark - 0.05, dark + 0.03, v);
    return mix(c, mix([28, 58, 88], [70, 118, 136], vnoise(u * 70, v * 6, 70)), k);
  });
  const outer = [[0, 0.025], [0.17, 0.025], [0.18, 0], [0.22, 0], [0.23, 0.04], ...curve([[0.23, 0.04], [0.33, 0.12], [0.43, 0.25], [0.49, 0.38], [0.51, H]], 50).slice(1)];
  const inner = curve([[0.495, H], [0.47, 0.38], [0.4, 0.25], [0.28, 0.13], [0.12, 0.085], [0, 0.08]], 50);
  const g = new THREE.Group();
  const outGeo = lathe(outer, 0, H), inGeo = lathe(inner, 0, H);
  const rimGeo = new THREE.TorusGeometry(0.503, 0.009, 8, 160);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.translate(0, H, 0);

  // the chopstick rest: one stretch of the rim is pinched and folded slightly inwards and down,
  // so the thin ends of the chopsticks can sit in it (on the -x side)
  const FOLD = Math.PI, WIDTH = 0.3, IN = 0.17, DROP = 0.05;
  const fold = (geo, y0) => {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      let da = Math.atan2(z, x) - FOLD;
      da -= Math.round(da / TAU) * TAU;
      const w = Math.exp(-((da / WIDTH) ** 2)) * smooth(y0, H + 0.01, y);
      if (w < 1e-3) continue;
      const k = 1 - IN * w;
      pos.setXYZ(i, x * k, y - DROP * w, z * k);
    }
    geo.computeVertexNormals();
  };
  fold(outGeo, H - 0.16);
  fold(inGeo, H - 0.16);
  fold(rimGeo, H - 0.16);

  const out = new THREE.Mesh(outGeo, glazeMat(outMap));
  const ins = new THREE.Mesh(inGeo, glazeMat(inMap, { side: THREE.DoubleSide }));
  const rim = new THREE.Mesh(rimGeo, flat('#1c3242'));

  // chopsticks: thin ends resting in the fold (tips just past it), thick ends over the far rim
  const wood = new THREE.MeshStandardMaterial({ color: '#c39168', roughness: 0.6 });
  const L = 1.36, rFold = 0.503 * (1 - IN), yFold = H - DROP + 0.009;
  for (const [dz, spread] of [[-0.028, -0.05], [0.028, 0.05]]) {
    const thinR = 0.011, thickR = 0.019;
    // resting points: on the fold's lip, and on the rim opposite (slightly fanned apart)
    const rest = new THREE.Vector3(-rFold, yFold + thinR, dz);
    const far = new THREE.Vector3(0.503 * Math.cos(spread), H + 0.009 + thickR, 0.503 * Math.sin(spread) + dz * 0.6);
    const dir = far.clone().sub(rest).normalize();
    const tip = rest.clone().addScaledVector(dir, -0.07);  // thin tip pokes just past the fold
    const end = tip.clone().addScaledVector(dir, L);        // thick end out beyond the far rim
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(thinR, thickR, L, 16), wood);
    stick.position.copy(tip).add(end).multiplyScalar(0.5);
    stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(end).normalize()); // cylinder top (thin) towards the tip
    g.add(stick);
  }
  g.add(out, ins, rim);
  return g;
}

/* ---------------- 4. fern dish: low drip-glazed dish with two curled fern handles ---------------- */


const canvas = document.getElementById('bowl');
if (canvas) init(canvas);

function init(canvas) {
  const forced = new URLSearchParams(location.search).has('q');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const key = new THREE.DirectionalLight('#fff4e6', 2.2);
  key.position.set(-4, 5, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight('#dce8ff', 0.8);
  fill.position.set(5, 1, 4);
  scene.add(fill);
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9b2a6', 0.5));

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 11);

  // the bowl, scaled to a set size and centred on its own middle
  const model = noodleBowl();
  const sphere = new THREE.Box3().setFromObject(model, true).getBoundingSphere(new THREE.Sphere());
  model.position.sub(sphere.center);
  const spin = new THREE.Group();   // slow turn + entrance swing
  spin.add(model);
  spin.scale.setScalar(3.1 / sphere.radius); // radius includes the chopsticks, so the bowl itself sits a bit smaller
  const lift = new THREE.Group();   // entrance rise + tilt
  lift.add(spin);
  scene.add(lift);

  // soft shadow it settles onto
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(18,22,40,.32)'); g.addColorStop(0.6, 'rgba(18,22,40,.1)'); g.addColorStop(1, 'rgba(18,22,40,0)');
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(cv);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.position.set(0, -1.55, -0.6);
  scene.add(shadow);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = 11 * Math.max(1, 0.9 / camera.aspect);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // entrance progress from scroll: 0 while the canvas is below the fold, 1 once it's well up
  function target() {
    if (forced || still) return 1;
    const r = canvas.getBoundingClientRect(), vh = innerHeight;
    return clamp((vh - r.top) / (vh * 0.5)); // fully in place once its top is halfway up the screen
  }
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  let p = target(), angle = 0, last = performance.now(), visible = false, raf = 0;
  const pointer = { x: 0, sx: 0 };
  addEventListener('pointermove', (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; });

  function frame(now) {
    raf = visible ? requestAnimationFrame(frame) : 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // follow the scroll with a little lag so the motion feels smooth, not scrubbed
    p += (target() - p) * (1 - Math.exp(-dt * 6));
    const e = easeOut(p);
    if (!still) angle += dt * 0.35 * smooth(0.6, 1, p);
    pointer.sx += (pointer.x - pointer.sx) * 0.05;

    lift.position.y = lerp(-3.4, 0, e);           // rises up into frame
    lift.rotation.x = lerp(-0.15, 0.5, e);        // tips towards you to show the inside
    lift.rotation.z = lerp(0.35, 0, e);           // comes in on a slight lean
    lift.scale.setScalar(lerp(0.7, 1, e));
    spin.rotation.y = lerp(-2.2, 0, e) + angle + pointer.sx * 0.25; // swings round as it arrives
    shadow.material.opacity = smooth(0.4, 1, p);
    shadow.scale.setScalar(lerp(0.6, 1, e));
    canvas.style.opacity = String(smooth(0, 0.35, p));
    renderer.render(scene, camera);
  }

  // keep a reference: an observer nothing points to can be garbage-collected and go quiet
  canvas.bowlObserver = new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  canvas.bowlObserver.observe(canvas);
}
