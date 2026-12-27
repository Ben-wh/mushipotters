import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createHouse } from './house.js';

/*
 * The Crooked House, as an unglazed stoneware model, on the left of the About section.
 * Scroll-driven entrance: as the section slides up over the vase, the house rises onto its
 * plinth and swings round from side-on to face the viewer, then idles very gently.
 * ?q=0..1 forces the entrance progress (for screenshots).
 */
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function initAboutHouse(section, canvas) {
  const params = new URLSearchParams(location.search);
  const forcedQ = params.has('q') ? parseFloat(params.get('q')) : null;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 120);
  const lookY = 4.9;

  // soft gallery light: warm key from the upper left (rakes across the relief), cool fill
  const sun = new THREE.DirectionalLight('#fff1e0', 2.4);
  sun.position.set(-7, 12, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 8, bottom: -7, near: 1, far: 40 });
  sun.shadow.radius = 6;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 4, 0);
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight('#e4ecfa', '#b8a68e', 0.7));
  const fillLight = new THREE.DirectionalLight('#dfe8f5', 0.5);
  fillLight.position.set(8, 4, 6);
  scene.add(fillLight);

  // rig = position/scale (rises in), turn = rotation (swings round)
  const rig = new THREE.Group();
  const turn = new THREE.Group();
  rig.add(turn);
  scene.add(rig);
  const house = createHouse();
  turn.add(house);

  // a soft contact shadow under the plinth (no cast floor shadow: it would run off the canvas)
  const contact = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(40,30,20,0.42)');
    gr.addColorStop(0.5, 'rgba(40,30,20,0.12)');
    gr.addColorStop(1, 'rgba(40,30,20,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.003;
    m.scale.set(7.5, 6.5, 1);
    m.renderOrder = -1;
    rig.add(m);
    return m;
  })();

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit ~14 units tall and ~10 wide, whichever needs the camera further back
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(7 / tanH, 5 / (tanH * camera.aspect));
    camera.position.set(0, lookY + dist * 0.07, dist); // nearly level, just enough to see the plinth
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

    rig.position.y = lerp(-4.5, 0, rise);
    rig.scale.setScalar(lerp(0.85, 1, rise));
    turn.rotation.set(
      pointer.sy * 0.03 * rise,
      lerp(-1.7, 0, swing) + (Math.sin(t * 0.35) * 0.03 + pointer.sx * 0.1) * rise,
      0,
    );
    contact.material.opacity = rise;

    renderer.render(scene, camera);
  }

  (renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera)))
    .catch(() => {})
    .finally(() => requestAnimationFrame(frame));
}
