// ============================================================
// Dead Tracks — procedural low-poly models (no external assets)
// ============================================================
import * as THREE from 'three';

const mats = new Map();
export function mat(color, opts) {
  const key = opts ? color + '|' + JSON.stringify(opts) : String(color);
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial(Object.assign({ color }, opts || {}));
    mats.set(key, m);
  }
  return m;
}
export function glow(color, intensity = 1) {
  return mat(color, { emissive: color, emissiveIntensity: intensity });
}

const geos = new Map();
export function cached(key, make) {
  let g = geos.get(key);
  if (!g) { g = make(); geos.set(key, g); }
  return g;
}
export const box = (w, h, d) => cached(`box${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d));
export const cyl = (rt, rb, h, s = 12) => cached(`cyl${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
export const sph = (r, s = 10) => cached(`sph${r}|${s}`, () => new THREE.SphereGeometry(r, s, Math.max(6, (s * 0.7) | 0)));
// cylinder lying along the X axis (wheels)
export const wheelGeo = (r, w) => cached(`wheel${r}|${w}`, () => new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2));
// cylinder lying along the Z axis (boilers, logs)
export const zcyl = (r, len, s = 16) => cached(`zcyl${r}|${len}|${s}`, () => new THREE.CylinderGeometry(r, r, len, s).rotateX(Math.PI / 2));

export function mesh(geo, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  return m;
}

// ---------- Textures ----------
function noiseCanvas(base, tones, dots, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, size, size);
  for (let i = 0; i < dots; i++) {
    x.fillStyle = tones[(Math.random() * tones.length) | 0];
    const s = 1 + Math.random() * 3;
    x.globalAlpha = 0.25 + Math.random() * 0.5;
    x.fillRect(Math.random() * size, Math.random() * size, s, s);
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export const sandTexture = () => noiseCanvas('#c9a46e', ['#b8925c', '#d8b884', '#a98352', '#e0c391', '#9c7a4c'], 5000);
export const grassTexture = () => noiseCanvas('#6f9a4a', ['#5e8a3c', '#82ad58', '#4f7a32', '#93bb66'], 5000);

const signCache = new Map();
export function signMaterial(text, bg = '#3b2414', fg = '#f3d9a4') {
  const key = text + bg + fg;
  if (signCache.has(key)) return signCache.get(key);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = fg; x.lineWidth = 6; x.strokeRect(10, 10, 492, 108);
  let size = 64;
  x.font = `${size}px Rye, Georgia, serif`;
  while (x.measureText(text).width > 450 && size > 20) { size -= 4; x.font = `${size}px Rye, Georgia, serif`; }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, fog: true });
  signCache.set(key, m);
  return m;
}

// ---------- Blocky humanoid (player, zombies, NPCs) ----------
export function makeHumanoid({ skin = 0xe0b48a, shirt = 0x8b6b4a, pants = 0x3b3024, scale = 1, hat = null, hatColor = 0x5a3a1e, eyes = null, belly = false }) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const torsoW = belly ? 1.2 : 0.96;
  const legL = new THREE.Group(); legL.position.set(-0.24, 0.95, 0);
  legL.add(mesh(box(0.4, 0.95, 0.42), mat(pants), 0, -0.475, 0));
  const legR = new THREE.Group(); legR.position.set(0.24, 0.95, 0);
  legR.add(mesh(box(0.4, 0.95, 0.42), mat(pants), 0, -0.475, 0));
  const torso = mesh(box(torsoW, 0.95, belly ? 0.85 : 0.5), mat(shirt), 0, 1.425, 0);
  const ax = torsoW / 2 + 0.17;
  const armL = new THREE.Group(); armL.position.set(-ax, 1.85, 0); armL.rotation.order = 'YXZ';
  armL.add(mesh(box(0.32, 0.9, 0.34), mat(skin), 0, -0.4, 0));
  const armR = new THREE.Group(); armR.position.set(ax, 1.85, 0); armR.rotation.order = 'YXZ';
  armR.add(mesh(box(0.32, 0.9, 0.34), mat(skin), 0, -0.4, 0));
  const head = new THREE.Group(); head.position.set(0, 1.9, 0);
  head.add(mesh(box(0.62, 0.62, 0.62), mat(skin), 0, 0.32, 0));
  if (eyes) {
    const em = glow(eyes, 1.4);
    head.add(mesh(box(0.12, 0.08, 0.04), em, -0.14, 0.38, 0.32, false));
    head.add(mesh(box(0.12, 0.08, 0.04), em, 0.14, 0.38, 0.32, false));
  } else {
    const em = mat(0x1a1a1a);
    head.add(mesh(box(0.09, 0.09, 0.04), em, -0.13, 0.38, 0.32, false));
    head.add(mesh(box(0.09, 0.09, 0.04), em, 0.13, 0.38, 0.32, false));
  }
  if (hat === 'cowboy') {
    head.add(mesh(cyl(0.62, 0.62, 0.06, 18), mat(hatColor), 0, 0.66, 0));
    head.add(mesh(box(0.56, 0.32, 0.56), mat(hatColor), 0, 0.84, 0));
  }
  body.add(legL, legR, torso, armL, armR, head);
  root.scale.setScalar(scale);
  root.userData.parts = { body, legL, legR, armL, armR, head, torso };
  return root;
}

// ---------- Weapons (long axis points along -Y, out of the hand) ----------
export function makeWeaponMesh(id) {
  const g = new THREE.Group();
  const wood = mat(0x6b4226), steel = mat(0x34373c), blade = mat(0xb8bec4), brass = mat(0xb8913a);
  const add = (geo, m, x, y, z) => { const o = mesh(geo, m, x, y, z); g.add(o); return o; };
  switch (id) {
    case 'shovel':
      add(cyl(0.04, 0.04, 1.3, 8), wood, 0, -0.5, 0);
      add(box(0.32, 0.4, 0.05), steel, 0, -1.3, 0);
      break;
    case 'machete':
      add(box(0.08, 0.24, 0.09), wood, 0, -0.05, 0);
      add(box(0.1, 0.8, 0.025), blade, 0, -0.6, 0);
      break;
    case 'sledge':
      add(cyl(0.045, 0.045, 1.25, 8), wood, 0, -0.5, 0);
      add(box(0.5, 0.26, 0.26), steel, 0, -1.15, 0);
      break;
    case 'revolver':
      add(box(0.1, 0.12, 0.24), wood, 0, 0.02, -0.08);
      add(cyl(0.08, 0.08, 0.16, 8), steel, 0, -0.14, 0.02);
      add(box(0.07, 0.4, 0.08), steel, 0, -0.38, 0.04);
      break;
    case 'rifle':
      add(box(0.1, 0.45, 0.17), wood, 0, 0.18, -0.03);
      add(box(0.09, 0.55, 0.1), steel, 0, -0.3, 0.02);
      add(cyl(0.028, 0.028, 0.75, 6), steel, 0, -0.9, 0.04);
      add(box(0.1, 0.5, 0.12), wood, 0, -0.62, -0.02);
      break;
    case 'shotgun':
      add(box(0.11, 0.45, 0.18), wood, 0, 0.18, -0.03);
      add(box(0.1, 0.3, 0.12), steel, 0, -0.2, 0.02);
      add(cyl(0.035, 0.035, 0.85, 6), steel, -0.035, -0.75, 0.04);
      add(cyl(0.035, 0.035, 0.85, 6), steel, 0.035, -0.75, 0.04);
      break;
    case 'repeater':
      add(box(0.1, 0.45, 0.17), wood, 0, 0.18, -0.03);
      add(box(0.09, 0.5, 0.11), brass, 0, -0.28, 0.02);
      add(cyl(0.03, 0.03, 0.8, 6), steel, 0, -0.9, 0.05);
      add(box(0.05, 0.2, 0.05), steel, 0, -0.2, -0.09);
      break;
  }
  return g;
}

// ---------- Pickup items ----------
export function makeItemMesh(kind, color) {
  const g = new THREE.Group();
  const m = mat(color, { emissive: color, emissiveIntensity: 0.25 });
  let o;
  switch (kind) {
    case 'torus': o = mesh(cached('torus', () => new THREE.TorusGeometry(0.18, 0.06, 8, 16)), m); break;
    case 'bar': o = mesh(box(0.5, 0.14, 0.22), m); break;
    case 'disc': o = mesh(cyl(0.19, 0.19, 0.07, 16), m); o.rotation.x = Math.PI / 2; break;
    case 'gem': o = mesh(cached('oct', () => new THREE.OctahedronGeometry(0.2)), m); break;
    case 'rock': o = mesh(cached('dodec', () => new THREE.DodecahedronGeometry(0.3)), mat(color)); break;
    case 'log': o = mesh(zcyl(0.13, 0.75, 8), m); break;
    case 'can': o = mesh(cyl(0.17, 0.17, 0.44, 10), m); break;
    case 'box': o = mesh(box(0.34, 0.24, 0.3), m); break;
    case 'cash': o = mesh(box(0.4, 0.08, 0.22), mat(0x4caf50, { emissive: 0x2e7d32, emissiveIntensity: 0.5 })); break;
    case 'ammo': o = mesh(box(0.34, 0.22, 0.24), mat(color, { emissive: color, emissiveIntensity: 0.3 })); break;
    case 'corpse': {
      o = new THREE.Group();
      o.add(mesh(box(0.7, 0.4, 1.6), mat(0x4a4038)));
      o.add(mesh(box(0.5, 0.45, 0.5), mat(color), 0, 0, 1.0));
      break;
    }
    default: o = mesh(box(0.3, 0.3, 0.3), m);
  }
  g.add(o);
  return g;
}

// ---------- Train ----------
// Local coordinates: +Z is forward. Locomotive centre at z=0, cars trail behind.
export function makeTrain(def) {
  const g = new THREE.Group();
  const B = mat(def.color), T = mat(def.trim), D = mat(0x1e1e1e), W = mat(0x5a3d22), M = mat(0x55585d);
  const coal = mat(0x141414);
  const add = (geo, m, x, y, z) => { const o = mesh(geo, m, x, y, z); g.add(o); return o; };
  const wheels = [];
  const wheel = (r, x, y, z) => { const o = add(wheelGeo(r, 0.22), D, x, y, z); wheels.push({ o, r }); return o; };

  // ---- Locomotive ----
  add(box(3, 0.5, 9.6), D, 0, 0.85, -0.2);           // frame (z -5..4.6)
  add(box(3.02, 0.08, 9.6), T, 0, 1.08, -0.2);       // deck trim
  add(zcyl(1, 5, 18), B, 0, 2.05, 2.0);              // boiler
  for (const bz of [0.3, 2, 3.7]) add(zcyl(1.04, 0.14, 18), T, 0, 2.05, bz);
  add(zcyl(1.02, 0.4, 18), D, 0, 2.05, 4.4);         // smokebox
  add(cyl(0.45, 0.32, 1.3, 12), D, 0, 3.5, 3.9);     // smokestack
  add(cyl(0.58, 0.58, 0.16, 12), D, 0, 4.2, 3.9);
  add(sph(0.45, 12), T, 0, 3.0, 1.6);                // steam dome
  add(box(0.6, 0.5, 0.5), D, 0, 3.25, 4.35);         // headlight housing
  add(zcyl(0.2, 0.06, 12), glow(0xfff2b0, 1.5), 0, 3.25, 4.62);
  // cowcatcher / plow
  if (def.plow >= 2) {
    const p = add(box(3.4, 1.0, 1.1), T, 0, 0.55, 5.1); p.rotation.x = -0.35;
    for (let i = -1; i <= 1; i++) { const s = add(cached('spike', () => new THREE.ConeGeometry(0.15, 0.6, 6)), M, i * 1.1, 0.6, 5.7); s.rotation.x = Math.PI / 2; }
  } else {
    const p = add(box(2.8, 0.7, 1.0), def.plow > 1 ? T : D, 0, 0.42, 5.1); p.rotation.x = -0.45;
  }
  // cab
  for (const sx of [-1, 1]) {
    add(box(0.15, 2.7, 1.4), B, sx * 1.43, 2.45, -4.3);
    add(box(0.15, 2.7, 1.1), B, sx * 1.43, 2.45, -1.05);
    add(box(0.15, 0.45, 2.0), B, sx * 1.43, 3.575, -2.6);
    add(box(0.06, 0.5, 0.9), mat(0x9fc6e0, { emissive: 0x334455 }), sx * 1.5, 2.9, -4.3); // windows
  }
  add(box(3, 2.7, 0.15), B, 0, 2.45, -0.57);          // cab front wall
  add(box(3.3, 0.2, 4.9), T, 0, 3.9, -2.8);           // cab roof
  const furnaceMat = new THREE.MeshLambertMaterial({ color: 0x331100, emissive: 0xff5a10, emissiveIntensity: 0.4 });
  add(box(0.9, 0.75, 0.06), furnaceMat, 0, 1.65, -0.67);
  if (def.plow >= 2) { // armor plates
    for (const sx of [-1, 1]) add(box(0.1, 0.8, 9.4), M, sx * 1.56, 1.1, -0.3);
  }
  if (def.speed >= 20) { // speed stripes
    for (const sx of [-1, 1]) add(box(0.04, 0.18, 4.8), T, sx * 1.04, 2.05, 2.0);
  }
  // throttle lever
  add(box(0.25, 0.55, 0.25), D, 0.9, 1.38, -1.2);
  const lever = new THREE.Group(); lever.position.set(0.9, 1.65, -1.2); g.add(lever);
  lever.add(mesh(cyl(0.04, 0.04, 0.75, 6), M, 0, 0.36, 0));
  lever.add(mesh(sph(0.09, 8), glow(0xd02020, 0.4), 0, 0.75, 0));
  // wheels
  for (const wz of [3.2, 0.6, -2.4]) for (const sx of [-1, 1]) wheel(0.62, sx * 1.1, 0.62, wz);
  for (const sx of [-1, 1]) add(box(0.06, 0.12, 5.8), M, sx * 1.24, 0.62, 0.4); // side rods

  // ---- Tender ----
  add(box(3, 0.5, 5.6), D, 0, 0.85, -8.2);
  add(box(3.02, 0.08, 5.6), T, 0, 1.08, -8.2);
  for (const sx of [-1, 1]) add(box(0.12, 0.5, 5.6), B, sx * 1.44, 1.35, -8.2);
  add(box(2.4, 0.7, 4.5), coal, 0, 1.45, -8.25);
  for (const wz of [-6.5, -9.9]) for (const sx of [-1, 1]) wheel(0.45, sx * 1.1, 0.45, wz);

  // ---- Cargo car ----
  add(box(3, 0.5, 7.4), D, 0, 0.85, -15.3);
  add(box(3.02, 0.08, 7.4), W, 0, 1.12, -15.3);
  for (const sx of [-1, 1]) {
    add(box(0.1, 0.1, 7.4), W, sx * 1.45, 1.7, -15.3);
    for (const pz of [-18.9, -15.3, -11.7]) add(box(0.12, 0.6, 0.12), W, sx * 1.45, 1.4, pz);
  }
  for (const wz of [-12.8, -17.8]) for (const sx of [-1, 1]) wheel(0.45, sx * 1.1, 0.45, wz);
  const crates = new THREE.Group(); g.add(crates);
  // couplers
  add(box(0.3, 0.3, 0.6), D, 0, 0.8, -5.2);
  add(box(0.3, 0.3, 0.6), D, 0, 0.8, -11.3);

  // headlight beam
  const head = new THREE.SpotLight(0xfff0c0, 0, 110, 0.42, 0.5, 1);
  head.position.set(0, 3.25, 4.7);
  head.target.position.set(0, 0, 40);
  g.add(head, head.target);

  const solids = [
    { minX: -1.5, maxX: 1.5, minY: 0, maxY: 1.1, minZ: -5, maxZ: 4.6 },          // loco deck
    { minX: -1.4, maxX: 1.4, minY: 0, maxY: 0.7, minZ: 4.6, maxZ: 5.6 },         // cowcatcher
    { minX: -1.05, maxX: 1.05, minY: 1.1, maxY: 3.1, minZ: -0.5, maxZ: 4.6 },    // boiler
    { minX: -1.5, maxX: 1.5, minY: 1.1, maxY: 3.8, minZ: -0.65, maxZ: -0.5 },    // cab front wall
    { minX: -1.5, maxX: -1.36, minY: 1.1, maxY: 3.8, minZ: -5, maxZ: -3.6 },
    { minX: -1.5, maxX: -1.36, minY: 1.1, maxY: 3.8, minZ: -1.6, maxZ: -0.5 },
    { minX: 1.36, maxX: 1.5, minY: 1.1, maxY: 3.8, minZ: -5, maxZ: -3.6 },
    { minX: 1.36, maxX: 1.5, minY: 1.1, maxY: 3.8, minZ: -1.6, maxZ: -0.5 },
    { minX: -1.5, maxX: -1.36, minY: 3.35, maxY: 3.8, minZ: -3.6, maxZ: -1.6 },
    { minX: 1.36, maxX: 1.5, minY: 3.35, maxY: 3.8, minZ: -3.6, maxZ: -1.6 },
    { minX: -1.65, maxX: 1.65, minY: 3.8, maxY: 4.0, minZ: -5.25, maxZ: -0.35 }, // roof
    { minX: -0.5, maxX: 0.5, minY: 0, maxY: 1.0, minZ: -5.4, maxZ: -5 },          // coupler
    { minX: -1.5, maxX: 1.5, minY: 0, maxY: 1.1, minZ: -11, maxZ: -5.4 },         // tender
    { minX: -1.2, maxX: 1.2, minY: 1.1, maxY: 1.8, minZ: -10.5, maxZ: -6 },       // coal heap
    { minX: -0.5, maxX: 0.5, minY: 0, maxY: 1.0, minZ: -11.6, maxZ: -11 },        // coupler
    { minX: -1.5, maxX: 1.5, minY: 0, maxY: 1.15, minZ: -19, maxZ: -11.6 },       // cargo car
  ];

  return {
    group: g, lever, furnaceMat, wheels, crates, headlight: head, solids,
    points: {
      lever: { x: 0.6, y: 1.1, z: -1.5 },
      drive: { x: 0.25, y: 1.1, z: -2.1 },
      furnace: { x: 0, y: 1.1, z: -1.2 },
      cargo: { x: 0, y: 1.15, z: -15.3 },
    },
    smoke: new THREE.Vector3(0, 4.3, 3.9),
    front: 5.6, back: -19,
  };
}

export function updateCrates(train) {
  const grp = train.model.crates;
  const n = Math.min(train.cargo.length, 24);
  while (grp.children.length > n) grp.remove(grp.children[grp.children.length - 1]);
  const colors = [0x8a6440, 0x7a5535, 0x9b7650];
  while (grp.children.length < n) {
    const i = grp.children.length;
    const layer = Math.floor(i / 8), k = i % 8;
    const cx = (k % 2) * 1.1 - 0.55, cz = -18.3 + Math.floor(k / 2) * 1.0 + (layer % 2) * 0.3;
    grp.add(mesh(box(0.9, 0.7, 0.85), mat(colors[i % 3]), cx, 1.55 + layer * 0.72, cz + 2.2));
  }
}
