// ============================================================
// Dead Tracks — world generation, collision and ray queries
// ============================================================
import * as THREE from 'three';
import { CHUNK, TRACK_LENGTH as TL, LANDMARKS, LOOT_TABLE, pickWeighted } from './data.js';
import { mat, glow, box, cyl, sph, wheelGeo, mesh, cached, makeHumanoid, signMaterial, grassTexture } from './models.js';

export const STEP = 1.25;
const TRACK_START = -60;

function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WOOD = [0x8a6440, 0x7a5535, 0x9b7650, 0x6e4c30, 0xa08060, 0x8c7a62];
const ROOF = [0x5a3a2a, 0x4a3f38, 0x6b3a2a, 0x3d3530, 0x6a5a48];
const roofGeo = () => cached('roof', () => new THREE.ConeGeometry(0.7071, 1, 4).rotateY(Math.PI / 4));
const rockGeo = () => cached('rock', () => new THREE.DodecahedronGeometry(1, 0));
const planeGeo = (w, h) => cached(`plane${w}|${h}`, () => new THREE.PlaneGeometry(w, h));

export class World {
  constructor(game, seed) {
    this.game = game;
    this.scene = game.scene;
    this.seed = seed;
    this.chunks = new Map();
    this.q = { floor: 0, blocked: false, onTrain: false, hit: null };
  }

  // ---------------- chunk management ----------------
  update(focusZs) {
    let lo = Infinity, hi = -Infinity;
    for (const z of focusZs) { lo = Math.min(lo, z); hi = Math.max(hi, z); }
    const i0 = Math.floor((lo - 150) / CHUNK), i1 = Math.floor((hi + 350) / CHUNK);
    for (let i = i0; i <= i1; i++) this.ensure(i);
    for (const ch of this.chunks.values()) {
      const cz = ch.i * CHUNK + CHUNK / 2;
      let vis = false;
      for (const z of focusZs) if (cz > z - 300 && cz < z + 450) vis = true;
      ch.group.visible = vis;
    }
  }

  ensure(i) {
    if (i < -3 || i > TL / CHUNK + 2 || this.chunks.has(i)) return;
    this.generate(i);
  }

  generate(i) {
    const r = rng(this.seed + i * 1013);
    const ch = { i, group: new THREE.Group(), solids: [], interact: [] };
    this.scene.add(ch.group);
    this.chunks.set(i, ch);
    const z0 = i * CHUNK, z1 = z0 + CHUNK;
    const ts = Math.max(z0, TRACK_START), te = Math.min(z1, TL);
    if (te > ts) this.buildTrack(ch, ts, te);
    if (TRACK_START >= z0 && TRACK_START < z1) this.bumper(ch, TRACK_START - 0.6, 0x8a2a20);
    for (let pz = Math.ceil(z0 / 50) * 50; pz < z1; pz += 50) if (pz < TL - 70) this.pole(ch, pz);
    this.scenery(ch, r, z0);
    const lm = LANDMARKS.find(l => Math.floor(l.z / CHUNK) === i);
    if (lm) {
      if (lm.type === 'town') this.town(ch, lm, r);
      else if (lm.type === 'mill') this.mill(ch, lm, r);
      else if (lm.type === 'fort') this.fort(ch, lm, r);
      else if (lm.type === 'outpost') this.outpost(ch, lm, r);
      else if (lm.type === 'haven') this.haven(ch, lm, r);
    } else if (z0 > 90 && z1 < TL - 120 && !this.nearLandmark(z0 + 50, 90)) {
      this.randomStuff(ch, r, z0);
    }
  }

  nearLandmark(z, d) { return LANDMARKS.some(l => Math.abs(l.z - z) < d); }

  // ---------------- collision ----------------
  query(x, z, y, r, h) {
    const q = this.q;
    q.floor = 0; q.blocked = false; q.onTrain = false; q.hit = null;
    const ci = Math.floor(z / CHUNK);
    for (let k = ci - 1; k <= ci + 1; k++) {
      const ch = this.chunks.get(k);
      if (ch) for (const s of ch.solids) this._check(s, x, z, y, r, h, q);
    }
    for (const s of this.game.train.solids) this._check(s, x, z, y, r, h, q);
    return q;
  }
  _check(s, x, z, y, r, h, q) {
    if (x < s.minX - r || x > s.maxX + r || z < s.minZ - r || z > s.maxZ + r) return;
    if (s.minY >= y + h) return;
    if (s.maxY <= y + STEP) {
      if (s.maxY > q.floor) { q.floor = s.maxY; q.onTrain = !!s.train; }
    } else { q.blocked = true; q.hit = s; }
  }

  // move an entity with axis-separated sliding; returns true if blocked
  move(e, dx, dz, r, h) {
    let blocked = false;
    if (dx) { if (this.query(e.pos.x + dx, e.pos.z, e.pos.y, r, h).blocked) blocked = true; else e.pos.x += dx; }
    if (dz) { if (this.query(e.pos.x, e.pos.z + dz, e.pos.y, r, h).blocked) blocked = true; else e.pos.z += dz; }
    this.settle(e, r, h);
    return blocked;
  }
  settle(e, r, h) {
    const q = this.query(e.pos.x, e.pos.z, e.pos.y, r, h);
    e.floor = q.floor; e.floorTrain = q.onTrain;
  }
  // push an entity out of anything it ended up inside (e.g. the train rolled into it)
  resolve(e, r, h) {
    let pushedByTrain = false;
    for (let n = 0; n < 3; n++) {
      const q = this.query(e.pos.x, e.pos.z, e.pos.y, r, h);
      if (!q.blocked) break;
      const s = q.hit;
      if (s.train) {
        pushedByTrain = true;
        e.pos.x = e.pos.x >= 0 ? Math.max(e.pos.x, 1.5 + r + 0.05) : Math.min(e.pos.x, -1.5 - r - 0.05);
        if (Math.abs(e.pos.x) < s.maxX + r) e.pos.x = (e.pos.x >= 0 ? s.maxX + r + 0.05 : s.minX - r - 0.05);
      } else {
        const l = e.pos.x - (s.minX - r), rr = (s.maxX + r) - e.pos.x;
        const b = e.pos.z - (s.minZ - r), f = (s.maxZ + r) - e.pos.z;
        const m = Math.min(l, rr, b, f);
        if (m === l) e.pos.x -= l + 0.01; else if (m === rr) e.pos.x += rr + 0.01;
        else if (m === b) e.pos.z -= b + 0.01; else e.pos.z += f + 0.01;
      }
    }
    return pushedByTrain;
  }

  // ray vs all solids near the ray (and the ground). returns distance or -1
  raycast(o, d, maxT) {
    let best = maxT;
    const za = o.z, zb = o.z + d.z * maxT;
    const i0 = Math.floor(Math.min(za, zb) / CHUNK) - 1, i1 = Math.floor(Math.max(za, zb) / CHUNK) + 1;
    for (let i = i0; i <= i1; i++) {
      const ch = this.chunks.get(i);
      if (!ch) continue;
      for (const s of ch.solids) { const t = rayBox(o, d, s, best); if (t >= 0 && t < best) best = t; }
    }
    for (const s of this.game.train.solids) { const t = rayBox(o, d, s, best); if (t >= 0 && t < best) best = t; }
    if (d.y < -1e-4) { const t = -o.y / d.y; if (t >= 0 && t < best) best = t; }
    return best < maxT ? best : -1;
  }

  interactablesNear(z) {
    const out = [];
    const ci = Math.floor(z / CHUNK);
    for (let k = ci - 1; k <= ci + 1; k++) { const ch = this.chunks.get(k); if (ch) out.push(...ch.interact); }
    return out;
  }

  // ---------------- building blocks ----------------
  solid(ch, minX, maxX, minY, maxY, minZ, maxZ) { ch.solids.push({ minX, maxX, minY, maxY, minZ, maxZ }); }

  // visual + solid box (x/z centre, sits on y0)
  block(ch, x, z, sx, h, sz, m, y0 = 0, isSolid = true) {
    const o = mesh(box(sx, h, sz), m, x, y0 + h / 2, z);
    ch.group.add(o);
    if (isSolid) this.solid(ch, x - sx / 2, x + sx / 2, y0, y0 + h, z - sz / 2, z + sz / 2);
    return o;
  }

  // generic building, door faces the track (x = 0) unless opts.facing given
  building(ch, cx, cz, w, d, h, opts = {}) {
    const sgn = opts.facing ?? (cx > 0 ? -1 : 1); // direction of the door wall
    const t = 0.3;
    const wm = mat(opts.wall ?? WOOD[0]);
    const doorX = cx + sgn * (w / 2 - t / 2), backX = cx - sgn * (w / 2 - t / 2);
    this.block(ch, backX, cz, t, h, d, wm);
    this.block(ch, cx, cz - d / 2 + t / 2, w, h, t, wm);
    this.block(ch, cx, cz + d / 2 - t / 2, w, h, t, wm);
    const gap = opts.doorW ?? 1.8;
    const seg = (d - gap) / 2;
    this.block(ch, doorX, cz - d / 2 + seg / 2, t, h, seg, wm);
    this.block(ch, doorX, cz + d / 2 - seg / 2, t, h, seg, wm);
    const lintel = Math.max(2.9, h - 0.8);
    if (h > lintel) this.block(ch, doorX, cz, t, h - lintel, gap, wm, lintel);
    // floor
    ch.group.add(mesh(box(w, 0.05, d), mat(0x5a4330), cx, 0.025, cz, false)).receiveShadow = true;
    // windows on side walls
    const winM = opts.litWindows ? glow(0xffc870, 0.9) : mat(0x1d1a17);
    for (const s of [-1, 1]) ch.group.add(mesh(box(1.1, 0.8, 0.05), winM, cx, 2.0, cz + s * (d / 2 + 0.01), false));
    // roof
    if (opts.flat) {
      ch.group.add(mesh(box(w + 0.6, 0.3, d + 0.6), mat(opts.roof ?? ROOF[0]), cx, h + 0.15, cz));
      if (opts.facade) ch.group.add(mesh(box(0.3, 1.6, d + 0.6), wm, doorX + sgn * 0.15, h + 0.8, cz));
    } else {
      const rh = opts.roofH ?? 1.8;
      const roof = mesh(roofGeo(), mat(opts.roof ?? ROOF[0]), cx, h + rh / 2, cz);
      roof.scale.set(w + 0.8, rh, d + 0.8);
      ch.group.add(roof);
    }
    return { sgn, doorX, backX };
  }

  sign(ch, text, x, y, z, rotY, w = 5, h = 1.25, bg, fg) {
    const s = new THREE.Mesh(planeGeo(w, h), signMaterial(text, bg, fg));
    s.position.set(x, y, z); s.rotation.y = rotY;
    ch.group.add(s);
    return s;
  }

  house(ch, r, cx, cz, loot = 3, opts = {}) {
    const w = 7 + r() * 3, d = 6 + r() * 3;
    this.building(ch, cx, cz, w, d, 3.6, { wall: WOOD[(r() * WOOD.length) | 0], roof: ROOF[(r() * ROOF.length) | 0], flat: r() < 0.35, facade: true, ...opts });
    // a table and a crate
    this.block(ch, cx + (r() - 0.5) * 2, cz + (r() - 0.5) * 2, 1.4, 0.85, 0.9, mat(0x6b4a2b));
    this.block(ch, cx + (r() < 0.5 ? -1 : 1) * (w / 2 - 1), cz + (d / 2 - 1), 0.8, 0.8, 0.8, mat(0x8a6440));
    for (let k = 0; k < loot; k++) this.loot(r, cx + (r() - 0.5) * (w - 2.2), cz + (r() - 0.5) * (d - 2.2));
  }

  shop(ch, cx, cz, kind, townName) {
    const w = 10, d = 9, h = 4.2;
    const b = this.building(ch, cx, cz, w, d, h, { wall: kind === 'gun' ? 0x5c4a3a : 0x8c6a46, roof: 0x3d3530, flat: true, facade: true, doorW: 5 });
    const s = b.sgn;
    const counterX = cx - s * (w / 2 - 2.6);
    this.block(ch, counterX, cz, 0.9, 1.1, 5.5, mat(0x6b4a2b));
    const keeper = makeHumanoid({ skin: 0xd9a77a, shirt: kind === 'gun' ? 0x3d4a3a : 0xe8e0cc, pants: 0x2e2a26, hat: 'cowboy', hatColor: kind === 'gun' ? 0x2a2a2a : 0x7a5530 });
    keeper.position.set(cx - s * (w / 2 - 1.3), 0, cz);
    keeper.rotation.y = s * Math.PI / 2;
    ch.group.add(keeper);
    // decor
    if (kind === 'gun') {
      for (let k = -2; k <= 2; k++) {
        const rack = mesh(box(0.08, 1.4, 0.12), mat(0x34373c), b.backX + s * 0.25, 2.2, cz + k * 0.7);
        rack.rotation.x = 0.15; ch.group.add(rack);
      }
    } else {
      for (let k = 0; k < 3; k++) ch.group.add(mesh(cyl(0.45, 0.45, 1.1, 10), mat(0x7a5535), cx + s * 1.5, 0.55, cz - d / 2 + 1 + k * 1.1));
    }
    const label = kind === 'gun' ? 'GUNSMITH' : 'TRADING POST';
    this.sign(ch, label, b.doorX + s * 0.35, h + 0.8, cz, s * Math.PI / 2, 6, 1.4, kind === 'gun' ? '#2a2a2a' : '#3b2414', kind === 'gun' ? '#e8c46a' : '#f3d9a4');
    ch.interact.push({ type: 'shop', shop: kind === 'gun' ? 'gun' : 'trade', x: counterX + s * 1.2, y: 0, z: cz, name: `${label === 'GUNSMITH' ? 'Gunsmith' : 'Trading Post'} — ${townName}` });
  }

  platform(ch, Z, len = 70) {
    this.block(ch, 4.2, Z, 4, 0.6, len, mat(0x7a5a3a));
    for (let k = -1; k <= 1; k++) {
      const pz = Z + k * 8;
      ch.group.add(mesh(cyl(0.12, 0.12, 3.2, 6), mat(0x5a3d22), 5.8, 2.2, pz));
    }
    ch.group.add(mesh(box(2.4, 0.15, 20), mat(0x5a3a2a), 5.2, 3.85, Z));
  }

  townSign(ch, lm) {
    const z = lm.z - 58;
    ch.group.add(mesh(cyl(0.1, 0.1, 3.6, 6), mat(0x5a3d22), -4.2, 1.8, z));
    ch.group.add(mesh(cyl(0.1, 0.1, 3.6, 6), mat(0x5a3d22), -7.8, 1.8, z));
    this.sign(ch, lm.name.toUpperCase(), -6, 3.3, z, Math.PI, 4.4, 1.1);
  }

  waterTower(ch, x, z) {
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ch.group.add(mesh(cyl(0.12, 0.12, 5, 6), mat(0x5a3d22), x + lx * 1.3, 2.5, z + lz * 1.3));
    ch.group.add(mesh(cyl(1.9, 1.9, 2.8, 14), mat(0x7a5535), x, 6.4, z));
    ch.group.add(mesh(cached('wtroof', () => new THREE.ConeGeometry(2.1, 1.2, 14)), mat(0x4a3f38), x, 8.4, z));
  }

  bumper(ch, z, color) {
    this.block(ch, 0, z, 2.6, 1.2, 0.6, mat(color));
  }

  // ---------------- track & scenery ----------------
  buildTrack(ch, ts, te) {
    const len = te - ts, cz = (ts + te) / 2;
    const bed = mesh(box(3.6, 0.12, len), mat(0x6e6259), 0, 0.06, cz, false); bed.receiveShadow = true;
    ch.group.add(bed);
    for (const sx of [-0.72, 0.72]) ch.group.add(mesh(box(0.1, 0.14, len), mat(0x8a8a8a), sx, 0.27, cz, false));
    const n = Math.floor(len / 1.1);
    const ties = new THREE.InstancedMesh(box(2.4, 0.1, 0.26), mat(0x4a3424), n);
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < n; k++) { m4.makeTranslation(0, 0.16, ts + 0.55 + k * 1.1); ties.setMatrixAt(k, m4); }
    ties.receiveShadow = true;
    ch.group.add(ties);
  }

  pole(ch, z) {
    ch.group.add(mesh(cyl(0.1, 0.13, 6.5, 6), mat(0x5a4632), -4.5, 3.25, z));
    ch.group.add(mesh(box(1.4, 0.1, 0.1), mat(0x5a4632), -4.5, 6.0, z));
  }

  scenery(ch, r, z0) {
    const g = ch.group;
    const n = 26;
    for (let k = 0; k < n; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const x = side * (9 + r() * 150), z = z0 + r() * CHUNK;
      if (Math.abs(x) < 80 && this.nearLandmark(z, 70)) continue;
      if (z > TL - 75) continue;
      const t = r();
      if (t < 0.42) { // cactus
        const h = 2 + r() * 3, cm = mat(0x4f7a3a);
        g.add(mesh(cyl(0.28, 0.34, h, 8), cm, x, h / 2, z));
        if (r() < 0.7) {
          const ah = 0.8 + r(), ay = h * (0.4 + r() * 0.3);
          g.add(mesh(cyl(0.18, 0.18, 0.7, 6), cm, x + 0.45, ay, z).rotateZ(Math.PI / 2));
          g.add(mesh(cyl(0.2, 0.2, ah, 6), cm, x + 0.8, ay + ah / 2, z));
        }
        if (r() < 0.5) {
          const ah = 0.6 + r(), ay = h * (0.35 + r() * 0.3);
          g.add(mesh(cyl(0.18, 0.18, 0.7, 6), cm, x - 0.45, ay, z).rotateZ(Math.PI / 2));
          g.add(mesh(cyl(0.2, 0.2, ah, 6), cm, x - 0.8, ay + ah / 2, z));
        }
      } else if (t < 0.72) { // rock
        const s = 0.6 + r() * 2.2;
        const o = mesh(rockGeo(), mat(r() < 0.5 ? 0x9a7a5a : 0x8a6a4e), x, s * 0.4, z);
        o.scale.set(s * (0.8 + r() * 0.6), s * (0.5 + r() * 0.5), s * (0.8 + r() * 0.6));
        o.rotation.y = r() * 6;
        g.add(o);
      } else if (t < 0.86) { // dead tree
        const h = 3 + r() * 3, tm = mat(0x4a3a2c);
        g.add(mesh(cyl(0.12, 0.22, h, 6), tm, x, h / 2, z));
        for (let b = 0; b < 3; b++) {
          const br = mesh(cyl(0.06, 0.1, 1.6, 5), tm, x, h * (0.5 + b * 0.15), z);
          br.rotation.set((r() - 0.5) * 1.6, r() * 6, (r() - 0.5) * 1.8);
          g.add(br);
        }
      } else { // dry bush
        const s = 0.5 + r() * 0.6;
        const o = mesh(sph(1, 7), mat(0x8a8a4a), x, s * 0.5, z);
        o.scale.set(s, s * 0.7, s); g.add(o);
      }
    }
    // distant mesas
    for (let k = 0; k < 2; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const w = 30 + r() * 50, h = 14 + r() * 34, d = 30 + r() * 50;
      const x = side * (190 + r() * 120), z = z0 + r() * CHUNK;
      g.add(mesh(box(w, h, d), mat(0xa0553a), x, h / 2, z, false));
      g.add(mesh(box(w + 2, 2, d + 2), mat(0xb8714a), x, h, z, false));
    }
  }

  // ---------------- loot / zombies ----------------
  loot(r, x, z, id) {
    id = id || pickWeighted(LOOT_TABLE, r());
    if (id === 'cash') this.game.addItem(null, x, 0, z, { special: 'cash', amount: 5 + ((r() * 25) | 0) });
    else if (id.startsWith('ammo_')) this.game.addItem(null, x, 0, z, { special: 'ammo', ammo: id.slice(5) });
    else this.game.addItem(id, x, 0, z);
  }

  zombies(r, cx, cz, n, spread, types = ['shambler', 'shambler', 'shambler', 'runner']) {
    for (let k = 0; k < n; k++) {
      const x = cx + (r() - 0.5) * spread, z = cz + (r() - 0.5) * spread;
      if (Math.abs(x) < 2.5) continue;
      this.game.spawnZombie(types[(r() * types.length) | 0], x, z, { idle: true, placed: true });
    }
  }

  randomStuff(ch, r, z0) {
    const roll = r();
    const side = r() < 0.5 ? -1 : 1;
    if (roll < 0.4) {
      const cx = side * (17 + r() * 30), cz = z0 + 20 + r() * 60;
      this.house(ch, r, cx, cz, 2 + ((r() * 3) | 0));
      if (r() < 0.6) this.zombies(r, cx, cz, 1 + ((r() * 2) | 0), 16);
      if (r() < 0.35) this.house(ch, r, cx + side * 14, cz + (r() - 0.5) * 30, 2);
    } else if (roll < 0.62) {
      // wrecked wagon
      const cx = side * (6 + r() * 8), cz = z0 + 15 + r() * 70;
      ch.group.add(mesh(box(2, 0.7, 4), mat(0x7a5535), cx, 0.9, cz));
      const cover = mesh(cached('cover', () => new THREE.CylinderGeometry(1.05, 1.05, 3.6, 12, 1, true, -Math.PI / 2, Math.PI)), mat(0xd8ccb0, { side: THREE.DoubleSide }), cx, 1.3, cz);
      cover.rotation.x = Math.PI / 2; cover.rotation.z = 0.25; ch.group.add(cover);
      for (const [wx, wz] of [[-1.1, -1.3], [1.1, -1.3], [-1.1, 1.3]]) ch.group.add(mesh(wheelGeo(0.55, 0.12), mat(0x4a3424), cx + wx, 0.55, cz + wz));
      this.solid(ch, cx - 1, cx + 1, 0, 1.6, cz - 2, cz + 2);
      for (let k = 0; k < 1 + ((r() * 3) | 0); k++) this.loot(r, cx + side * (1.8 + r() * 2), cz + (r() - 0.5) * 5);
      if (r() < 0.4) this.zombies(r, cx, cz, 1, 10);
    } else if (roll < 0.88) {
      // fuel stash by the tracks
      const cx = side * (3.8 + r() * 4), cz = z0 + 10 + r() * 80;
      const wood = r() < 0.45;
      ch.group.add(mesh(box(1.6, 0.5, 1.2), mat(wood ? 0x6b4a2b : 0x1a1a1a), cx + side * 1.5, 0.25, cz, true));
      const n = 2 + ((r() * 3) | 0);
      for (let k = 0; k < n; k++) this.loot(r, cx + (r() - 0.5) * 1.5, cz + (r() - 0.5) * 3, wood ? 'firewood' : (r() < 0.15 ? 'oilcan' : 'coal'));
    }
    if (r() < 0.35) {
      for (let k = 0; k < 1 + ((r() * 2) | 0); k++) this.loot(r, side * -1 * (4 + r() * 25), z0 + r() * CHUNK);
    }
  }

  // ---------------- landmarks ----------------
  town(ch, lm, r) {
    const Z = lm.z;
    this.platform(ch, Z);
    this.sign(ch, lm.name.toUpperCase(), 6.1, 3.0, Z - 4, -Math.PI / 2, 4.4, 1.1);
    this.shop(ch, 17, Z - 12, 'trade', lm.name);
    this.shop(ch, 17, Z + 10, 'gun', lm.name);
    if (Z > 100) this.townSign(ch, lm);
    this.waterTower(ch, -7, Z + 24);
    const n = lm.houses;
    for (let k = 0; k < n; k++) {
      const left = k % 3 !== 2;
      const cx = left ? -(15 + r() * 18) : 30 + r() * 12;
      const cz = Z - 42 + (k + 0.5) * (84 / n) + (r() - 0.5) * 4;
      if (!left && Math.abs(cz - (Z - 12)) < 9) continue;
      if (!left && Math.abs(cz - (Z + 10)) < 9) continue;
      this.house(ch, r, cx, cz, 2 + ((r() * 3) | 0));
    }
    // general loot lying around town
    for (let k = 0; k < 3; k++) this.loot(r, -(5 + r() * 10), Z + (r() - 0.5) * 60);
    if (lm.zombies) this.zombies(r, -15, Z, lm.zombies, 60, ['shambler', 'shambler', 'runner', 'shambler', 'bloater']);
  }

  outpost(ch, lm, r) {
    const Z = lm.z;
    this.platform(ch, Z, 40);
    this.shop(ch, 17, Z - 8, 'trade', 'Last Chance');
    this.shop(ch, 17, Z + 10, 'gun', 'Last Chance');
    this.townSign(ch, lm);
    this.sign(ch, 'LAST CHANCE', 6.1, 3.0, Z - 4, -Math.PI / 2, 4.4, 1.1);
    for (let k = 0; k < 6; k++) this.loot(r, -(5 + r() * 12), Z + (r() - 0.5) * 50, r() < 0.6 ? 'coal' : null);
    this.zombies(r, -14, Z, 4, 40, ['runner', 'shambler', 'brute']);
  }

  mill(ch, lm, r) {
    const Z = lm.z;
    this.townSign(ch, lm);
    this.building(ch, -26, Z, 16, 22, 8, { wall: 0x6e4c30, roof: 0x3d3530, doorW: 5, roofH: 4 });
    this.sign(ch, 'CINDER MILL', -17.7, 6.8, Z, Math.PI / 2, 7, 1.6, '#1d1d1d', '#e9b25a');
    // chimney
    this.block(ch, -30, Z + 7, 2.2, 16, 2.2, mat(0x7a3b2a));
    // coal heaps
    for (let k = 0; k < 4; k++) {
      const hz = Z - 30 + k * 18, hx = -10 - r() * 3;
      const heap = mesh(cached('heap', () => new THREE.ConeGeometry(2.6, 1.8, 9)), mat(0x161616), hx, 0.9, hz);
      ch.group.add(heap);
      for (let c = 0; c < 4; c++) this.loot(r, hx + 3 + r() * 2, hz + (r() - 0.5) * 5, 'coal');
    }
    for (let k = 0; k < 3; k++) this.loot(r, -26 + (r() - 0.5) * 10, Z + (r() - 0.5) * 14, 'oilcan');
    for (let k = 0; k < 4; k++) this.loot(r, -26 + (r() - 0.5) * 10, Z + (r() - 0.5) * 14);
    // loading chute over the track
    this.block(ch, -3.5, Z + 20, 0.4, 6, 0.4, mat(0x4a3424));
    ch.group.add(mesh(box(4, 0.6, 1.4), mat(0x4a3424), -1.6, 6.2, Z + 20));
    this.zombies(r, -18, Z, 9, 40, ['shambler', 'shambler', 'runner', 'brute', 'bloater']);
  }

  fort(ch, lm, r) {
    const Z = lm.z;
    this.townSign(ch, lm);
    const wm = mat(0x7a5a3a), x0 = -60, x1 = -16, zA = Z - 26, zB = Z + 26, h = 4.5;
    this.block(ch, x0, Z, 1, h, zB - zA, wm);
    this.block(ch, (x0 + x1) / 2, zA, x1 - x0, h, 1, wm);
    this.block(ch, (x0 + x1) / 2, zB, x1 - x0, h, 1, wm);
    this.block(ch, x1, zA + 11, 1, h, 22, wm);
    this.block(ch, x1, zB - 11, 1, h, 22, wm);
    for (const [tx, tz] of [[x0, zA], [x0, zB], [x1, zA], [x1, zB]]) {
      this.block(ch, tx, tz, 3.2, 7, 3.2, mat(0x6b4a2b));
      const tr = mesh(roofGeo(), mat(0x3d3530), tx, 8, tz);
      tr.scale.set(4, 2, 4);
      ch.group.add(tr);
    }
    this.sign(ch, 'FORT ASHGROVE', x1 + 0.6, 5.4, Z, Math.PI / 2, 6, 1.4, '#22301f', '#e8d9a0');
    // flag
    ch.group.add(mesh(cyl(0.08, 0.08, 10, 6), mat(0x999999), -38, 5, Z));
    ch.group.add(mesh(box(0.05, 1.4, 2.2), mat(0x8a2020), -38, 9.2, Z + 1.1));
    this.house(ch, r, -50, Z - 14, 3, { flat: true, facing: 1 });
    this.house(ch, r, -50, Z + 14, 3, { flat: true, facing: 1 });
    this.shop(ch, -30, Z + 15, 'gun', 'Fort Ashgrove');
    // armory crates and weapons
    for (let k = 0; k < 4; k++) this.block(ch, -28 + k * 1.4, Z - 18, 1.1, 1.0, 1.1, mat(0x5c6b3a));
    this.game.addItem(null, -30, 0, Z - 15, { special: 'weapon', weapon: 'shotgun' });
    this.game.addItem(null, -26, 0, Z - 15, { special: 'weapon', weapon: 'rifle' });
    for (let k = 0; k < 6; k++) this.loot(r, -38 + (r() - 0.5) * 30, Z + (r() - 0.5) * 36, ['ammo_pistol', 'ammo_rifle', 'ammo_shells', 'bandage', null, null][k]);
    this.zombies(r, -38, Z, 10, 40, ['shambler', 'runner', 'shambler', 'brute']);
    this.zombies(r, -38, Z, 2, 20, ['brute']);
  }

  haven(ch, lm, r) {
    const Z = TL, wz = Z - 60;
    const wm = mat(0x8a7a6a);
    this.block(ch, -153.5, wz, 293, 6, 2, wm);
    this.block(ch, 153.5, wz, 293, 6, 2, wm);
    this.block(ch, -8, wz, 2.2, 9.5, 3, mat(0x6b5a4a));
    this.block(ch, 8, wz, 2.2, 9.5, 3, mat(0x6b5a4a));
    this.block(ch, 0, wz, 18.2, 1.6, 3, mat(0x5a4a3a), 8.6);
    this.sign(ch, 'HAVEN VALLEY', 0, 7.2, wz - 1.6, Math.PI, 11, 2.4, '#24452a', '#f4e7b0');
    // green valley
    const gt = grassTexture(); gt.repeat.set(40, 20);
    const green = new THREE.Mesh(planeGeo(700, 360), new THREE.MeshLambertMaterial({ map: gt, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    green.rotation.x = -Math.PI / 2; green.position.set(0, 0.01, wz + 180); green.receiveShadow = true;
    ch.group.add(green);
    this.bumper(ch, Z + 0.4, 0xc0392b);
    this.platform(ch, Z - 25, 40);
    // houses with warm lights
    const colors = [0xe8e0cc, 0xd8c8a8, 0xc8d8e0, 0xe0c8b8];
    for (let k = 0; k < 6; k++) {
      const left = k % 2 === 0;
      const cx = left ? -(16 + (k % 3) * 14) : 22 + (k % 3) * 12;
      const cz = wz + 25 + Math.floor(k / 2) * 30;
      this.building(ch, cx, cz, 8, 7, 3.6, { wall: colors[k % 4], roof: 0x7a3a2a, litWindows: true });
    }
    // trees
    for (let k = 0; k < 60; k++) {
      const x = (r() < 0.5 ? -1 : 1) * (12 + r() * 160), z = wz + 8 + r() * 160;
      ch.group.add(mesh(cyl(0.2, 0.3, 2.4, 6), mat(0x5a4030), x, 1.2, z));
      const s = 1.4 + r();
      ch.group.add(mesh(sph(s, 8), mat(0x3f7a35), x, 2.4 + s * 0.8, z));
    }
    // survivors waving
    const shirts = [0x3a6ea5, 0xa53a3a, 0x6aa53a, 0xd8b04a];
    for (let k = 0; k < 4; k++) {
      const npc = makeHumanoid({ shirt: shirts[k], hat: k % 2 ? 'cowboy' : null });
      npc.position.set(4 + k * 0.4, 0.6, Z - 35 + k * 3);
      npc.rotation.y = -Math.PI / 2;
      npc.userData.parts.armR.rotation.x = Math.PI;
      npc.userData.wave = true;
      ch.group.add(npc);
      this.game.wavers.push(npc);
    }
  }
}

function rayBox(o, d, s, maxT) {
  const r = { tmin: 0, tmax: maxT };
  if (!slab(o.x, d.x, s.minX, s.maxX, r)) return -1;
  if (!slab(o.y, d.y, s.minY, s.maxY, r)) return -1;
  if (!slab(o.z, d.z, s.minZ, s.maxZ, r)) return -1;
  return r.tmin;
}
function slab(oa, da, mn, mx, r) {
  if (Math.abs(da) < 1e-8) return oa >= mn && oa <= mx;
  let t1 = (mn - oa) / da, t2 = (mx - oa) / da;
  if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
  if (t1 > r.tmin) r.tmin = t1;
  if (t2 < r.tmax) r.tmax = t2;
  return r.tmin <= r.tmax;
}
