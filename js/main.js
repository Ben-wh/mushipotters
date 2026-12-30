import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPot } from './pot.js';

// ?t=2.5 freezes the intro animation at that time (handy for screenshots).
const params = new URLSearchParams(location.search);
const frozenT = params.has('t') ? parseFloat(params.get('t')) : null;
// ?p=1 forces the scroll progress (0 = hero, 1 = glaze section) for previewing placement.
const forcedP = params.has('p') ? parseFloat(params.get('p')) : null;

/* ---------- renderer / scene ---------- */
const canvas = document.getElementById('stage');
const glazeCopy = document.querySelector('.glaze-copy');
const aboutEl = document.getElementById('about');
const glazeEl = document.getElementById('glaze');
const heroEl = document.querySelector('.hero');
const heroLine2 = document.querySelector('.hero-title .line:nth-child(2)');
const heroFoot = document.querySelector('.hero-foot');
const navEl = document.querySelector('.nav');
const heroPiece = document.querySelector('.hero-foot .piece');
// phones: the pot gets its own space between the text instead of overlapping it
const phone = window.matchMedia('(max-width: 820px)');
// a phone on its side: copy on the left, pot on the right (same query as in style.css)
const sideways = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;

const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
const camBase = new THREE.Vector3(0, 3.0, 11);
const lookAt = new THREE.Vector3(0, 1.5, 0);

// Window light from top-left (like the photo), cool bounce from behind, warm from the wood.
const key = new THREE.DirectionalLight('#fff0db', 2.6);
key.position.set(-4, 7, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -4; key.shadow.camera.right = 4;
key.shadow.camera.top = 4; key.shadow.camera.bottom = -4;
key.shadow.radius = 6;
key.shadow.bias = -0.0004;
scene.add(key);
const rim = new THREE.DirectionalLight('#bfe0ff', 1.6);
rim.position.set(4, 5, -6);
scene.add(rim);
scene.add(new THREE.HemisphereLight('#c7dbe6', '#6b4a2a', 0.45));

// Soft contact shadow: a blurred ellipse under the foot (the pot still self-shadows).
const ground = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(18,22,40,0.55)');
  g.addColorStop(0.35, 'rgba(18,22,40,0.28)');
  g.addColorStop(1, 'rgba(18,22,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 1 }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.002;
  m.renderOrder = -1;
  scene.add(m);
  return m;
})();

// Super-subtle blue radial glow behind the pot; follows it around.
const glow = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(70,110,215,0.13)');
  g.addColorStop(0.45, 'rgba(70,110,215,0.06)');
  g.addColorStop(1, 'rgba(70,110,215,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  s.scale.set(9, 9, 1);
  s.renderOrder = -2;
  scene.add(s);
  return s;
})();

/* ---------- the pot ---------- */
const SCALE = 1.2;
const GLAZE_SCALE = 1.25; // pot size in the glaze section, relative to the hero
const rig = new THREE.Group();     // position (drop, scroll)
const spinner = new THREE.Group(); // rotation
rig.add(spinner);
scene.add(rig);

// built in boot(), after the loading title has painted (generating the glaze takes a moment)
let pot = null;
let restY = 0;
async function buildPot() {
  pot = await createPot(renderer);
  pot.scale.setScalar(SCALE);
  spinner.add(pot);
  restY = pot.userData.halfHeight * SCALE;
}

/* ---------- layout ---------- */
// Sized from the canvas's own CSS box, never window.innerHeight: on phones that changes as the
// address bar slides away while the box doesn't, and the mismatch stretches the pot.
let stageW = 0, stageH = 0;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || (w === stageW && h === stageH)) return false; // setSize clears the canvas, so skip no-ops
  stageW = w; stageH = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // pull back on narrow screens so the pot always fits
  const fit = Math.max(1, 1.25 / camera.aspect);
  camera.position.copy(camBase).multiplyScalar(fit);
  camera.updateProjectionMatrix();
  // a steady copy of the camera (no impact shake) for mapping screen pixels to the world
  refCam.copy(camera);
  refCam.lookAt(lookAt);
  refCam.updateMatrixWorld();
  return true;
}
const refCam = new THREE.PerspectiveCamera();
const _v = new THREE.Vector3();
// world y where a screen row (px) meets the plane the pot stands in (z = 0)
function screenToWorldY(py) {
  _v.set(0, 1 - (2 * py) / stageH, 0.5).unproject(refCam).sub(refCam.position);
  return refCam.position.y + _v.y * (-refCam.position.z / _v.z);
}
// Phone layout, in screen px for the current scroll position:
//  hero  - the gap between the "potters" line and the Bud Vase label
//  glaze - the space the section leaves above its copy
function phoneSlots() {
  const W = stageW;
  if (sideways.matches) { // stays put beside the copy while the text scrolls
    const top = navEl.offsetHeight, room = heroEl.offsetHeight - top;
    const y = top + room * 0.5, h = room * 0.8;
    return { x: W * 0.75, heroY: y, heroH: h, glazeY: y, glazeH: h };
  }
  const heroTop = heroEl.getBoundingClientRect().top;
  const titleBottom = heroLine2.getBoundingClientRect().bottom;
  const footTop = heroTop + heroFoot.offsetTop; // offsetTop ignores the foot's fade-in nudge
  const heroGap = footTop - titleBottom;
  const zoneTop = glazeEl.getBoundingClientRect().top + navEl.offsetHeight;
  const zoneBottom = glazeCopy.getBoundingClientRect().top;
  const glazeGap = zoneBottom - zoneTop;
  return {
    x: W * 0.5,
    heroY: titleBottom + heroGap * 0.54, // a touch low, clear of the tail of the "p"
    heroH: Math.min(heroGap * 0.76, W * 0.8),
    glazeY: zoneTop + glazeGap * 0.5,
    glazeH: Math.min(glazeGap * 0.72, W * 0.68),
  };
}
resize();
// watches the canvas box itself; redraw at once because resizing blanks it
new ResizeObserver(() => { if (resize()) renderer.render(scene, camera); }).observe(canvas);

/* ---------- motion helpers ---------- */
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const FALL = 1.05;           // seconds to hit the ground
const DROP_FROM = 10;        // world units above rest
const bounces = [            // [start, duration, height]
  [FALL, 0.42, 0.38],
  [FALL + 0.42, 0.24, 0.1],
  [FALL + 0.66, 0.14, 0.025],
];

const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
});

let landed = false;
let idleSpin = 0;
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = frozenT ?? (now - start) / 1000;
  rig.visible = t >= 0; // waits off-stage until the intro hands over

  // ---- drop ----
  let y = restY;
  if (t < FALL) {
    const k = t / FALL;
    y = restY + DROP_FROM * (1 - k * k); // gravity
  } else {
    for (const [s, d, hgt] of bounces) {
      if (t >= s && t < s + d) y = restY + hgt * Math.sin((Math.PI * (t - s)) / d);
    }
  }
  if (t >= FALL && !landed) {
    landed = true;
    document.body.classList.add('landed');
  }
  // let the page scroll once the pot has bounced and settled
  if (t >= FALL + 0.8) document.documentElement.classList.remove('locked');

  // ---- tumble settling into its pose ----
  const settle = easeOutCubic(clamp(t / (FALL + 0.5), 0, 1));
  idleSpin += frozenT === null ? dt * 0.28 : 0;
  const spinY = lerp(-Math.PI * 5, 0.3, settle) + (frozenT === null ? idleSpin : (t - FALL) * 0.28 * (t > FALL ? 1 : 0));
  const tumbleX = lerp(2.2, 0, settle);
  const tumbleZ = lerp(-1.4, 0, settle);

  // ---- scroll choreography ----
  const p = forcedP ?? window.scrollY / heroEl.offsetHeight;    // 0 at top, 1 = past the hero
  const a = easeInOut(clamp(p, 0, 1));
  const wide = camera.aspect > 1;
  const float = t > 2 ? Math.sin((t - 2) * 1.4) * 0.06 * a : 0;
  // in the glaze section: centred vertically, in the middle of the right half of the screen
  const halfH = camera.position.distanceTo(lookAt) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfW = halfH * camera.aspect;
  // keep the pot clear of the glaze copy: its left edge sits right of the text column
  const W = window.innerWidth;
  const potHalfPx = ((SCALE * GLAZE_SCALE * 1.05 * 1.06) / halfW) * (W / 2); // body radius incl. margin
  const textRight = glazeCopy.getBoundingClientRect().right;
  const targetPx = Math.min(Math.max(W * 0.68, textRight + potHalfPx + 48), W - potHalfPx - 24);
  const targetX = (targetPx / W * 2 - 1) * halfW;
  let pScale, baseY;
  const slotted = phone.matches || sideways.matches;
  if (slotted) {
    // centre and height in px, eased from the hero slot to the glaze slot; both slots move with
    // the page, so the pot scrolls along with its section rather than sliding over the copy
    const sl = phoneSlots();
    const cy = lerp(sl.heroY, sl.glazeY, a);
    const hp = lerp(sl.heroH, sl.glazeH, a);
    const cw = screenToWorldY(cy);
    pScale = (screenToWorldY(cy - hp / 2) - screenToWorldY(cy + hp / 2)) / (2 * restY);
    baseY = cw - restY * pScale;
    rig.position.set((sl.x / stageW * 2 - 1) * halfW, cw + (y - restY) * pScale + float, 0);
    // the Bud Vase label fades as you start scrolling, so the pot never passes over it
    heroPiece.style.opacity = 1 - clamp(p * 3, 0, 1);
  } else {
    pScale = lerp(1, GLAZE_SCALE, a);
    baseY = 0;
    heroPiece.style.opacity = '';
    rig.position.set(
      wide ? a * targetX : 0,
      y - a * 0.2 + float, // sits lower so the bouquet fits above it
      wide ? 0 : -a * 1.5,
    );
  }
  rig.scale.setScalar(pScale);

  // pointer tilt (smoothed)
  pointer.sx += (pointer.x - pointer.sx) * 0.06;
  pointer.sy += (pointer.y - pointer.sy) * 0.06;

  spinner.rotation.set(
    tumbleX + a * 0.3 + pointer.sy * 0.12,
    spinY + p * Math.PI * 1.2 + pointer.sx * 0.35,
    tumbleZ - a * 0.25,
  );

  // glow sits behind the pot's resting spot and fades in as it lands
  glow.position.set(rig.position.x, slotted ? baseY + restY * pScale : restY - a * 0.2, -2.5);
  glow.scale.setScalar(slotted ? 6 * pScale : 9);
  glow.material.opacity = clamp((t - 0.4) / 0.8, 0, 1);

  // contact shadow follows the pot; spreads and fades as it lifts
  const lift = clamp((y - restY) / 2.5, 0, 1);
  const gs = slotted ? pScale : 1;
  ground.position.set(rig.position.x + 0.12 * gs, baseY + 0.002, 0);
  ground.scale.set((2.3 + lift * 1.5) * gs, (1.3 + lift * 0.8) * gs, 1);
  ground.material.opacity = (1 - a) * (1 - lift);

  // ---- camera shake on impact ----
  const since = t - FALL;
  const shake = since > 0 && since < 0.5 ? Math.exp(-since * 9) * 0.09 : 0;
  camera.position.x = camBase.x * 1 + Math.sin(since * 70) * shake;
  camera.lookAt(lookAt.x, lookAt.y + Math.sin(since * 55) * shake * 0.6, lookAt.z);


  // skip drawing once the About section fully covers the stage
  if (aboutEl.getBoundingClientRect().top > 0) renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ---------- scroll lock while the intro plays (html.locked, released when the pot settles) ---------- */
const SCROLL_KEYS = new Set([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End']);
const blockWhileLocked = (e) => {
  if (!document.documentElement.classList.contains('locked')) return;
  if (e.type === 'keydown' && !SCROLL_KEYS.has(e.key)) return;
  e.preventDefault();
};
window.addEventListener('wheel', blockWhileLocked, { passive: false });
window.addEventListener('touchmove', blockWhileLocked, { passive: false });
window.addEventListener('keydown', blockWhileLocked);

/* ---------- intro: "mushi potters" while the model builds, then out into the hero ---------- */
const root = document.documentElement;
const words = [...document.querySelectorAll('.hero-title .line > span')];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// FLIP: measure each word where it ends up, then transform it into one small centred line.
function gatherWords() {
  words.forEach((w) => { w.style.transition = 'none'; w.style.transform = 'none'; });
  const rects = words.map((w) => w.getBoundingClientRect());
  const vw = window.innerWidth, vh = window.innerHeight;
  const gap = 0.3 * (rects[0].height / 0.82); // ~a word space at the big size
  const full = rects[0].width + rects[1].width + gap;
  const s = Math.min(0.5, (vw * 0.42) / full);
  let x = (vw - full * s) / 2;
  rects.forEach((r, i) => {
    const top = vh / 2 - (r.height * s) / 2;
    words[i].style.transform = `translate(${x - r.left}px, ${top - r.top}px) scale(${s})`;
    x += (r.width + gap) * s;
  });
  void words[0].offsetWidth; // commit before any transition is added
}

function spreadWords() {
  words.forEach((w, i) => {
    w.style.transition = `transform .95s cubic-bezier(.7, 0, .2, 1) ${i * 0.05}s`;
    w.style.transform = 'none';
  });
}

let start = 0;
function startLoop(delayMs) {
  start = performance.now() + delayMs;
  last = performance.now();
  requestAnimationFrame(frame);
}

async function warmUp() {
  // compile shaders without stalling the page where the browser allows it
  try { await renderer.compileAsync(scene, camera); } catch { renderer.compile(scene, camera); }
}

async function boot() {
  const potReady = buildPot().then(warmUp); // starts straight away, glaze paints in a worker
  if (frozenT !== null || forcedP !== null) { // previews skip the intro
    await potReady;
    root.classList.remove('intro');
    startLoop(0);
    return;
  }
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  await Promise.race([document.fonts.ready, wait(700)]);
  gatherWords();
  root.classList.replace('intro', 'loading'); // small centred title fades in
  await Promise.all([potReady, wait(550)]);    // hold it just long enough to read
  root.classList.remove('loading');
  spreadWords();
  startLoop(300); // the pot drops while the words are still travelling out
}

// The About section's Crooked House loads after the intro so it never slows the first paint.
function loadHouse() {
  import('./about-house.js').then((m) => m.initAboutHouse(aboutEl, document.getElementById('house')));
}

boot().then(() => setTimeout(loadHouse, new URLSearchParams(location.search).has('q') ? 0 : 1500));
