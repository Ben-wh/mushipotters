// Paints the sunburst glaze texture off the main thread so the page stays smooth
// while it builds. Celadon cream with ochre rings, cobalt rays brushed down from
// the neck (feathered edges, teal bleed), solid cobalt neck, speckled blue lip.
// Output: RGBA rows bottom-to-top (DataTexture layout), v = distance along the profile.

const TAU = Math.PI * 2;

function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 2D value noise, seamless around u (0..1); t is 0..1.
function noise2(rand, cu, ct) {
  const g = new Float32Array(cu * (ct + 1));
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return (u, t) => {
    const x = (u - Math.floor(u)) * cu;
    const y = (t < 0 ? 0 : t > 0.9999 ? 0.9999 : t) * ct;
    const x0 = x | 0, y0 = y | 0;
    const x1 = (x0 + 1) % cu;
    let sx = x - x0, sy = y - y0;
    sx = sx * sx * (3 - 2 * sx);
    sy = sy * sy * (3 - 2 * sy);
    const r0 = y0 * cu, r1 = r0 + cu;
    const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * sx;
    const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * sx;
    return a + (b - a) * sy;
  };
}

const smooth = (e0, e1, x) => {
  let t = (x - e0) / (e1 - e0);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const C = {
  clay: hex('#e2d6bf'),
  cream: hex('#efece0'),
  celadon: hex('#cfe0cf'),
  ochre: hex('#d8b98b'),
  teal: hex('#5fa6b3'),
  cobLight: hex('#1f48c8'),
  cobalt: hex('#1838b8'),
  cobDeep: hex('#0f2484'),
  lipInside: hex('#3159c2'),
  rimEdge: hex('#a7bbdc'),
  hole: hex('#0a1238'),
};

self.onmessage = (e) => {
  const { size, xs, ys, fr, shoulderY, rimY, ring } = e.data;
  const W = size, H = size, M = xs.length;
  const rand = mulberry(21);
  const wash = noise2(rand, 7, 5);
  const wash2 = noise2(rand, 19, 11);
  const band = noise2(rand, 5, 3);
  const fuzz = noise2(rand, 220, 140);

  const NS = 14;
  const rays = [];
  for (let k = 0; k < NS; k++) {
    rays.push({
      u: (k + 0.5 + (rand() - 0.5) * 0.35) / NS,
      len: 0.9 + rand() * 0.7,
      w: 0.1 + rand() * 0.07,
      ph: rand() * TAU,
    });
  }
  // per-row ray values (filled for each row)
  const rU = new Float32Array(NS), rHW = new Float32Array(NS), rCovK = new Float32Array(NS), rHalo = new Float32Array(NS);

  const out = new Uint8ClampedArray(W * H * 4);
  let R, G, B; // current colour
  const mixC = (c, t) => { R += (c[0] - R) * t; G += (c[1] - G) * t; B += (c[2] - B) * t; };

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const idx = Math.round(v * (M - 1));
    const py = ys[idx];
    const pr = Math.max(xs[idx], 0.02);
    const circ = TAU * pr;
    const ringS = Math.sin((TAU * py) / ring);
    const tNorm = py / rimY;
    const d = shoulderY - py;
    const collar = 0.3 * Math.exp(-d / 0.2);
    const bleed = Math.exp(-d / 0.22) * 0.6;
    const ochreFade = 1 - smooth(0.9, 1.5, py);
    const ochreWave = (TAU * py) / (ring * 2.2);
    const shade = 1 - 0.045 * Math.max(0, ringS);
    const isFoot = v <= fr.foot;
    const isBody = !isFoot && v <= fr.shoulder;
    const isNeck = !isFoot && !isBody && v <= fr.rimStart;
    const isRim = !isFoot && !isBody && !isNeck && v <= fr.inner;

    if (isBody) {
      for (let k = 0; k < NS; k++) {
        const ray = rays[k];
        const along = Math.max(0, 1 - d / ray.len);
        rU[k] = ray.u + 0.006 * Math.sin(py * 6 + ray.ph);
        rHW[k] = ray.w * Math.pow(along, 0.55) * (1 + 0.1 * ringS) + collar;
        rCovK[k] = smooth(0, 0.06, along + Math.exp(-d / 0.2));
        rHalo[k] = Math.min(1, along * 3 + Math.exp(-d / 0.2));
      }
    }
    const neckMix = smooth(2.15, 2.4, py) * 0.6;
    const lipMix = smooth(1.98, 2.25, py);

    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const o = (y * W + x) * 4;
      if (isFoot) {
        const g = (rand() - 0.5) * 14;
        R = C.clay[0] + g; G = C.clay[1] + g; B = C.clay[2] + g;
      } else if (isBody) {
        // base glaze: cream with celadon washes, ochre rings lower down
        R = C.cream[0]; G = C.cream[1]; B = C.cream[2];
        mixC(C.celadon, smooth(0.3, 0.7, wash(u, tNorm) * 0.7 + wash2(u, tNorm) * 0.3) * 0.9);
        const b = band(u, tNorm);
        const s = Math.max(0, Math.sin(ochreWave + b * 6));
        mixC(C.ochre, s * s * smooth(0.35, 0.7, b) * ochreFade * 0.95);
        R *= shade; G *= shade; B *= shade;

        // cobalt rays
        const fz = (fuzz(u, v) - 0.5) * 0.03;
        let cov = 0, halo = 0, core = 0;
        const ki = (u * NS) | 0;
        for (let dk = -1; dk <= 1; dk++) {
          const k = (ki + dk + NS) % NS;
          let du = Math.abs(u - rU[k]);
          if (du > 0.5) du = 1 - du;
          const dist = du * circ + fz;
          const hw = rHW[k];
          const cv = (1 - smooth(hw - 0.012, hw + 0.008, dist)) * rCovK[k];
          const hv = (1 - smooth(hw, hw + 0.11, dist)) * rHalo[k];
          if (cv > cov) { cov = cv; core = 1 - Math.min(1, dist / Math.max(hw, 1e-3)); }
          if (hv > halo) halo = hv;
        }
        mixC(C.teal, Math.min(1, halo * 0.5 + bleed * 0.6));
        const cc = smooth(0.2, 0.95, core);
        const cr = C.cobLight[0] + (C.cobDeep[0] - C.cobLight[0]) * cc;
        const cg = C.cobLight[1] + (C.cobDeep[1] - C.cobLight[1]) * cc;
        const cb = C.cobLight[2] + (C.cobDeep[2] - C.cobLight[2]) * cc;
        const k2 = Math.max(cov, bleed * 0.8);
        R += (cr - R) * k2; G += (cg - G) * k2; B += (cb - B) * k2;
      } else if (isNeck) {
        R = C.cobalt[0]; G = C.cobalt[1]; B = C.cobalt[2];
        mixC(C.cobLight, neckMix);
      } else if (isRim) {
        R = C.rimEdge[0]; G = C.rimEdge[1]; B = C.rimEdge[2];
      } else {
        // inside the lip: lighter blue with white flecks, dark down the hole
        R = C.hole[0]; G = C.hole[1]; B = C.hole[2];
        mixC(C.lipInside, lipMix);
        if (py > 2.1 && rand() < 0.03) {
          const a = 0.35 + rand() * 0.4;
          R += (236 - R) * a; G += (240 - G) * a; B += (250 - B) * a;
        }
      }
      out[o] = R; out[o + 1] = G; out[o + 2] = B; out[o + 3] = 255;
    }
  }
  self.postMessage({ data: out }, [out.buffer]);
};
