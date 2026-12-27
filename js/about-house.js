import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createHouse, drawable, strokes } from './house.js';

/*
 * The Crooked House, drawn in ink, on the left of the About section.
 * Entrance: once the section is most of the way up, graph paper fades in and the house is
 * sketched stroke by stroke over it; then the tints and blue shadows wash in and the graph fades
 * away. It plays once per page load; after that the house simply stays drawn.
 * ?q=0..1 freezes the entrance at that point of its timeline (for screenshots).
 */
const clamp = THREE.MathUtils.clamp;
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

  // a drawn ground line, like the base of a pen elevation: the first stroke of the drawing
  const groundMat = drawable(new LineMaterial({ color: '#1b2530', linewidth: 1, transparent: true, opacity: 0.5 }));
  const ground = strokes(new Float32Array([-4.2, 0, 3.2, 4.2, 0, 3.2]), groundMat, [0, 0.6]);
  ground.geometry.attributes.instanceDraw.setXY(0, 0, 0.12); // one quick sweep, left to right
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
    // put the caption just under the drawn ground line
    const g = new THREE.Vector3(0, 0, 3.2).project(camera);
    canvas.parentElement.style.setProperty('--caption-y', `${((1 - g.y) / 2) * h + 18}px`);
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

  // timeline (seconds from the trigger)
  const GRID_IN = [0, 0.5];     // graph paper fades in
  const DRAW = [0.25, 3.0];     // the sketch
  const GRID_OUT = [2.4, 3.0];  // graph paper fades away
  const FILL = [2.3, 3.1];      // tints, textures and blue shadows wash in, as the last strokes land
  const END = 3.1;
  const ramp = (t, [a, b]) => clamp((t - a) / (b - a), 0, 1);
  const stage = canvas.parentElement;

  let started = null; // time the drawing was triggered (once per page load), or null
  let t0 = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const r = section.getBoundingClientRect();
    const vh = window.innerHeight;
    if (forcedQ === null && (r.top >= vh || r.bottom <= 0)) return; // off screen: don't draw

    // start once the section's top edge is a third of the way down the screen
    if (started === null && (forcedQ !== null || r.top < vh * 0.35)) started = now;
    const s = forcedQ !== null ? forcedQ * END : started === null ? -1 : (now - started) / 1000;

    const draw = s < 0 ? 0 : easeInOut(ramp(s, DRAW));
    const fill = s < 0 ? 0 : easeOutCubic(ramp(s, FILL));
    const grid = s < 0 ? 0 : ramp(s, GRID_IN) * (1 - ramp(s, GRID_OUT));
    house.userData.setDrawing(draw, fill);
    stage.style.setProperty('--grid', grid.toFixed(3));
    stage.style.setProperty('--warm', fill.toFixed(3));
    stage.classList.toggle('drawn', fill >= 0.98); // caption fades in once it's finished

    // front-on while it's drawn; once finished it starts to sway and follow the pointer
    const t = (now - t0) / 1000;
    const alive = fill;
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    turn.rotation.set(
      pointer.sy * 0.03 * alive,
      (Math.sin(t * 0.35) * 0.03 + pointer.sx * 0.1) * alive,
      0,
    );

    renderer.render(scene, camera);
  }

  requestAnimationFrame(frame);
}
