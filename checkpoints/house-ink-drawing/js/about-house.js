import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createHouse } from './house.js';

/*
 * The Crooked House, drawn in ink, on the left of the About section.
 * Scroll-driven entrance: as the section slides up over the vase, the house rises onto its
 * ground line and swings round from side-on to face the viewer, then idles very gently.
 * ?q=0..1 forces the entrance progress (for screenshots).
 */
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function initAboutHouse(section, canvas) {
  const params = new URLSearchParams(location.search);
  const forcedQ = params.has('q') ? parseFloat(params.get('q')) : null;

  // flat colours, no tone mapping: paper stays white, ink stays ink; one light only for the shadow wash
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 120);
  const lookY = 4.9;

  // the only light: it exists just to cast the blue shadow wash (fills are flat white)
  const sun = new THREE.DirectionalLight('#ffffff', 1);
  sun.position.set(-9, 11, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 8, bottom: -7, near: 1, far: 40 });
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.target.position.set(0, 4, 0);
  scene.add(sun, sun.target);

  // rig = position/scale (rises in), turn = rotation (swings round)
  const rig = new THREE.Group();
  const turn = new THREE.Group();
  rig.add(turn);
  scene.add(rig);
  const house = createHouse();
  turn.add(house);

  // a drawn ground line, like the base of a pen elevation; stays level while the house turns
  const groundMat = new LineMaterial({ color: '#1b2530', linewidth: 1, transparent: true, opacity: 0.5 });
  const ground = new LineSegments2(new LineSegmentsGeometry().setPositions([-4.2, 0, 3.2, 4.2, 0, 3.2]), groundMat);
  rig.add(ground);
  const lineMats = [...house.userData.lineMaterials, groundMat];

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // fit ~14 units tall and ~10 wide, whichever needs the camera further back
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const dist = Math.max(7 / tanH, 5 / (tanH * camera.aspect));
    camera.position.set(0, lookY + dist * 0.05, dist); // nearly level: reads as an elevation
    camera.lookAt(0, lookY, 0);
    camera.updateProjectionMatrix();
    const pr = renderer.getPixelRatio();
    for (const m of lineMats) m.resolution.set(w * pr, h * pr);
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
    groundMat.opacity = 0.5 * rise;

    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);
}
