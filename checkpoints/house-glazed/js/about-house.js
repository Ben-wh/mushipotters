import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createHouse } from './house.js';

/*
 * The Crooked House as a glazed ceramic piece, on the left of the About section.
 * Staged exactly like the vase: same lights and environment, the same soft blue glow behind it
 * and a contact shadow. Scroll-driven entrance: as the section slides up over the vase,
 * the house rises and swings round from side-on to face the viewer, then idles gently.
 * ?q=0..1 forces the entrance progress (for screenshots).
 */
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// radial gradient on a canvas, for the glow and the contact shadow
function radial(stops) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, col] of stops) gr.addColorStop(at, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function initAboutHouse(section, canvas) {
  const params = new URLSearchParams(location.search);
  const forcedQ = params.has('q') ? parseFloat(params.get('q')) : null;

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

  // the vase's lighting: warm window key from the top-left, cool rim from behind, soft hemisphere
  const key = new THREE.DirectionalLight('#fff0db', 2.6);
  key.position.set(-6, 11, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 8, bottom: -7, near: 1, far: 40 });
  key.shadow.radius = 5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.target.position.set(0, 4, 0);
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#bfe0ff', 1.6);
  rim.position.set(6, 8, -9);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight('#c7dbe6', '#6b4a2a', 0.45));

  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 120);
  const lookY = 4.7;

  // rig = position/scale (rises in), turn = rotation (swings round)
  const rig = new THREE.Group();
  const turn = new THREE.Group();
  rig.add(turn);
  scene.add(rig);
  turn.add(createHouse());

  // (the soft blue glow behind it is a CSS gradient on .about-stage, so it never clips at the canvas edge)

  // soft contact shadow under the plinth
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: radial([[0, 'rgba(18,22,40,0.5)'], [0.35, 'rgba(18,22,40,0.25)'], [1, 'rgba(18,22,40,0)']]),
      transparent: true, depthWrite: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.003;
  contact.scale.set(7.5, 6, 1);
  contact.renderOrder = -1;
  rig.add(contact);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit ~14 units tall and ~10 wide, whichever needs the camera further back
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(7 / tanH, 5 / (tanH * camera.aspect));
    camera.position.set(0, lookY + dist * 0.1, dist); // a little above, like looking at a piece on a plinth
    camera.lookAt(0, lookY, 0);
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  });

  const t0 = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const r = section.getBoundingClientRect();
    const vh = window.innerHeight;
    if (forcedQ === null && (r.top >= vh || r.bottom <= 0)) return; // off screen: don't draw

    // 0 when the section's top edge enters at the bottom, 1 when it reaches the top
    const q = forcedQ ?? clamp(1 - r.top / vh, 0, 1);
    const k = clamp((q - 0.3) / 0.7, 0, 1);
    const rise = easeOutCubic(k);
    const swing = easeInOut(k);
    const t = (now - t0) / 1000;

    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;

    // floats a touch, like the vase in the glaze section
    const float = Math.sin(t * 1.4) * 0.05 * rise;
    rig.position.y = lerp(-4.5, 0, rise) + float;
    rig.scale.setScalar(lerp(0.85, 1, rise));
    turn.rotation.set(
      pointer.sy * 0.03 * rise,
      lerp(-1.7, 0, swing) + (Math.sin(t * 0.35) * 0.04 + pointer.sx * 0.12) * rise,
      0,
    );
    contact.material.opacity = rise;
    canvas.parentElement.style.setProperty('--glow', rise.toFixed(3));

    renderer.render(scene, camera);
  }

  // compile before the first visible frame so the entrance doesn't hitch
  (renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera)))
    .catch(() => {})
    .finally(() => requestAnimationFrame(frame));
}
