// ============================================================
// Dead Tracks — co-op game sync
// Host: runs the real simulation, sends snapshots ~15x/sec.
// Client: mirrors train / zombies / items, sends its own position and
// requests (hits, pickups, fuel, cargo) to the host.
// ============================================================
import * as THREE from 'three';
import { ITEMS, ZOMBIES, WEAPONS } from './data.js';
import { makeHumanoid, makeWeaponMesh, updateCrates } from './models.js';

const ZTYPES = Object.keys(ZOMBIES);
const r2 = v => Math.round(v * 100) / 100;
const SNAP_RATE = 1 / 15, ME_RATE = 1 / 20;

function nameTag(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = '600 30px Rubik, system-ui, sans-serif';
  const w = Math.min(248, x.measureText(text).width + 28);
  x.fillStyle = 'rgba(15,10,6,0.65)';
  x.beginPath(); x.roundRect((256 - w) / 2, 8, w, 46, 14); x.fill();
  x.fillStyle = color || '#f3e6cc';
  x.fillRect((256 - w) / 2 + 10, 26, 8, 8);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 128 + 6, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(3, 0.75, 1);
  return s;
}

export class Multiplayer {
  constructor(game, net, role) {
    this.g = game; this.net = net; this.role = role;
    this.remotes = new Map();
    this.sendT = 0;
    this.addQ = []; this.delQ = [];
    this.driver = null;           // host: id of remote driving the train
    this.throttle = 0; this.brake = false; // client: my throttle while driving
    this.trSnap = null;
    this.cargoKey = '';
    this.snapN = 0;
    this.off = net.on((msg, from) => this.onMsg(msg, from));
  }
  get isHost() { return this.role === 'host'; }
  dispose() {
    this.off();
    for (const r of this.remotes.values()) this.g.scene.remove(r.model);
    this.remotes.clear();
  }
  send(msg) { this.net.send(msg); }
  sendTo(id, msg) { this.net.send(msg, id); }
  broadcast(msg, except) { this.net.broadcast(msg, { except, inGame: true }); }

  // ---------------------------------------------------------------- remotes
  makeRemote(id, name, color) {
    const model = makeHumanoid({ shirt: parseInt((color || '#8b6b4a').slice(1), 16), hat: 'cowboy', hatColor: 0x3a2a1a });
    const tag = nameTag(name, color);
    tag.position.y = 3.4;
    model.add(tag);
    this.g.scene.add(model);
    const r = {
      id, name, color, model, parts: model.userData.parts, pos: new THREE.Vector3(),
      tx: 0, ty: 0, tz: 0, rd: 0, rel: 0, yaw: 0, tyaw: 0, pitch: 0, w: 'revolver', wId: null,
      drv: 0, mv: 0, dead: 0, safe: 0, hp: 1, phase: 0, weaponMesh: null, fresh: true,
    };
    this.remotes.set(id, r);
    return r;
  }

  removeRemote(id) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.g.scene.remove(r.model);
    this.remotes.delete(id);
    if (this.driver === id) this.driver = null;
  }

  setRemote(r, a) {
    // a = [x, y, z, yaw, pitch, weapon, drv, mv, dead, safe, rd, hp]
    r.tx = a[0]; r.ty = a[1]; r.rel = a[2]; r.rd = a[10];
    r.tz = r.rd ? this.g.train.z + a[2] : a[2];
    r.tyaw = a[3]; r.pitch = a[4]; r.w = a[5]; r.drv = a[6]; r.mv = a[7]; r.dead = a[8]; r.safe = a[9]; r.hp = a[11];
    if (r.fresh) { r.fresh = false; r.pos.set(r.tx, r.ty, r.tz); r.yaw = r.tyaw; }
  }

  updateRemotes(dt) {
    const t = this.g.train;
    for (const r of this.remotes.values()) {
      if (r.rd) r.tz = t.z + r.rel;
      const k = Math.min(1, dt * 14);
      const dx = r.tx - r.pos.x, dy = r.ty - r.pos.y, dz = r.tz - r.pos.z;
      if (dx * dx + dy * dy + dz * dz > 100) r.pos.set(r.tx, r.ty, r.tz);
      else { r.pos.x += dx * k; r.pos.y += dy * k; r.pos.z += dz * k; }
      let dyaw = r.tyaw - r.yaw;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      r.yaw += dyaw * k;
      r.phase += dt * r.mv * 9;
      const P = r.parts;
      const sw = Math.sin(r.phase) * 0.75 * r.mv;
      P.legL.rotation.x = sw; P.legR.rotation.x = -sw;
      P.head.rotation.x = -r.pitch * 0.5;
      if (r.w !== r.wId && WEAPONS[r.w]) {
        if (r.weaponMesh) P.armR.remove(r.weaponMesh);
        r.weaponMesh = makeWeaponMesh(r.w);
        r.weaponMesh.position.set(0, -0.85, 0);
        if (WEAPONS[r.w].type === 'melee') r.weaponMesh.rotation.x = -1.3;
        P.armR.add(r.weaponMesh);
        r.wId = r.w;
      }
      const gun = WEAPONS[r.w] && WEAPONS[r.w].type === 'gun';
      if (r.drv) { P.armR.rotation.set(-1.1, 0, 0); P.armL.rotation.set(-0.3, 0, 0); }
      else if (gun) { P.armR.rotation.set(-Math.PI / 2 - r.pitch, 0, 0); P.armL.rotation.set(-Math.PI / 2 - r.pitch + 0.15, 0.45, 0); }
      else { P.armR.rotation.set(-0.55, 0, 0); P.armL.rotation.set(-sw * 0.6, 0, 0); }
      r.model.rotation.set(r.dead ? -Math.PI / 2 : 0, r.yaw, 0);
      r.model.position.copy(r.pos);
      if (r.dead) r.model.position.y += 0.3;
    }
  }

  // everyone the zombies may chase (host only)
  targets() {
    const p = this.g.player;
    const out = [{ id: 'host', pos: p.pos, ok: !p.dead && !p.safe }];
    for (const r of this.remotes.values()) out.push({ id: r.id, pos: r.pos, ok: !r.dead && !r.safe });
    return out;
  }

  focusZs() {
    const zs = [];
    for (const r of this.remotes.values()) zs.push(r.pos.z);
    return zs;
  }

  crew() {
    const g = this.g;
    return [...this.remotes.values()].map(r => ({ name: r.name, color: r.color, hp: r.hp, dead: r.dead, safe: r.safe, dist: Math.hypot(r.pos.x - g.player.pos.x, r.pos.z - g.player.pos.z) }));
  }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    this.updateRemotes(dt);
    this.sendT -= dt;
    if (this.sendT > 0) return;
    if (this.isHost) {
      this.sendT = SNAP_RATE;
      this.flushItems();
      this.broadcast(this.buildSnap());
    } else {
      this.sendT = ME_RATE;
      this.send(this.buildMe());
    }
  }

  myState() {
    const g = this.g, p = g.player, t = g.train;
    const rd = (p.rideTrain || p.driving) ? 1 : 0;
    return [r2(p.pos.x), r2(p.pos.y), r2(rd ? p.pos.z - t.z : p.pos.z), r2(p.yaw), r2(p.pitch), g.weaponId,
      p.driving ? 1 : 0, r2(p.moveAmt), p.dead ? 1 : 0, p.safe ? 1 : 0, rd, r2(p.hp / p.maxHp)];
  }

  buildMe() {
    return { t: 'me', s: this.myState(), thr: r2(this.throttle), brk: this.brake ? 1 : 0, z: r2(this.g.player.pos.z) };
  }

  buildSnap() {
    const g = this.g, t = g.train;
    const pl = [['host', this.net.name, g.cls.color, this.myState()]];
    for (const r of this.remotes.values()) {
      pl.push([r.id, r.name, r.color, [r2(r.tx), r2(r.ty), r2(r.rd ? r.rel : r.tz), r2(r.tyaw), r2(r.pitch), r.w, r.drv, r.mv, r.dead, r.safe, r.rd, r.hp]]);
    }
    const tg = this.targets();
    const zb = [];
    for (const z of g.zombies) {
      if (z.bagged) continue;
      let near = false;
      for (const p of tg) if (Math.abs(p.pos.z - z.pos.z) < 190) { near = true; break; }
      if (!near) continue;
      const rd = z.rideTrain ? 1 : 0;
      zb.push([z.nid, ZTYPES.indexOf(z.type), r2(z.pos.x), r2(z.pos.y), r2(rd ? z.pos.z - t.z : z.pos.z), r2(z.model.rotation.y), z.alive ? 1 : 0, z.atkAnim > 0 ? 1 : 0, rd]);
    }
    return {
      t: 'snap', tr: [r2(t.z), r2(t.speed), r2(t.throttle), r2(t.fuel), t.maxFuel],
      drv: this.driver || (g.player.driving ? 'host' : null), cargo: t.cargo, cy: g.cycleT, day: g.day, pl, zb,
    };
  }

  // ---------------------------------------------------------------- items (host)
  serItem(it) {
    return [it.nid, it.id || null, it.special || null, it.amount ?? it.ammo ?? it.weapon ?? null, r2(it.pos.x), r2(it.pos.y), r2(it.pos.z), it.rideTrain ? 1 : 0];
  }
  itemAdded(it) { this.addQ.push(this.serItem(it)); }
  itemRemoved(it) { this.delQ.push(it.nid); }
  flushItems() {
    if (this.addQ.length) { this.broadcast({ t: 'itemAdd', list: this.addQ }); this.addQ = []; }
    if (this.delQ.length) { this.broadcast({ t: 'itemDel', ids: this.delQ }); this.delQ = []; }
  }
  fullItems() { return this.g.items.map(it => this.serItem(it)); }

  addNetItem(a) {
    const [nid, id, special, v, x, y, z, ride] = a;
    const extra = { fromNet: true, nid, rideTrain: !!ride };
    if (special) {
      extra.special = special;
      if (special === 'cash') extra.amount = v; else if (special === 'ammo') extra.ammo = v; else if (special === 'weapon') extra.weapon = v;
    }
    this.g.addItem(id, x, y, z, extra);
  }

  // host: a client just joined a run already in progress (or the run just started)
  sendStart(id, quiet = false) {
    const g = this.g, pl = this.net.players.get(id);
    if (!pl) return;
    pl.inGame = true;
    if (quiet) {
      this.sendTo(id, { t: 'start', seed: g.seed, difficulty: g.diff.id, train: g.train.def.id, cargoCap: g.train.cargoCap, maxFuel: g.train.maxFuel });
      this.sendTo(id, { t: 'items', list: this.fullItems() });
      return;
    }
    pl.inGame = true;
    this.sendTo(id, {
      t: 'start', seed: g.seed, difficulty: g.diff.id, train: g.train.def.id,
      cargoCap: g.train.cargoCap, maxFuel: g.train.maxFuel, time: g.time,
    });
    this.sendTo(id, { t: 'items', list: this.fullItems() });
    this.broadcast({ t: 'note', text: `${pl.name} joined the ride`, type: 'good' }, id);
    this.g.ui.notify(`${pl.name} joined the ride`, 'good');
  }

  // ---------------------------------------------------------------- client mirrors
  clientTrain(dt) {
    const g = this.g, t = g.train, s = this.trSnap;
    if (!s) { t.dz = 0; return; }
    const pred = s.z + s.speed * (g.time - s.at);
    const old = t.z;
    let nz = old + t.speed * dt;
    nz += (pred - nz) * Math.min(1, dt * 6);
    if (Math.abs(pred - nz) > 8) nz = pred;
    t.dz = nz - old;
    t.z = nz;
  }

  clientZombies(dt) {
    const g = this.g, t = g.train, p = g.player;
    for (const z of g.zombies) {
      if (z.trd) z.tz = t.z + z.trel;
      const k = Math.min(1, dt * 10);
      const ox = z.pos.x, oz = z.pos.z;
      const dx = z.tx - z.pos.x, dy = z.ty - z.pos.y, dz = z.tz - z.pos.z;
      if (dx * dx + dz * dz > 64) z.pos.set(z.tx, z.ty, z.tz);
      else { z.pos.x += dx * k; z.pos.y += dy * k; z.pos.z += dz * k; }
      let dr = z.trot - z.model.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      z.model.rotation.y += dr * k;
      if (!z.alive) {
        z.deadT += dt;
        const a = Math.min(1, z.deadT / 0.45);
        z.parts.body.rotation.x = -a * Math.PI / 2;
        z.parts.body.position.y = a * 0.3;
      } else {
        const mvx = z.pos.x - ox, mvz = z.pos.z - oz - (z.trd ? t.dz : 0);
        const sp = Math.hypot(mvx, mvz) / Math.max(dt, 1e-3);
        z.phase += dt * sp * 1.5;
        const sw = Math.sin(z.phase) * (sp > 0.3 ? 0.7 : 0);
        z.parts.legL.rotation.x = sw; z.parts.legR.rotation.x = -sw;
        z.atkAnim = Math.max(0, z.atkAnim - dt);
        const armA = z.atkAnim > 0 ? -1.35 - Math.sin((z.atkAnim / 0.3) * Math.PI) * 0.9 : -1.35 + Math.sin(z.phase * 0.5) * 0.12;
        z.parts.armL.rotation.x = armA; z.parts.armR.rotation.x = armA;
        z.groanT -= dt;
        if (z.groanT <= 0) {
          z.groanT = 6 + Math.random() * 10;
          if (Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z) < 25) g.audio.groan();
        }
      }
      z.model.position.copy(z.pos);
    }
  }

  applySnap(m) {
    const g = this.g, t = g.train, p = g.player;
    this.snapN++;
    this.trSnap = { z: m.tr[0], speed: m.tr[1], at: g.time };
    t.speed = m.tr[1]; t.throttle = m.tr[2]; t.fuel = m.tr[3]; t.maxFuel = m.tr[4];
    if (!this.trInit) { this.trInit = true; t.z = m.tr[0]; }
    const ck = m.cargo.join(',');
    if (ck !== this.cargoKey) {
      this.cargoKey = ck;
      t.cargo = m.cargo.slice();
      updateCrates(t);
      if (g.panel) g.ui.refreshPanel();
    }
    g.cycleT = m.cy; g.day = m.day;
    if (p.driving && m.drv !== this.net.myId) { p.driving = false; g.ui.notify('You are no longer driving'); }
    // players
    const seen = new Set();
    for (const [id, name, color, s] of m.pl) {
      if (id === this.net.myId) continue;
      seen.add(id);
      let r = this.remotes.get(id);
      if (!r) r = this.makeRemote(id, name, color);
      this.setRemote(r, s);
    }
    for (const id of [...this.remotes.keys()]) if (!seen.has(id)) this.removeRemote(id);
    // zombies
    const zmap = g.zmap;
    for (const a of m.zb) {
      const [nid, ti, x, y, zz, rot, alive, atk, rd] = a;
      let z = zmap.get(nid);
      if (!z) {
        z = g.spawnZombie(ZTYPES[ti], x, rd ? t.z + zz : zz, { fromNet: true, nid });
        z.pos.y = y;
        z.model.rotation.y = rot;
        z.groanT = 2 + Math.random() * 8;
        if (!alive) { z.alive = false; z.deadT = 1; }
      }
      z.tx = x; z.ty = y; z.trd = rd; z.trel = zz; z.tz = rd ? t.z + zz : zz; z.trot = rot;
      if (z.alive && !alive) { z.alive = false; z.deadT = 0; }
      if (atk && z.atkAnim <= 0) z.atkAnim = 0.3;
      z.seen = this.snapN;
    }
    for (let i = g.zombies.length - 1; i >= 0; i--) {
      const z = g.zombies[i];
      if (z.seen !== this.snapN) { g.scene.remove(z.model); zmap.delete(z.nid); g.zombies.splice(i, 1); }
    }
  }

  // ---------------------------------------------------------------- messages
  onMsg(m, from) {
    const g = this.g;
    if (!g.running) return;
    if (this.isHost) this.hostMsg(m, from);
    else this.clientMsg(m);
  }

  hostMsg(m, from) {
    const g = this.g, t = g.train;
    const pl = this.net.players.get(from);
    switch (m.t) {
      case 'me': {
        if (!pl || !pl.inGame) return;
        let r = this.remotes.get(from);
        if (!r) r = this.makeRemote(from, pl.name, pl.color);
        this.setRemote(r, m.s);
        if (this.driver === from) {
          if (!r.drv) this.driver = null;
          else { t.throttle = Math.max(-0.4, Math.min(1, m.thr)); t.braking = !!m.brk; }
        }
        break;
      }
      case 'shot':
        g.tracer(new THREE.Vector3(...m.a), new THREE.Vector3(...m.b));
        if (g.player.pos.distanceTo(new THREE.Vector3(...m.a)) < 70) g.audio.shot(m.w);
        this.broadcast(m, from);
        break;
      case 'hit': {
        const z = g.zmap.get(m.id);
        if (!z || !z.alive) return;
        z.lastHitBy = from;
        g.damageZombie(z, m.dmg, !!m.head, null);
        if (!z.alive) this.sendTo(from, { t: 'kill' });
        break;
      }
      case 'pick': {
        const it = g.itemMap.get(m.id);
        if (!it) return;
        const grant = { t: 'grant', kind: 'item', id: it.id, special: it.special, amount: it.amount, ammo: it.ammo, weapon: it.weapon };
        g.removeItem(it);
        this.sendTo(from, grant);
        break;
      }
      case 'bag': {
        const z = g.zmap.get(m.id);
        if (!z || z.alive || z.bagged || !ITEMS['corpse_' + z.type]) return;
        z.bagged = true;
        this.sendTo(from, { t: 'grant', kind: 'item', id: 'corpse_' + z.type });
        break;
      }
      case 'drop': g.addItem(m.id, m.x, m.y, m.z, { rideTrain: !!m.ride }); break;
      case 'drive':
        if (m.on) {
          const ok = !this.driver && !g.player.driving;
          if (ok) this.driver = from;
          this.sendTo(from, { t: 'driveok', on: ok, who: g.player.driving ? this.net.name : (this.remotes.get(this.driver) || {}).name });
        } else if (this.driver === from) this.driver = null;
        break;
      case 'fuel': {
        t.fuel = Math.min(t.maxFuel, t.fuel + (m.amount || 0));
        if (m.cargo) g.burnCargoFuel();
        break;
      }
      case 'cargoPut': {
        const sz = (ITEMS[m.id] && ITEMS[m.id].size) || 1;
        if (!ITEMS[m.id]) return;
        if (g.cargoUsed() + sz > t.cargoCap) {
          this.sendTo(from, { t: 'grant', kind: 'item', id: m.id, back: true });
          this.sendTo(from, { t: 'note', text: 'Cargo hold is full', type: 'warn' });
        } else { t.cargo.push(m.id); updateCrates(t); }
        break;
      }
      case 'cargoTake': {
        const i = t.cargo.indexOf(m.id);
        if (i < 0) return;
        t.cargo.splice(i, 1);
        updateCrates(t);
        this.sendTo(from, { t: 'grant', kind: 'item', id: m.id, back: true });
        break;
      }
      case 'cargoSell': {
        const mult = Math.min(1.5, Math.max(0.5, m.mult || 1));
        let gain = 0, sold = 0, n = m.n || 1;
        for (let i = t.cargo.length - 1; i >= 0; i--) {
          const id = t.cargo[i], d = ITEMS[id];
          const match = m.valuables ? (d.cat === 'trinket' || d.cat === 'corpse') : id === m.id && n > 0;
          if (!match) continue;
          gain += Math.max(1, Math.round(d.value * g.diff.sell * mult));
          t.cargo.splice(i, 1); sold++; n--;
        }
        updateCrates(t);
        if (sold) this.sendTo(from, { t: 'cash', amount: gain, msg: `Sold ${sold} item${sold > 1 ? 's' : ''} from cargo` });
        if (g.panel) g.ui.refreshPanel();
        break;
      }
      case 'bye':
        this.removeRemote(from);
        if (pl) { pl.inGame = false; g.ui.notify(`${pl.name} left the ride`); }
        break;
    }
  }

  clientMsg(m) {
    const g = this.g, p = g.player;
    switch (m.t) {
      case 'snap': this.applySnap(m); break;
      case 'items': for (const a of m.list) this.addNetItem(a); break;
      case 'itemAdd': for (const a of m.list) this.addNetItem(a); break;
      case 'itemDel':
        for (const id of m.ids) { const it = g.itemMap.get(id); if (it) g.removeItem(it); }
        break;
      case 'grant':
        if (m.back) {
          if (!g.addToBackpack(m.id)) { const it = { id: m.id }; g.dropLocal(it.id); }
          g.ui.refreshPanel();
        } else g.applyPickup({ id: m.id, special: m.special, amount: m.amount, ammo: m.ammo, weapon: m.weapon });
        break;
      case 'kill': g.stats.kills++; break;
      case 'hurt': g.hurtPlayer(m.dmg, m.src); break;
      case 'shot':
        g.tracer(new THREE.Vector3(...m.a), new THREE.Vector3(...m.b));
        if (p.pos.distanceTo(new THREE.Vector3(...m.a)) < 70) g.audio.shot(m.w);
        break;
      case 'boom': g.boomFx(new THREE.Vector3(m.x, m.y, m.z)); break;
      case 'driveok':
        if (m.on) { p.driving = true; g.aiming = false; this.throttle = g.train.throttle; g.ui.notify('Driving: W/S throttle, Space brake. You can still shoot.', 'tip'); }
        else g.ui.notify(`${m.who || 'Someone'} is already driving`, 'warn');
        break;
      case 'cash': g.earn(m.amount, m.msg); g.ui.refreshPanel(); break;
      case 'note': g.ui.notify(m.text, m.type); break;
      case 'end': g.end(m.win || !!p.safe, m.win || p.safe ? 'The crew reached Haven Valley' : m.reason, true); break;
    }
  }
}
