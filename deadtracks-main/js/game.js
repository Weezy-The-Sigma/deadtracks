// ============================================================
// Dead Tracks — core game loop
// ============================================================
import * as THREE from 'three';
import {
  TRACK_LENGTH as TL, START_Z, DIFFICULTIES, CLASSES, TRAINS, WEAPONS, MAX_WEAPONS, AMMO, ITEMS, ZOMBIES,
  LANDMARKS, SUPPLIES,
} from './data.js';
import { makeHumanoid, makeTrain, makeWeaponMesh, makeItemMesh, updateCrates, sandTexture, box, sph } from './models.js';
import { World } from './world.js';
import { Multiplayer } from './multiplayer.js';

const GRAV = 26, P_R = 0.4, P_H = 2.2, JUMP = 9.5, WALK = 6.2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const AMMO_COLORS = { pistol: 0xc9a24a, rifle: 0x8a6a3a, shells: 0xb03a2a };

export class Game {
  constructor(canvas, ui, audio, save) {
    this.canvas = canvas; this.ui = ui; this.audio = audio; this.save = save;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 1000);
    this.scene = null;
    this.keys = {};
    this.mouseDown = false; this.aiming = false;
    this.running = false; this.paused = false; this.panel = null; this.locked = false;
    this.fwd = new THREE.Vector3(); this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3();
    this.bindInput();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.last = performance.now();
    requestAnimationFrame(t => this.loop(t));
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ input
  bindInput() {
    document.addEventListener('keydown', e => {
      if (!this.running) return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      this.keys[e.code] = true;
      if (!e.repeat) this.onKey(e.code);
    });
    document.addEventListener('keyup', e => { this.keys[e.code] = false; });
    window.addEventListener('blur', () => { this.keys = {}; this.mouseDown = false; });
    this.canvas.addEventListener('mousedown', e => {
      if (!this.running || this.paused || this.panel) return;
      this.audio.init();
      if (!this.locked) {
        this.lock();
        if (!this.freeMouse) return;
      }
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.aiming = true;
    });
    document.addEventListener('mouseup', e => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.aiming = false;
    });
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('mousemove', e => {
      if (!this.running || this.paused || this.panel) return;
      if (!this.locked && !this.freeMouse) return;
      const s = 0.0022 * (this.aiming ? 0.6 : 1) * this.ui.sens;
      this.player.yaw -= e.movementX * s;
      this.player.pitch = clamp(this.player.pitch - e.movementY * s, -1.25, 1.2);
    });
    document.addEventListener('wheel', e => {
      if (this.running && (this.locked || this.freeMouse) && !this.paused && !this.panel) this.cycleWeapon(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) { this.freeMouse = false; this.ui.showClickHint(false); }
      // only pause when the player actually left a working lock (pressed Esc)
      if (was && !this.locked && this.running && !this.ended && !this.panel && !this.paused) this.setPaused(true);
    });
    document.addEventListener('pointerlockerror', () => this.lockFailed());
  }

  lock() {
    if (this.locked) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => this.lockFailed());
    } catch (e) { this.lockFailed(); }
  }

  // The browser refused to lock the mouse (e.g. clicked too soon after Esc, or the
  // page is embedded somewhere that blocks it). Keep playing with a free cursor.
  lockFailed() {
    if (!this.running || this.paused || this.panel || this.locked) return;
    this.freeMouse = true;
    this.ui.showClickHint(true);
  }

  get isClient() { return !!this.mp && !this.mp.isHost; }
  get isHost() { return !!this.mp && this.mp.isHost; }

  setPaused(v) {
    this.paused = v;
    this.mouseDown = false; this.keys = {};
    this.ui.showPause(v);
    if (!v) this.lock();
  }

  onKey(code) {
    if (this.paused) return;
    if (code === 'Escape' && !this.panel && !this.locked) { this.setPaused(true); return; }
    if (this.panel) {
      if (code === 'Tab' || code === 'KeyE' || code === 'Escape') this.closePanel(code !== 'Escape');
      return;
    }
    if (code === 'KeyE') this.interact();
    else if (code === 'KeyR') this.reload();
    else if (code === 'KeyH') this.useBandage();
    else if (code === 'Tab') this.openPanel('inventory');
    else if (code === 'KeyT' && this.player.driving) this.audio.whistle();
    else if (code.startsWith('Digit')) {
      const n = parseInt(code.slice(5), 10) - 1;
      if (n >= 0 && n < this.player.weapons.length) this.selectWeapon(n);
    }
  }

  // ------------------------------------------------------------ setup
  start({ difficulty, cls, train, mode = 'solo', net = null, seed = null, cargoCap = null, maxFuel = null }) {
    if (this.mp) { this.mp.dispose(); this.mp = null; }
    this.mode = mode;
    this.diff = DIFFICULTIES[difficulty];
    this.cls = CLASSES.find(c => c.id === cls) || CLASSES[0];
    const tdef = TRAINS.find(t => t.id === train) || TRAINS[0];
    const m = this.mods = this.cls.mods;

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x9fc6e0, 60, 320);
    scene.background = new THREE.Color(0x9fc6e0);
    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x8a6a45, 0.9);
    scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1d6, 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 220 });
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);

    this.sandTex = sandTexture();
    this.sandTex.repeat.set(100, 100);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ map: this.sandTex }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    scene.add(this.ground);

    // sky bodies
    const starGeo = new THREE.BufferGeometry();
    const sp = [];
    for (let i = 0; i < 900; i++) {
      const u = Math.random() * Math.PI * 2, v = Math.random() * 0.48 * Math.PI;
      sp.push(Math.cos(u) * Math.cos(v) * 700, Math.sin(v) * 700 + 20, Math.sin(u) * Math.cos(v) * 700);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
    scene.add(this.stars);
    this.sunDisk = new THREE.Mesh(sph(24, 16), new THREE.MeshBasicMaterial({ color: 0xffe9b0, fog: false }));
    this.moonDisk = new THREE.Mesh(sph(16, 16), new THREE.MeshBasicMaterial({ color: 0xdfe6f0, fog: false }));
    scene.add(this.sunDisk, this.moonDisk);

    // lights that follow the player
    this.lantern = new THREE.PointLight(0xffc477, 0, 26, 1);
    this.muzzle = new THREE.PointLight(0xffc060, 0, 14, 1.5);
    scene.add(this.lantern, this.muzzle);

    // ---- train ----
    const up = mode === 'client' ? { engine: 0, boiler: 0, firebox: 0, cargo: 0 } : this.save.upg(tdef.id);
    const tm = makeTrain(tdef);
    scene.add(tm.group);
    const t = this.train = {
      def: tdef, model: tm, z: START_Z, dz: 0, speed: 0, throttle: 0, braking: false,
      maxSpeed: tdef.speed * (1 + 0.1 * up.engine) * (m.trainSpeed || 1),
      maxFuel: Math.round(tdef.tank * (1 + 0.2 * up.boiler)),
      burn: tdef.burn * (1 - 0.12 * up.firebox) * (m.fuelEff || 1) * this.diff.fuel,
      cargoCap: tdef.cargo + 4 * up.cargo, cargo: [],
      solids: tm.solids.map(s => ({ ...s, train: true })), chugT: 0, smokeT: 0, outWarned: false, hitCd: 0,
    };
    if (cargoCap) t.cargoCap = cargoCap;
    if (maxFuel) t.maxFuel = maxFuel;
    t.fuel = t.maxFuel * 0.55;
    this.updateTrainSolids();

    // ---- player ----
    const pm = makeHumanoid({ skin: 0xe0b48a, shirt: parseInt(this.cls.color.slice(1), 16), pants: 0x3a3226, hat: 'cowboy', hatColor: 0x5a3a1e });
    scene.add(pm);
    const p = this.player = {
      model: pm, parts: pm.userData.parts, pos: new THREE.Vector3(4.2, 0.6, START_Z - 6), vy: 0,
      yaw: 0, pitch: -0.05, grounded: true, rideTrain: false, floor: 0.6, floorTrain: false,
      maxHp: 100 + (m.maxHp || 0), hp: 100, stamina: 100, maxStamina: 100 * (m.stamina || 1),
      weapons: ['shovel', 'revolver'], cur: 1, mag: { revolver: 6 },
      ammo: { pistol: 18 + ((m.startAmmo && m.startAmmo.pistol) || 0), rifle: 0, shells: 0 },
      cash: this.diff.startCash, backpack: [], slots: 12 + (m.slots || 0),
      fireCd: 0, reloadT: 0, swingT: 0, recoil: 0, driving: false, walkPhase: 0, moveAmt: 0,
      weaponMesh: null, dead: false, hurtCd: 0, lastHurt: -99, safe: false, respawnT: 0,
    };
    p.hp = p.maxHp;
    if (m.startWeapon) { p.weapons.splice(1, 0, m.startWeapon); p.cur = 2; }
    for (let i = 0; i < 1 + (m.startBandages || 0); i++) p.backpack.push('bandage');
    this.equipWeapon();

    // ---- state ----
    this.zombies = []; this.items = []; this.wavers = [];
    this.itemMap = new Map(); this.zmap = new Map(); this.nextId = 1;
    this.cycleT = 0.06; this.day = 1; this.time = 0; this.spawnT = 22; this.maxZ = START_Z;
    this.stats = { kills: 0, earned: 0 };
    this.currentLandmark = null; this.ended = false; this.wasNight = false;
    this.interactTarget = null; this.hudT = 0; this.leftWarnT = 0;
    this.initFx();

    this.mp = mode === 'solo' ? null : new Multiplayer(this, net, mode);
    this.seed = seed ?? ((Math.random() * 1e9) | 0);
    this.world = new World(this, this.seed);
    this.world.update([START_Z]);
    this.world.settle(p, P_R, P_H);
    if (this.isHost) {
      for (const id of net.players.keys()) this.mp.sendStart(id, true);
      this.mp.addQ = [];
    }

    this.running = true; this.paused = false; this.panel = null; this.freeMouse = false;
    this.ui.startHud(this);
    this.ui.showClickHint(false);
    this.lock();
    this.audio.init();
    setTimeout(() => this.ui.banner('DUST JUNCTION', 'Reach Haven Valley — 6 km west'), 300);
    this.ui.notify('Walk to the train cab and press E at the lever to drive.', 'tip');
    this.ui.notify('Pick up coal and wood, then press E at the furnace to fuel up.', 'tip');
  }

  // ------------------------------------------------------------ main loop
  loop(now) {
    requestAnimationFrame(t => this.loop(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = Math.min(dt, 0.05);
    // in multiplayer the world keeps running while your pause menu is open
    if (this.running && (!this.paused || this.mp)) this.update(dt);
    if (this.scene) this.renderer.render(this.scene, this.camera);
  }

  update(dt) {
    this.time += dt;
    this.updateCycle(dt);
    if (this.isClient) this.mp.clientTrain(dt); else this.updateTrain(dt);
    this.trainVisuals(dt);
    this.updatePlayer(dt);
    this.updateRespawn(dt);
    this.world.update(this.mp ? [this.player.pos.z, this.train.z, ...this.mp.focusZs()] : [this.player.pos.z, this.train.z]);
    if (this.isClient) this.mp.clientZombies(dt);
    else { this.updateSpawns(dt); this.updateZombies(dt); }
    this.updateCombat(dt);
    this.updateItems(dt);
    this.updateFx(dt);
    this.updateCamera(dt);
    this.updatePlayerModel(dt);
    this.updateSky();
    this.interactTarget = this.findInteract();
    this.ui.setPrompt(this.promptText(this.interactTarget));
    this.checkProgress(dt);
    if (this.mp) this.mp.update(dt);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.08; this.ui.updateHud(this); }
  }

  // ------------------------------------------------------------ day / night
  get hours() { return (6 + this.cycleT * 24) % 24; }
  get isNight() { const h = this.hours; return h >= 19.5 || h < 5; }

  updateCycle(dt) {
    if (!this.isClient) {
      this.cycleT += dt / this.diff.cycle;
      if (this.cycleT >= 1) { this.cycleT -= 1; this.day++; }
    }
    const night = this.isNight;
    if (night !== this.wasNight) {
      this.wasNight = night;
      if (night) { this.ui.notify('Night falls... the dead grow restless.', 'warn'); this.audio.groan(); }
      else this.ui.notify(`Dawn breaks. Day ${this.day}.`, 'good');
    }
  }

  updateSky() {
    const p = this.player.pos;
    const ang = ((this.hours - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(ang);
    const day = THREE.MathUtils.smoothstep(elev, -0.18, 0.22);
    const dusk = clamp(1 - Math.abs(elev) * 3.2, 0, 1);
    this.dayF = day;
    const sky = this._sky || (this._sky = new THREE.Color());
    sky.setHex(0x0a0f1e).lerp(this._c1 || (this._c1 = new THREE.Color(0x9fc6e0)), day);
    sky.lerp(this._c2 || (this._c2 = new THREE.Color(0xe0864a)), dusk * 0.55);
    this.scene.background.copy(sky);
    this.scene.fog.color.copy(sky);
    const nv = this.mods.nightVision;
    this.scene.fog.near = lerp(nv ? 30 : 12, 60, day);
    this.scene.fog.far = lerp(nv ? 190 : 95, 330, day);
    this.sun.intensity = 2.1 * day;
    this.sun.color.setHex(0xfff1d6).lerp(this._c3 || (this._c3 = new THREE.Color(0xff9a50)), dusk * 0.7);
    this.hemi.intensity = 0.28 + 0.7 * day + (nv ? 0.25 * (1 - day) : 0);
    this.hemi.color.setHex(day > 0.3 ? 0xdfefff : 0x6a7aa8);
    const sx = Math.cos(ang), sy = Math.sin(ang);
    const sunDir = this.tmp.set(sx * 0.6, Math.max(0.15, sy), 0.45).normalize();
    this.sun.position.set(p.x + sunDir.x * 80, p.y + sunDir.y * 80, p.z + sunDir.z * 80);
    this.sun.target.position.copy(p);
    this.sunDisk.position.set(p.x + sx * 520, sy * 520, p.z + 230);
    this.moonDisk.position.set(p.x - sx * 520, -sy * 520, p.z + 230);
    this.sunDisk.visible = sy > -0.1; this.moonDisk.visible = sy < 0.1;
    this.stars.position.set(p.x, 0, p.z);
    this.stars.material.opacity = clamp(1 - day * 1.5, 0, 1);
    this.lantern.intensity = (1 - day) * 3.2;
    this.lantern.position.set(p.x, p.y + 2.8, p.z);
    this.train.model.headlight.intensity = (1 - day) * 60 + 4;
    // ground follows player in 16 m steps (one texture tile) so it never "swims"
    this.ground.position.set(Math.round(p.x / 16) * 16, 0, Math.round(p.z / 16) * 16);
  }

  // ------------------------------------------------------------ train
  updateTrainSolids() {
    const t = this.train, loc = t.model.solids;
    for (let i = 0; i < loc.length; i++) {
      t.solids[i].minZ = loc[i].minZ + t.z;
      t.solids[i].maxZ = loc[i].maxZ + t.z;
    }
  }

  trainPoint(name) {
    const pt = this.train.model.points[name];
    return this.tmp2.set(pt.x, pt.y, pt.z + this.train.z);
  }

  updateTrain(dt) {
    const t = this.train, p = this.player;
    const target = t.fuel > 0 ? t.throttle * t.maxSpeed : 0;
    const accel = t.braking ? 7 : Math.abs(target) < Math.abs(t.speed) ? 2.4 : 1.5;
    t.speed += clamp(target - t.speed, -accel * dt, accel * dt);
    if (t.fuel > 0 && Math.abs(t.throttle) > 0.01) {
      t.fuel = Math.max(0, t.fuel - Math.abs(t.throttle) * t.burn * dt);
      if (t.fuel <= 0) { this.ui.notify('The train is out of fuel!', 'warn'); this.audio.click(); }
    }
    if (t.fuel < t.maxFuel * 0.15 && t.fuel > 0 && !t.lowWarned) { t.lowWarned = true; this.ui.notify('Fuel running low — find coal!', 'warn'); }
    if (t.fuel > t.maxFuel * 0.25) t.lowWarned = false;
    let nz = t.z + t.speed * dt;
    const maxZ = TL - t.model.front - 0.1, minZ = -60 - t.model.back + 0.2;
    if (nz > maxZ) { nz = maxZ; t.speed = 0; t.throttle = Math.min(t.throttle, 0); }
    if (nz < minZ) { nz = minZ; t.speed = 0; t.throttle = Math.max(t.throttle, 0); }
    t.dz = nz - t.z;
    t.z = nz;
    const spd = Math.abs(t.speed);
    // run-over zones at both ends
    t.hitCd -= dt;
    if (spd > 2.5) {
      const frontZ = t.speed > 0 ? t.z + t.model.front : t.z + t.model.back;
      const z0 = t.speed > 0 ? frontZ - 1.2 : frontZ - 0.6, z1 = t.speed > 0 ? frontZ + 0.6 : frontZ + 1.2;
      for (const zb of this.zombies) {
        if (!zb.alive || zb.rideTrain) continue;
        if (Math.abs(zb.pos.x) < 1.9 && zb.pos.y < 1 && zb.pos.z > z0 && zb.pos.z < z1) {
          this.damageZombie(zb, spd * 9 * t.def.plow, false, null);
          zb.pos.x = (zb.pos.x >= 0 ? 1 : -1) * 2.6;
          this.audio.hit();
        }
      }
      if (!p.rideTrain && !p.driving && Math.abs(p.pos.x) < 1.9 && p.pos.y < 1 && p.pos.z > z0 && p.pos.z < z1 && t.hitCd <= 0) {
        t.hitCd = 1;
        this.hurtPlayer(spd * 3, 'train');
        p.pos.x = (p.pos.x >= 0 ? 1 : -1) * 2.6;
        this.ui.notify('You were hit by your own train!', 'warn');
      }
      if (this.mp) {
        for (const r of this.mp.remotes.values()) {
          if (r.rd || r.dead || r.safe || (r.hitCd || 0) > this.time) continue;
          if (Math.abs(r.pos.x) < 1.9 && r.pos.y < 1 && r.pos.z > z0 && r.pos.z < z1) {
            r.hitCd = this.time + 1;
            this.mp.sendTo(r.id, { t: 'hurt', dmg: spd * 3, src: 'train' });
          }
        }
      }
    }
  }

  // visuals shared by host/solo (simulated) and client (mirrored) trains
  trainVisuals(dt) {
    const t = this.train, p = this.player;
    t.model.group.position.z = t.z;
    this.updateTrainSolids();
    for (const w of t.model.wheels) w.o.rotation.x += t.dz / w.r;
    t.model.lever.rotation.x = -t.throttle * 0.9;
    t.model.furnaceMat.emissiveIntensity = t.fuel > 0 ? 0.4 + Math.abs(t.throttle) * 1.2 + Math.sin(this.time * 9) * 0.1 : 0.05;
    const spd = Math.abs(t.speed);
    t.smokeT -= dt;
    if (t.fuel > 0 && t.smokeT <= 0 && (Math.abs(t.throttle) > 0.02 || spd > 0.5)) {
      t.smokeT = clamp(0.35 - spd * 0.015, 0.08, 0.35);
      this.puff(t.z + t.model.smoke.z);
    }
    if (spd > 0.3 && Math.abs(p.pos.z - t.z) < 70) {
      t.chugT -= dt;
      if (t.chugT <= 0) { t.chugT = clamp(1.6 / (spd * 0.3 + 0.5), 0.12, 1.2); this.audio.chug(clamp(spd / 14, 0.3, 1)); }
    }
  }

  updateRespawn(dt) {
    const p = this.player;
    if (!p.dead || !this.mp || this.ended) return;
    p.respawnT -= dt;
    if (p.respawnT > 0) return;
    const c = this.train.model.points.cargo;
    p.dead = false; p.hp = p.maxHp; p.vy = 0;
    p.pos.set(c.x, c.y, this.train.z + c.z);
    p.rideTrain = true;
    p.model.rotation.x = 0;
    this.ui.notify('You are back on the train', 'good');
  }

  // ------------------------------------------------------------ player
  overTrain(pos) {
    const t = this.train;
    return Math.abs(pos.x) < 1.9 && pos.z < t.z + t.model.front + 0.3 && pos.z > t.z + t.model.back - 0.3;
  }

  updatePlayer(dt) {
    const p = this.player, t = this.train, k = this.keys;
    if (p.dead) return;
    if (p.driving) {
      // clients steer their own copy of the throttle and send it to the host
      const ctl = this.isClient ? this.mp : t;
      if (k.KeyW || k.ArrowUp) ctl.throttle = Math.min(1, ctl.throttle + dt * 0.55);
      if (k.KeyS || k.ArrowDown) ctl.throttle = Math.max(-0.4, ctl.throttle - dt * 0.7);
      const brake = !!k.Space;
      if (this.isClient) this.mp.brake = brake; else t.braking = brake;
      if (brake) ctl.throttle = lerp(ctl.throttle, 0, Math.min(1, dt * 4));
      const d = t.model.points.drive;
      p.pos.set(d.x, d.y, t.z + d.z);
      p.vy = 0; p.grounded = true; p.rideTrain = true; p.moveAmt = 0;
      p.stamina = Math.min(p.maxStamina, p.stamina + dt * 20);
      return;
    }
    if (!this.mp || (!this.isClient && !this.mp.driver)) t.braking = false;
    if (this.isClient) this.mp.brake = false;
    if (p.rideTrain && t.dz !== 0) p.pos.z += t.dz;
    if (this.world.resolve(p, P_R, P_H) && Math.abs(t.speed) > 4) this.hurtPlayer(Math.abs(t.speed) * 1.5, 'train');

    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    let mx = 0, mz = 0;
    if (k.KeyW) { mx += fx; mz += fz; }
    if (k.KeyS) { mx -= fx; mz -= fz; }
    if (k.KeyA) { mx += fz; mz -= fx; }
    if (k.KeyD) { mx -= fz; mz += fx; }
    const len = Math.hypot(mx, mz);
    let speed = WALK * (this.mods.speed || 1);
    const sprinting = (k.ShiftLeft || k.ShiftRight) && len > 0 && p.stamina > 1 && !this.aiming;
    if (sprinting) { speed *= 1.55; p.stamina = Math.max(0, p.stamina - dt * 22); }
    else p.stamina = Math.min(p.maxStamina, p.stamina + dt * 16);
    if (this.aiming) speed *= 0.6;
    if (len > 0) {
      mx /= len; mz /= len;
      this.world.move(p, mx * speed * dt, mz * speed * dt, P_R, P_H);
      p.walkPhase += dt * speed * 1.6;
      p.moveAmt = Math.min(1, p.moveAmt + dt * 6);
    } else {
      this.world.settle(p, P_R, P_H);
      p.moveAmt = Math.max(0, p.moveAmt - dt * 6);
    }
    if (k.Space && p.grounded) { p.vy = JUMP; p.grounded = false; }
    this.physY(p, dt);
    // fell off the edge of the map
    p.pos.x = clamp(p.pos.x, -380, 380);
  }

  physY(e, dt) {
    e.vy -= GRAV * dt;
    e.pos.y += e.vy * dt;
    if (e.pos.y <= e.floor) {
      e.pos.y = e.floor; e.vy = 0; e.grounded = true; e.rideTrain = e.floorTrain;
    } else {
      e.grounded = false;
      if (e.rideTrain && !this.overTrain(e.pos)) e.rideTrain = false;
    }
  }

  updatePlayerModel(dt) {
    const p = this.player, P = p.parts, m = p.model;
    m.position.copy(p.pos);
    m.rotation.y = p.yaw;
    const sw = Math.sin(p.walkPhase) * 0.75 * p.moveAmt;
    P.legL.rotation.x = sw; P.legR.rotation.x = -sw;
    P.body.position.y = Math.abs(Math.cos(p.walkPhase)) * 0.06 * p.moveAmt;
    P.head.rotation.x = -p.pitch * 0.5;
    const w = WEAPONS[p.weapons[p.cur]];
    p.recoil = Math.max(0, p.recoil - dt * 4);
    if (p.driving) {
      P.armR.rotation.set(-0.9 - this.train.throttle * 0.6, 0, 0);
      P.armL.rotation.set(-0.3, 0, 0);
      if (w.type === 'gun') { P.armL.rotation.set(-Math.PI / 2 - p.pitch, 0, 0); }
    } else if (w.type === 'gun') {
      const reloading = p.reloadT > 0;
      P.armR.rotation.set(reloading ? -0.7 : -Math.PI / 2 - p.pitch - p.recoil, 0, 0);
      P.armL.rotation.set(reloading ? -1.0 : -Math.PI / 2 - p.pitch + 0.15 - p.recoil, 0.45, 0);
    } else {
      let a = -0.55;
      if (p.swingT > 0) {
        const pr = 1 - p.swingT / 0.32;
        a = pr < 0.35 ? lerp(-0.55, -2.8, pr / 0.35) : lerp(-2.8, -0.2, (pr - 0.35) / 0.65);
      }
      P.armR.rotation.set(a, 0, 0);
      P.armL.rotation.set(-sw * 0.6, 0, 0);
    }
    m.visible = !(this.aiming && this.camDist < 1.2);
  }

  updateCamera(dt) {
    const p = this.player;
    const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    const fwd = this.fwd.set(sy * cp, sp, cy * cp);
    const head = this.tmp.set(p.pos.x, p.pos.y + 2.4, p.pos.z);
    const dist = this.aiming ? 2.3 : 4.4, side = this.aiming ? 0.95 : 0.8;
    const dx = -fwd.x * dist + -cy * side, dy = -fwd.y * dist + 0.35, dz = -fwd.z * dist + sy * side;
    const L = Math.hypot(dx, dy, dz);
    const dir = this.tmp2.set(dx / L, dy / L, dz / L);
    let d = L;
    const hit = this.world.raycast(head, dir, L);
    if (hit >= 0) d = Math.max(0.3, hit - 0.25);
    this.camDist = d;
    this.camera.position.set(head.x + dir.x * d, Math.max(0.3, head.y + dir.y * d), head.z + dir.z * d);
    this.camera.lookAt(this.camera.position.x + fwd.x, this.camera.position.y + fwd.y, this.camera.position.z + fwd.z);
    const fov = this.aiming ? 52 : 72;
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov = lerp(this.camera.fov, fov, Math.min(1, dt * 12));
      this.camera.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------ weapons
  get weaponId() { return this.player.weapons[this.player.cur]; }

  equipWeapon() {
    const p = this.player;
    if (p.weaponMesh) p.parts.armR.remove(p.weaponMesh);
    const id = this.weaponId;
    const wm = makeWeaponMesh(id);
    wm.position.set(0, -0.85, 0);
    if (WEAPONS[id].type === 'melee') wm.rotation.x = -1.3;
    p.parts.armR.add(wm);
    p.weaponMesh = wm;
    p.reloadT = 0;
  }

  selectWeapon(n) {
    if (n === this.player.cur) return;
    this.player.cur = n;
    this.equipWeapon();
    this.audio.click();
  }

  cycleWeapon(d) {
    const n = this.player.weapons.length;
    this.selectWeapon((this.player.cur + d + n) % n);
  }

  reload() {
    const p = this.player, id = this.weaponId, w = WEAPONS[id];
    if (w.type !== 'gun' || p.reloadT > 0) return;
    if ((p.mag[id] || 0) >= w.mag) return;
    if (p.ammo[w.ammo] <= 0) { this.ui.notify(`Out of ${AMMO[w.ammo].name} — buy more at a Gunsmith`, 'warn'); return; }
    p.reloadT = w.reload * (this.mods.reload || 1);
    p.reloadId = id;
    this.audio.reload();
  }

  updateCombat(dt) {
    const p = this.player;
    p.fireCd -= dt; p.swingT = Math.max(0, p.swingT - dt);
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        const id = p.reloadId, w = WEAPONS[id];
        const need = w.mag - (p.mag[id] || 0), take = Math.min(need, p.ammo[w.ammo]);
        p.mag[id] = (p.mag[id] || 0) + take;
        p.ammo[w.ammo] -= take;
      }
    }
    if (this.mouseDown && (this.locked || this.freeMouse) && !this.panel && !p.dead) this.fire();
    if (this.mods.regen && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + this.mods.regen * dt);
    this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 120);
  }

  fire() {
    const p = this.player, id = this.weaponId, w = WEAPONS[id];
    if (p.fireCd > 0 || p.reloadT > 0) return;
    p.fireCd = w.rate;
    if (w.type === 'melee') {
      p.swingT = 0.32;
      this.audio.swing();
      setTimeout(() => this.meleeHit(w), 110);
      return;
    }
    if ((p.mag[id] || 0) <= 0) { this.audio.click(); this.reload(); return; }
    p.mag[id]--;
    p.recoil = 0.25;
    this.audio.shot(id);
    const origin = this.camera.position;
    const muzzle = this.tmp.set(p.pos.x + -Math.cos(p.yaw) * 0.75 + this.fwd.x * 1.2, p.pos.y + 1.95 + this.fwd.y * 1.2, p.pos.z + Math.sin(p.yaw) * 0.75 + this.fwd.z * 1.2).clone();
    this.muzzle.position.copy(muzzle);
    this.muzzle.intensity = 6;
    this.spawnParticles(muzzle, 3, 0xffd27a, 2, 0.08, 0, 0.12);
    const pellets = w.pellets || 1;
    const minT = this.camDist * 0.7;
    let anyHit = false, headHit = false;
    for (let i = 0; i < pellets; i++) {
      const spread = w.spread * (this.aiming ? 0.4 : 1);
      const dir = new THREE.Vector3(this.fwd.x + (Math.random() - 0.5) * spread * 2, this.fwd.y + (Math.random() - 0.5) * spread * 2, this.fwd.z + (Math.random() - 0.5) * spread * 2).normalize();
      const range = 170;
      let wallT = this.world.raycast(origin, dir, range);
      if (wallT < 0) wallT = range;
      let best = null, bestT = wallT, bestHead = false;
      for (const z of this.zombies) {
        if (!z.alive) continue;
        const dx = z.pos.x - origin.x, dz = z.pos.z - origin.z;
        if (dx * dx + dz * dz > range * range) continue;
        const s = z.def.scale;
        const hits = [[2.22, 0.38, true], [1.45, 0.58, false], [0.6, 0.45, false]];
        for (const [hy, hr, isHead] of hits) {
          const tt = raySphere(origin, dir, z.pos.x, z.pos.y + hy * s, z.pos.z, hr * s);
          if (tt > minT && tt < bestT) { bestT = tt; best = z; bestHead = isHead; }
        }
      }
      const end = origin.clone().addScaledVector(dir, bestT);
      this.tracer(muzzle, end);
      if (i === 0 && this.mp) {
        const msg = { t: 'shot', w: id, a: muzzle.toArray().map(v => +v.toFixed(2)), b: end.toArray().map(v => +v.toFixed(2)) };
        if (this.isClient) this.mp.send(msg); else this.mp.broadcast(msg);
      }
      if (best) {
        const dmg = w.dmg * (this.mods.gunDmg || 1) * (bestHead ? 2 : 1);
        this.hitZombie(best, dmg, bestHead, dir);
        this.spawnParticles(end, 6, 0x7a0f0f, 3, 0.5, 14, 0.12);
        anyHit = true; headHit = headHit || bestHead;
      } else if (bestT < range) {
        this.spawnParticles(end, 4, 0xb89a6a, 2.5, 0.4, 10, 0.1);
      }
    }
    if (anyHit) this.ui.hitmarker(headHit);
    // gunfire attracts the dead
    for (const z of this.zombies) if (z.alive && !z.aggro && z.pos.distanceToSquared(p.pos) < 50 * 50) z.aggro = true;
  }

  meleeHit(w) {
    const p = this.player;
    if (p.dead || !this.running) return;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    let hit = false;
    for (const z of this.zombies) {
      if (!z.alive) continue;
      const dx = z.pos.x - p.pos.x, dz = z.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > w.range + z.r || Math.abs(z.pos.y - p.pos.y) > 2) continue;
      if (d > 0.5 && (dx * fx + dz * fz) / d < 0.45) continue;
      this.hitZombie(z, w.dmg * (this.mods.meleeDmg || 1), false, null);
      if (z.alive && !this.isClient) { z.pos.x += (dx / (d || 1)) * 0.7; z.pos.z += (dz / (d || 1)) * 0.7; }
      this.spawnParticles(this.tmp.set(z.pos.x, z.pos.y + 1.5 * z.def.scale, z.pos.z), 6, 0x7a0f0f, 3, 0.5, 14, 0.12);
      hit = true;
    }
    if (hit) { this.audio.hit(); this.ui.hitmarker(false); }
  }

  useBandage() {
    const p = this.player;
    const i = p.backpack.indexOf('bandage');
    if (i < 0) { this.ui.notify('No bandages — buy some at a Trading Post', 'warn'); return; }
    if (p.hp >= p.maxHp) { this.ui.notify('Already at full health'); return; }
    p.backpack.splice(i, 1);
    const heal = ITEMS.bandage.heal * (this.mods.bandage || 1);
    p.hp = Math.min(p.maxHp, p.hp + heal);
    this.ui.notify(`Bandaged up (+${heal} HP)`, 'good');
    this.audio.pickup();
    this.ui.refreshPanel();
  }

  hurtPlayer(dmg, src) {
    const p = this.player;
    if (p.dead || this.ended || p.safe) return;
    if (this.isNight && this.mods.nightArmor) dmg *= this.mods.nightArmor;
    p.hp -= dmg;
    p.lastHurt = this.time;
    this.ui.flashDamage(dmg);
    this.audio.hurt();
    if (p.hp <= 0) {
      p.hp = 0; p.dead = true;
      p.model.rotation.x = -Math.PI / 2;
      if (this.mp) {
        // co-op: respawn on the train instead of ending the run
        if (p.driving) { p.driving = false; if (this.isClient) this.mp.send({ t: 'drive', on: false }); }
        const lost = Math.floor(p.cash / 2);
        p.cash -= lost;
        p.respawnT = 8;
        this.ui.notify(`You died${lost ? ` and dropped $${lost}` : ''}. Respawning on the train in 8s…`, 'warn');
        return;
      }
      this.end(false, src === 'train' ? 'Flattened by a train' : 'Eaten by the dead');
    }
  }

  // your own shots / swings: the host applies damage, clients ask the host
  hitZombie(z, dmg, head, dir) {
    if (this.isClient) { this.mp.send({ t: 'hit', id: z.nid, dmg, head: head ? 1 : 0 }); return; }
    z.lastHitBy = 'host';
    this.damageZombie(z, dmg, head, dir);
  }

  // ------------------------------------------------------------ zombies
  spawnZombie(type, x, z, opts = {}) {
    if (this.isClient && !opts.fromNet) return null; // clients only mirror the host's zombies
    const def = ZOMBIES[type];
    const model = makeHumanoid({ skin: def.skin, shirt: def.shirt, pants: def.pants, scale: def.scale, eyes: def.eyes, belly: def.belly });
    const parts = model.userData.parts;
    parts.armL.rotation.x = parts.armR.rotation.x = -1.35;
    this.scene.add(model);
    const prog = clamp(z / TL, 0, 1);
    const hp = def.hp * this.diff.zHp * (1 + prog * 0.6);
    const zb = {
      type, def, model, parts, pos: new THREE.Vector3(x, 0, z), vy: 0, hp, maxHp: hp,
      alive: true, aggro: !opts.idle, placed: !!opts.placed, atkCd: 0, phase: Math.random() * 10,
      wanderDir: Math.random() * Math.PI * 2, wanderT: 0, wanderIdle: false,
      r: 0.42 * def.scale, h: 2.2 * def.scale, deadT: 0, grounded: true, rideTrain: false,
      floor: 0, floorTrain: false, sideT: 0, sideDir: 1, groanT: 3 + Math.random() * 8, atkAnim: 0,
      nid: opts.nid ?? this.nextId++, tx: x, ty: 0, tz: z, trot: 0, trd: 0, trel: 0,
    };
    model.position.copy(zb.pos);
    this.zombies.push(zb);
    this.zmap.set(zb.nid, zb);
    return zb;
  }

  updateSpawns(dt) {
    // spawn around a random living crew member
    const tg = this.mp ? this.mp.targets().filter(c => c.ok) : [{ pos: this.player.pos, ok: !this.player.dead }];
    const p = { pos: (tg[(Math.random() * tg.length) | 0] || {}).pos };
    if (!tg.length || p.pos.z > TL - 100) return;
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    const night = this.isNight;
    this.spawnT = ((night ? 1.7 : 4.2) / this.diff.spawn) * (0.6 + Math.random() * 0.8);
    let roaming = 0;
    for (const z of this.zombies) if (z.alive && !z.placed) roaming++;
    const cap = Math.round(this.diff.maxZ * (night ? 1.5 : 1) * (1 + 0.5 * (tg.length - 1)));
    if (roaming >= cap) return;
    const prog = clamp(p.pos.z / TL, 0, 1);
    const table = [['shambler', 10], ['runner', 2 + 6 * prog], ['brute', 0.25 + 3 * prog], ['bloater', 0.8 + 2 * prog]];
    if (night) table.push(['howler', 2 + 5 * prog]);
    const n = night ? 1 + ((Math.random() * 2) | 0) : 1;
    const a = Math.random() * Math.PI * 2, d = 45 + Math.random() * 25;
    for (let i = 0; i < n; i++) {
      const x = p.pos.x + Math.sin(a) * d + (Math.random() - 0.5) * 5;
      const z = p.pos.z + Math.cos(a) * d + (Math.random() - 0.5) * 5;
      if (Math.abs(x) < 2.5) continue;
      if (this.world.query(x, z, 0, 0.5, 2.2).blocked) continue;
      let total = 0; for (const [, w] of table) total += w;
      let r = Math.random() * total, type = 'shambler';
      for (const [id, w] of table) { r -= w; if (r <= 0) { type = id; break; } }
      this.spawnZombie(type, x, z, {});
    }
  }

  updateZombies(dt) {
    const p = this.player, t = this.train, night = this.isNight;
    const zs = this.zombies;
    const tg = this.mp ? this.mp.targets() : null;
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i];
      // chase the nearest living player (yourself, or a co-op friend)
      let tp = p.pos, tid = 'host', tok = !p.dead && !p.safe;
      if (tg) {
        let bd = Infinity, any = Infinity;
        for (const c of tg) {
          const d = (c.pos.x - z.pos.x) ** 2 + (c.pos.z - z.pos.z) ** 2;
          if (d < any) { any = d; if (!c.ok && bd === Infinity) tp = c.pos; }
          if (c.ok && d < bd) { bd = d; tp = c.pos; tid = c.id; }
        }
        tok = bd < Infinity;
      }
      const dx = tp.x - z.pos.x, dzz = tp.z - z.pos.z;
      const dist = Math.hypot(dx, dzz);
      if (!z.alive) {
        z.deadT += dt;
        const k = Math.min(1, z.deadT / 0.45);
        z.parts.body.rotation.x = -k * Math.PI / 2;
        z.parts.body.position.y = k * 0.3;
        if (z.rideTrain) {
          z.pos.z += t.dz;
          if (!this.overTrain(z.pos)) z.rideTrain = false;
        }
        z.model.position.copy(z.pos);
        if (z.deadT > 150 || dist > 260 || z.bagged) { this.scene.remove(z.model); this.zmap.delete(z.nid); zs.splice(i, 1); }
        continue;
      }
      if (dist > 170) {
        if (!z.placed && dist > 210) { this.scene.remove(z.model); this.zmap.delete(z.nid); zs.splice(i, 1); }
        continue;
      }
      z.atkCd -= dt; z.groanT -= dt; z.atkAnim = Math.max(0, z.atkAnim - dt);
      if (!z.aggro && dist < (night ? 55 : 30)) z.aggro = true;
      let mx = 0, mz = 0, spd = 0;
      if (z.aggro && tok) {
        mx = dx / (dist || 1); mz = dzz / (dist || 1);
        spd = z.def.speed * (night ? 1.12 : 1) * this.diff.zSpeed;
      } else {
        z.wanderT -= dt;
        if (z.wanderT <= 0) { z.wanderDir = Math.random() * Math.PI * 2; z.wanderT = 2 + Math.random() * 4; z.wanderIdle = Math.random() < 0.45; }
        if (!z.wanderIdle) { mx = Math.sin(z.wanderDir); mz = Math.cos(z.wanderDir); spd = z.def.speed * 0.3; }
      }
      if (z.sideT > 0) {
        z.sideT -= dt;
        const sx = -mz * z.sideDir, sz = mx * z.sideDir;
        mx = mx * 0.25 + sx; mz = mz * 0.25 + sz;
      }
      // separation
      for (const o of zs) {
        if (o === z || !o.alive) continue;
        const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z;
        const d2 = ox * ox + oz * oz, rr = (z.r + o.r) * 1.1;
        if (d2 < rr * rr && d2 > 1e-5) { const d = Math.sqrt(d2); mx += (ox / d) * 0.9; mz += (oz / d) * 0.9; }
      }
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      if (z.rideTrain && t.dz !== 0) z.pos.z += t.dz;
      this.world.resolve(z, z.r, z.h);
      const close = z.aggro && dist < 1.25 * z.def.scale && Math.abs(tp.y - z.pos.y) < 1.5;
      if (!close && spd > 0) {
        const blocked = this.world.move(z, mx * spd * dt, mz * spd * dt, z.r, z.h);
        if (blocked && z.sideT <= 0) { z.sideT = 0.7 + Math.random() * 0.6; z.sideDir = Math.random() < 0.5 ? -1 : 1; }
        z.phase += dt * spd * 1.5;
      } else this.world.settle(z, z.r, z.h);
      this.physY(z, dt);
      // face & animate
      const fx = z.aggro ? dx : mx, fz = z.aggro ? dzz : mz;
      if (fx || fz) {
        const target = Math.atan2(fx, fz);
        let diff = target - z.model.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        z.model.rotation.y += diff * Math.min(1, dt * 8);
      }
      const sw = Math.sin(z.phase) * (spd > 0 ? 0.7 : 0);
      z.parts.legL.rotation.x = sw; z.parts.legR.rotation.x = -sw;
      const armA = z.atkAnim > 0 ? -1.35 - Math.sin((z.atkAnim / 0.3) * Math.PI) * 0.9 : -1.35 + Math.sin(z.phase * 0.5) * 0.12;
      z.parts.armL.rotation.x = armA; z.parts.armR.rotation.x = armA;
      z.model.position.copy(z.pos);
      // attack
      if (z.aggro && tok && dist < 1.8 * z.def.scale && Math.abs(tp.y - z.pos.y) < 1.8) {
        if (z.def.explode) { this.killZombie(z); continue; }
        if (z.atkCd <= 0) {
          z.atkCd = 1.15; z.atkAnim = 0.3;
          const dmg = z.def.dmg * this.diff.zDmg;
          if (tid === 'host') this.hurtPlayer(dmg, 'zombie');
          else this.mp.sendTo(tid, { t: 'hurt', dmg, src: 'zombie' });
        }
      }
      if (z.aggro && z.groanT <= 0 && dist < 30) { z.groanT = 5 + Math.random() * 9; this.audio.groan(); }
    }
  }

  damageZombie(z, dmg, head, dir) {
    if (!z.alive) return;
    z.hp -= dmg;
    z.aggro = true;
    if (dir) { z.pos.x += dir.x * 0.15; z.pos.z += dir.z * 0.15; }
    if (z.hp <= 0) this.killZombie(z, head);
  }

  killZombie(z) {
    if (!z.alive) return;
    z.alive = false;
    z.deadT = 0;
    if (!z.lastHitBy || z.lastHitBy === 'host') this.stats.kills++;
    if (z.def.explode) {
      this.explode(z.pos, z.def.explode);
      this.scene.remove(z.model);
      z.bagged = true;
      return;
    }
    const r = Math.random();
    if (r < 0.1) this.addItem(null, z.pos.x + 0.6, z.pos.y, z.pos.z, { special: 'cash', amount: 4 + ((Math.random() * 12) | 0) });
    else if (r < 0.17) this.addItem(null, z.pos.x + 0.6, z.pos.y, z.pos.z, { special: 'ammo', ammo: Math.random() < 0.6 ? 'pistol' : Math.random() < 0.5 ? 'rifle' : 'shells' });
  }

  explode(pos, dmg) {
    const c = pos.clone().setY(pos.y + 1.2);
    this.spawnParticles(c, 24, 0x9cb33a, 8, 0.8, 12, 0.22);
    this.spawnParticles(c, 14, 0xff9a3a, 6, 0.4, 4, 0.25);
    this.audio.boom();
    const R = 4.5;
    for (const z of this.zombies) {
      if (!z.alive) continue;
      const d = z.pos.distanceTo(pos);
      if (d < R) this.damageZombie(z, 70 * (1 - d / R) + 20, false, null);
    }
    const pd = this.player.pos.distanceTo(pos);
    if (pd < R) this.hurtPlayer((dmg * (1 - pd / R) + 8) * this.diff.zDmg, 'boom');
    if (this.mp) {
      this.mp.broadcast({ t: 'boom', x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2) });
      for (const r of this.mp.remotes.values()) {
        const d = r.pos.distanceTo(pos);
        if (d < R && !r.dead && !r.safe) this.mp.sendTo(r.id, { t: 'hurt', dmg: (dmg * (1 - d / R) + 8) * this.diff.zDmg, src: 'boom' });
      }
    }
  }

  boomFx(pos) {
    const c = pos.clone().setY(pos.y + 1.2);
    this.spawnParticles(c, 24, 0x9cb33a, 8, 0.8, 12, 0.22);
    this.spawnParticles(c, 14, 0xff9a3a, 6, 0.4, 4, 0.25);
    if (this.player.pos.distanceTo(pos) < 80) this.audio.boom();
  }

  // ------------------------------------------------------------ items
  addItem(id, x, y, z, extra = {}) {
    // clients only show items the host told them about
    if (this.isClient && !extra.fromNet) return null;
    if (extra.nid != null && this.itemMap.has(extra.nid)) return this.itemMap.get(extra.nid);
    let meshObj;
    if (extra.special === 'cash') meshObj = makeItemMesh('cash');
    else if (extra.special === 'ammo') meshObj = makeItemMesh('ammo', AMMO_COLORS[extra.ammo]);
    else if (extra.special === 'weapon') { meshObj = new THREE.Group(); const w = makeWeaponMesh(extra.weapon); w.rotation.z = Math.PI / 2; meshObj.add(w); }
    else { const d = ITEMS[id]; meshObj = makeItemMesh(d.shape, d.color); }
    meshObj.position.set(x, y + 0.3, z);
    this.scene.add(meshObj);
    const it = { id, ...extra, pos: new THREE.Vector3(x, y, z), mesh: meshObj, phase: Math.random() * 6, rideTrain: !!extra.rideTrain };
    delete it.fromNet;
    it.nid = extra.nid ?? this.nextId++;
    this.items.push(it);
    this.itemMap.set(it.nid, it);
    if (this.isHost) this.mp.itemAdded(it);
    return it;
  }

  removeItem(it) {
    this.scene.remove(it.mesh);
    const i = this.items.indexOf(it);
    if (i >= 0) this.items.splice(i, 1);
    this.itemMap.delete(it.nid);
    if (this.isHost) this.mp.itemRemoved(it);
  }

  // drop something from your backpack at your feet
  dropLocal(id) {
    const p = this.player;
    const x = p.pos.x + Math.sin(p.yaw) * 1.2, z = p.pos.z + Math.cos(p.yaw) * 1.2;
    if (this.isClient) { this.mp.send({ t: 'drop', id, x, y: p.pos.y, z, ride: p.rideTrain ? 1 : 0 }); return; }
    const it = this.addItem(id, x, p.pos.y, z);
    it.rideTrain = p.rideTrain;
  }

  updateItems(dt) {
    const p = this.player.pos, t = this.train;
    for (const it of this.items) {
      if (it.rideTrain) {
        it.pos.z += t.dz;
        if (!this.overTrain(it.pos)) { it.rideTrain = false; it.pos.y = 0; }
      }
      const dz = it.pos.z - p.z;
      if (dz > 80 || dz < -80) { it.mesh.visible = Math.abs(dz) < 400; continue; }
      it.mesh.visible = !it.pending;
      it.mesh.rotation.y += dt * 1.6;
      it.mesh.position.set(it.pos.x, it.pos.y + 0.32 + Math.sin(this.time * 2.2 + it.phase) * 0.08, it.pos.z);
    }
  }

  itemLabel(it) {
    if (it.special === 'cash') return `$${it.amount} cash`;
    if (it.special === 'ammo') return AMMO[it.ammo].name;
    if (it.special === 'weapon') return WEAPONS[it.weapon].name;
    return ITEMS[it.id].name;
  }

  bagUsed(list = this.player.backpack) { return list.reduce((s, id) => s + (ITEMS[id].size || 1), 0); }
  cargoUsed() { return this.bagUsed(this.train.cargo); }

  addToBackpack(id) {
    const p = this.player;
    if (this.bagUsed() + (ITEMS[id].size || 1) > p.slots) return false;
    p.backpack.push(id);
    return true;
  }

  // can this item go into your inventory right now?
  canPickup(it) {
    const p = this.player;
    if (it.special === 'cash' || it.special === 'ammo') return true;
    if (it.special === 'weapon') {
      if (!p.weapons.includes(it.weapon) && p.weapons.length >= MAX_WEAPONS) { this.ui.notify(`Weapon slots full (${MAX_WEAPONS})`, 'warn'); return false; }
      return true;
    }
    if (this.bagUsed() + (ITEMS[it.id].size || 1) > p.slots) {
      this.ui.notify('Backpack full — sell items or stash them in the train cargo', 'warn');
      this.audio.click();
      return false;
    }
    return true;
  }

  applyPickup(it) {
    const p = this.player;
    if (it.special === 'cash') { p.cash += it.amount; this.stats.earned += it.amount; this.ui.notify(`+$${it.amount}`, 'good'); this.audio.cash(); }
    else if (it.special === 'ammo') { p.ammo[it.ammo] += AMMO[it.ammo].pack; this.ui.notify(`+${AMMO[it.ammo].pack} ${AMMO[it.ammo].name}`, 'good'); this.audio.pickup(); }
    else if (it.special === 'weapon') {
      const w = WEAPONS[it.weapon];
      if (p.weapons.includes(it.weapon)) {
        if (w.ammo) { p.ammo[w.ammo] += AMMO[w.ammo].pack * 2; this.ui.notify(`Already own ${w.name} — took its ammo`, 'good'); }
      } else if (p.weapons.length < MAX_WEAPONS) { p.weapons.push(it.weapon); p.mag[it.weapon] = w.mag || 0; this.ui.notify(`Picked up ${w.name}! Press ${p.weapons.length} to equip`, 'good'); }
      this.audio.pickup();
    } else {
      if (!this.addToBackpack(it.id)) { this.dropLocal(it.id); this.ui.notify('Backpack full', 'warn'); return; }
      this.ui.notify(`Picked up ${ITEMS[it.id].name}`);
      this.audio.pickup();
    }
    this.ui.refreshPanel();
  }

  pickup(it) {
    if (!this.canPickup(it)) return;
    if (this.isClient) {
      // ask the host; it removes the item for everyone and sends it back as a 'grant'
      this.mp.send({ t: 'pick', id: it.nid });
      it.pending = true;
      it.mesh.visible = false;
      return;
    }
    this.applyPickup(it);
    this.removeItem(it);
  }

  // ------------------------------------------------------------ interaction
  findInteract() {
    const p = this.player;
    if (p.dead) return null;
    if (p.driving) return { type: 'drive' };
    let best = null, bd = Infinity;
    const consider = (x, y, z, range, obj) => {
      const d = Math.hypot(x - p.pos.x, z - p.pos.z);
      if (d < range && Math.abs(y - p.pos.y) < 1.9 && d < bd) { bd = d; best = obj; }
    };
    for (const it of this.items) {
      if (it.pending || Math.abs(it.pos.z - p.pos.z) > 4) continue;
      consider(it.pos.x, it.pos.y, it.pos.z, 2.4, { type: 'item', it });
    }
    for (const z of this.zombies) {
      if (z.alive || z.bagged || z.pending || z.deadT < 0.4 || Math.abs(z.pos.z - p.pos.z) > 5) continue;
      consider(z.pos.x, z.pos.y, z.pos.z, 2.8, { type: 'corpse', z });
    }
    if (Math.abs(this.train.z - p.pos.z) < 30) {
      let pt = this.trainPoint('lever'); consider(pt.x, pt.y, pt.z, 1.6, { type: 'lever' });
      pt = this.trainPoint('furnace'); consider(pt.x, pt.y, pt.z, 1.3, { type: 'furnace' });
      pt = this.trainPoint('cargo'); consider(pt.x, pt.y, pt.z, 4.2, { type: 'cargo' });
      if (!p.rideTrain) { pt = this.trainPoint('cargo'); consider(pt.x, 0, pt.z, 4.2, { type: 'cargo' }); }
    }
    for (const s of this.world.interactablesNear(p.pos.z)) consider(s.x, s.y, s.z, 3.4, { type: 'shop', s });
    return best;
  }

  promptText(t) {
    if (!t) return '';
    const p = this.player;
    switch (t.type) {
      case 'drive': return '<b>W/S</b> Throttle &nbsp; <b>Space</b> Brake &nbsp; <b>T</b> Whistle &nbsp; <b>E</b> Leave controls';
      case 'item': {
        const it = t.it;
        const extra = it.id ? ` <span class="dim">($${ITEMS[it.id].value}${ITEMS[it.id].size > 1 ? `, ${ITEMS[it.id].size} slots` : ''})</span>` : '';
        return `<b>E</b> Pick up ${this.itemLabel(it)}${extra}`;
      }
      case 'corpse': {
        if (!ITEMS['corpse_' + t.z.type]) return '';
        const d = ITEMS['corpse_' + t.z.type];
        return `<b>E</b> Bag ${d.name} <span class="dim">($${d.value}, ${d.size} slots)</span>`;
      }
      case 'lever': return '<b>E</b> Take the controls';
      case 'furnace': {
        const n = [...p.backpack, ...this.train.cargo].filter(id => ITEMS[id].cat === 'fuel').length;
        return `<b>E</b> Feed furnace <span class="dim">(${n} fuel item${n === 1 ? '' : 's'} · ${Math.round(this.train.fuel)}/${this.train.maxFuel})</span>`;
      }
      case 'cargo': return `<b>E</b> Open cargo hold <span class="dim">(${this.cargoUsed()}/${this.train.cargoCap})</span>`;
      case 'shop': return `<b>E</b> ${t.s.name}`;
    }
    return '';
  }

  interact() {
    const t = this.interactTarget, p = this.player;
    if (!t) return;
    switch (t.type) {
      case 'drive':
        p.driving = false;
        p.pos.x = 0.3; p.pos.z = this.train.z - 2.6;
        if (this.isClient) this.mp.send({ t: 'drive', on: false });
        this.ui.notify(Math.abs(this.train.throttle) > 0.05 ? 'Careful — the train keeps rolling without you!' : 'Left the controls');
        break;
      case 'item': this.pickup(t.it); break;
      case 'corpse': {
        const id = 'corpse_' + t.z.type;
        if (!ITEMS[id]) return;
        if (this.isClient) {
          if (!this.canPickup({ id })) return;
          this.mp.send({ t: 'bag', id: t.z.nid });
          t.z.pending = true;
          return;
        }
        if (!this.addToBackpack(id)) { this.ui.notify('Not enough backpack space for a body', 'warn'); return; }
        t.z.bagged = true;
        this.ui.notify(`Bagged a ${ITEMS[id].name}`);
        this.audio.pickup();
        break;
      }
      case 'lever':
        if (this.isClient) { this.mp.send({ t: 'drive', on: true }); return; }
        if (this.mp && this.mp.driver) {
          const r = this.mp.remotes.get(this.mp.driver);
          this.ui.notify(`${r ? r.name : 'Someone'} is already driving`, 'warn');
          return;
        }
        p.driving = true;
        this.aiming = false;
        this.ui.notify('Driving — W/S throttle, Space brake. You can still shoot.', 'tip');
        break;
      case 'furnace': this.feedFurnace(); break;
      case 'cargo': this.openPanel('inventory'); break;
      case 'shop': this.openPanel(t.s.shop, t.s); break;
    }
  }

  // host: burn fuel items from the shared cargo hold
  burnCargoFuel() {
    const t = this.train;
    for (let i = t.cargo.length - 1; i >= 0 && t.fuel < t.maxFuel - 1; i--) {
      const d = ITEMS[t.cargo[i]];
      if (d.cat !== 'fuel') continue;
      t.cargo.splice(i, 1);
      t.fuel = Math.min(t.maxFuel, t.fuel + d.fuel);
    }
    updateCrates(t);
  }

  feedFurnace() {
    const t = this.train;
    if (t.fuel >= t.maxFuel - 1) { this.ui.notify('The tank is already full'); return; }
    let added = 0, n = 0;
    if (this.isClient) {
      // burn my own backpack fuel, then ask the host to burn cargo fuel
      const list = this.player.backpack;
      let fuel = t.fuel;
      for (let i = list.length - 1; i >= 0 && fuel < t.maxFuel - 1; i--) {
        const d = ITEMS[list[i]];
        if (d.cat !== 'fuel') continue;
        list.splice(i, 1);
        const add = Math.min(t.maxFuel - fuel, d.fuel);
        fuel += add; added += add; n++;
      }
      const cargoFuel = t.cargo.some(id => ITEMS[id].cat === 'fuel');
      if (!n && !cargoFuel) { this.ui.notify('No fuel! Find coal, firewood or oil cans.', 'warn'); this.audio.click(); return; }
      this.mp.send({ t: 'fuel', amount: added, cargo: cargoFuel ? 1 : 0 });
      t.fuel = fuel;
      this.ui.notify(n ? `Burned ${n} fuel item${n > 1 ? 's' : ''} (+${Math.round(added)} fuel)` : 'Burning fuel from the cargo hold', 'good');
      this.audio.furnace();
      this.spawnParticles(this.tmp.set(0, 1.8, t.z - 0.8), 10, 0xff8a2a, 2.5, 0.5, -2, 0.1);
      return;
    }
    for (const list of [this.player.backpack, t.cargo]) {
      for (let i = list.length - 1; i >= 0 && t.fuel < t.maxFuel - 1; i--) {
        const d = ITEMS[list[i]];
        if (d.cat !== 'fuel') continue;
        list.splice(i, 1);
        const before = t.fuel;
        t.fuel = Math.min(t.maxFuel, t.fuel + d.fuel);
        added += t.fuel - before; n++;
      }
    }
    if (!n) { this.ui.notify('No fuel! Find coal, firewood or oil cans.', 'warn'); this.audio.click(); return; }
    updateCrates(t);
    this.ui.notify(`Burned ${n} fuel item${n > 1 ? 's' : ''} (+${Math.round(added)} fuel)`, 'good');
    this.audio.furnace();
    this.spawnParticles(this.tmp.set(0, 1.8, t.z - 0.8), 10, 0xff8a2a, 2.5, 0.5, -2, 0.1);
  }

  // ------------------------------------------------------------ panels & shop actions
  openPanel(kind, data) {
    this.panel = kind;
    this.panelData = data || null;
    this.mouseDown = false; this.aiming = false; this.keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.openPanel(kind, data);
  }

  closePanel(relock = true) {
    this.panel = null;
    this.ui.closePanel();
    if (relock) this.lock();
    else this.setPaused(true);
  }

  cargoReachable() {
    const p = this.player, t = this.train;
    if (p.rideTrain || p.driving) return true;
    return Math.abs(p.pos.x) < 9 && p.pos.z < t.z + t.model.front + 6 && p.pos.z > t.z + t.model.back - 6;
  }

  trainNearShop(s) {
    const t = this.train;
    const nz = clamp(s.z, t.z + t.model.back, t.z + t.model.front);
    return Math.hypot(s.x, s.z - nz) < 45;
  }

  sellPrice(id) { return Math.max(1, Math.round(ITEMS[id].value * this.diff.sell * (this.mods.sell || 1))); }

  uiAction(act, a, b, id) {
    this._actId = id;
    const p = this.player, t = this.train;
    const listOf = src => (src === 'cargo' ? t.cargo : p.backpack);
    if (this.isClient && this.clientCargoAction(act, a, b, id)) { updateCrates(t); this.ui.refreshPanel(); return; }
    switch (act) {
      case 'close': this.closePanel(true); return;
      case 'sell': {
        const list = listOf(a);
        let n = b === 'all' ? Infinity : 1, sold = 0, gain = 0;
        const id = this._actId;
        for (let i = list.length - 1; i >= 0 && n > 0; i--) if (list[i] === id) { list.splice(i, 1); gain += this.sellPrice(id); sold++; n--; }
        if (sold) this.earn(gain, `Sold ${sold}× ${ITEMS[id].name}`);
        break;
      }
      case 'sellvaluables': {
        const list = listOf(a);
        let gain = 0, sold = 0;
        for (let i = list.length - 1; i >= 0; i--) {
          const d = ITEMS[list[i]];
          if (d.cat === 'trinket' || d.cat === 'corpse') { gain += this.sellPrice(list[i]); list.splice(i, 1); sold++; }
        }
        if (sold) this.earn(gain, `Sold ${sold} item${sold > 1 ? 's' : ''}`);
        else this.ui.notify('Nothing valuable to sell');
        break;
      }
      case 'buyweapon': {
        const w = WEAPONS[a];
        if (p.weapons.includes(a)) break;
        if (p.weapons.length >= MAX_WEAPONS) { this.ui.notify(`Weapon slots full (${MAX_WEAPONS})`, 'warn'); break; }
        if (p.cash < w.price) { this.ui.notify('Not enough cash', 'warn'); break; }
        p.cash -= w.price;
        p.weapons.push(a);
        p.mag[a] = w.mag || 0;
        if (w.ammo && p.ammo[w.ammo] < AMMO[w.ammo].pack) p.ammo[w.ammo] += AMMO[w.ammo].pack;
        p.cur = p.weapons.length - 1;
        this.equipWeapon();
        this.ui.notify(`Bought ${w.name}`, 'good');
        this.audio.cash();
        break;
      }
      case 'buyammo': {
        const am = AMMO[a];
        if (p.cash < am.price) { this.ui.notify('Not enough cash', 'warn'); break; }
        p.cash -= am.price; p.ammo[a] += am.pack;
        this.audio.cash();
        break;
      }
      case 'buysupply': {
        const s = SUPPLIES.find(x => x.id === a);
        if (p.cash < s.price) { this.ui.notify('Not enough cash', 'warn'); break; }
        if (!this.addToBackpack(a)) { this.ui.notify('Backpack full', 'warn'); break; }
        p.cash -= s.price;
        this.audio.cash();
        break;
      }
      case 'tocargo': {
        const i = p.backpack.indexOf(this._actId);
        if (i < 0) break;
        const sz = ITEMS[this._actId].size || 1;
        if (this.cargoUsed() + sz > t.cargoCap) { this.ui.notify('Cargo hold is full', 'warn'); break; }
        t.cargo.push(p.backpack.splice(i, 1)[0]);
        updateCrates(t);
        break;
      }
      case 'tobag': {
        const i = t.cargo.indexOf(this._actId);
        if (i < 0) break;
        if (this.bagUsed() + (ITEMS[this._actId].size || 1) > p.slots) { this.ui.notify('Backpack full', 'warn'); break; }
        p.backpack.push(t.cargo.splice(i, 1)[0]);
        updateCrates(t);
        break;
      }
      case 'storeall': {
        let moved = 0;
        for (let i = p.backpack.length - 1; i >= 0; i--) {
          const id = p.backpack[i], d = ITEMS[id];
          if (d.cat === 'supply') continue;
          if (this.cargoUsed() + (d.size || 1) > t.cargoCap) continue;
          t.cargo.push(id); p.backpack.splice(i, 1); moved++;
        }
        updateCrates(t);
        this.ui.notify(moved ? `Stored ${moved} item${moved > 1 ? 's' : ''} in cargo` : 'Nothing could be stored');
        break;
      }
      case 'use': if (this._actId === 'bandage') this.useBandage(); break;
      case 'drop': {
        const i = p.backpack.indexOf(this._actId);
        if (i < 0) break;
        p.backpack.splice(i, 1);
        this.dropLocal(this._actId);
        break;
      }
    }
    updateCrates(t);
    this.ui.refreshPanel();
  }

  // co-op client: the cargo hold lives on the host, so cargo actions become requests
  clientCargoAction(act, a, b, id) {
    const p = this.player, t = this.train;
    const mult = this.mods.sell || 1;
    const put = itemId => {
      const sz = ITEMS[itemId].size || 1;
      if (this.cargoUsed() + sz > t.cargoCap) return false;
      const i = p.backpack.indexOf(itemId);
      if (i < 0) return false;
      p.backpack.splice(i, 1);
      t.cargo.push(itemId); // optimistic; the next snapshot confirms
      this.mp.send({ t: 'cargoPut', id: itemId });
      return true;
    };
    switch (act) {
      case 'sell':
        if (a !== 'cargo') return false;
        this.mp.send({ t: 'cargoSell', id, n: b === 'all' ? 999 : 1, mult });
        return true;
      case 'sellvaluables':
        if (a !== 'cargo') return false;
        this.mp.send({ t: 'cargoSell', valuables: 1, mult });
        return true;
      case 'tocargo':
        if (!put(id)) this.ui.notify('Cargo hold is full', 'warn');
        return true;
      case 'tobag': {
        const i = t.cargo.indexOf(id);
        if (i < 0) return true;
        if (this.bagUsed() + (ITEMS[id].size || 1) > p.slots) { this.ui.notify('Backpack full', 'warn'); return true; }
        t.cargo.splice(i, 1);
        this.mp.send({ t: 'cargoTake', id });
        return true;
      }
      case 'storeall': {
        let moved = 0;
        for (const itemId of [...p.backpack]) if (ITEMS[itemId].cat !== 'supply' && put(itemId)) moved++;
        this.ui.notify(moved ? `Stored ${moved} item${moved > 1 ? 's' : ''} in cargo` : 'Nothing could be stored');
        return true;
      }
    }
    return false;
  }

  earn(amount, msg) {
    this.player.cash += amount;
    this.stats.earned += amount;
    this.ui.notify(`${msg} for $${amount}`, 'good');
    this.audio.cash();
  }

  // ------------------------------------------------------------ progress
  checkProgress(dt) {
    const p = this.player;
    this.maxZ = Math.max(this.maxZ, p.pos.z);
    const lm = LANDMARKS.find(l => Math.abs(p.pos.z - l.z) < 70 && l.type !== 'haven');
    if (lm && lm !== this.currentLandmark) {
      this.currentLandmark = lm;
      if (lm.z > 100) { this.ui.banner(lm.name.toUpperCase(), lm.sub); this.audio.whistle(); }
    } else if (!lm) this.currentLandmark = null;
    // left behind?
    this.leftWarnT -= dt;
    const gap = Math.abs(p.pos.z - this.train.z);
    if (gap > 60 && Math.abs(this.train.speed) > 1 && this.leftWarnT <= 0) {
      this.leftWarnT = 12;
      this.ui.notify(`Your train is leaving without you! (${Math.round(gap)} m away)`, 'warn');
    }
    if (p.pos.z > TL - 52 && !this.ended && !p.dead) {
      if (!this.mp) this.end(true, 'Reached Haven Valley');
      else if (!p.safe) {
        p.safe = true;
        this.ui.banner('SAFE IN HAVEN VALLEY', 'Waiting for the rest of the crew…');
        this.audio.whistle();
      }
    }
    // host ends the co-op run once everyone is safe
    if (this.isHost && p.safe && !this.ended && [...this.mp.remotes.values()].every(r => r.safe)) {
      this.end(true, 'The whole crew reached Haven Valley');
    }
  }

  end(win, reason, fromHost = false) {
    if (this.ended) return;
    this.ended = true;
    if (this.mp) {
      if (this.isHost) this.mp.broadcast({ t: 'end', win, reason: win ? reason : 'The host ended the run' });
      else if (!fromHost) this.mp.send({ t: 'bye' });
    }
    this.mouseDown = false;
    this.panel = null;
    this.ui.closePanel();
    if (document.pointerLockElement) document.exitPointerLock();
    const dist = clamp(this.maxZ - START_Z, 0, TL - START_Z);
    const base = Math.floor(dist / 60), winBonus = win ? 80 : 0, killBonus = Math.floor(this.stats.kills / 5);
    const tickets = Math.round((base + winBonus + killBonus) * this.diff.reward);
    const sd = this.save.data;
    sd.tickets += tickets;
    sd.runs = (sd.runs || 0) + 1;
    sd.best[this.diff.id] = Math.max(sd.best[this.diff.id] || 0, Math.round(dist));
    if (win) sd.wins[this.diff.id] = (sd.wins[this.diff.id] || 0) + 1;
    this.save.store();
    if (win) this.audio.whistle();
    const result = {
      win, reason, dist: Math.round(dist), kills: this.stats.kills, earned: this.stats.earned,
      cash: this.player.cash, tickets, breakdown: { base, winBonus, killBonus, mult: this.diff.reward },
      time: this.time, days: this.day, difficulty: this.diff.name, cls: this.cls.name, train: this.train.def.name,
    };
    result.multiplayer = this.mode;
    setTimeout(() => {
      this.running = false;
      if (this.mp) { this.mp.dispose(); this.mp = null; }
      this.ui.showEnd(result);
    }, win ? 1200 : 1600);
  }

  quit() {
    this.paused = false;
    this.end(!!this.player.safe, this.player.safe ? 'Reached Haven Valley' : this.isHost ? 'You ended the run for everyone' : 'Abandoned the run');
  }

  // ------------------------------------------------------------ effects
  initFx() {
    this.parts = [];
    const geo = box(1, 1, 1);
    for (let i = 0; i < 140; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      m.visible = false;
      this.scene.add(m);
      this.parts.push({ m, life: 0, vel: new THREE.Vector3(), g: 0 });
    }
    this.partI = 0;
    this.smoke = [];
    const sg = sph(1, 8);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0x6a6a6a, transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      this.smoke.push({ m, life: 0, max: 1 });
    }
    this.smokeI = 0;
    this.tracers = [];
    for (let i = 0; i < 10; i++) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0 }));
      l.frustumCulled = false;
      this.scene.add(l);
      this.tracers.push({ l, life: 0 });
    }
    this.tracerI = 0;
  }

  spawnParticles(pos, n, color, speed, life, grav, size) {
    for (let i = 0; i < n; i++) {
      const pt = this.parts[this.partI];
      this.partI = (this.partI + 1) % this.parts.length;
      pt.m.material.color.setHex(color);
      pt.m.position.copy(pos);
      pt.m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      pt.m.visible = true;
      pt.vel.set((Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2).multiplyScalar(speed);
      pt.life = life * (0.6 + Math.random() * 0.8);
      pt.g = grav;
    }
  }

  puff(z) {
    const s = this.smoke[this.smokeI];
    this.smokeI = (this.smokeI + 1) % this.smoke.length;
    const t = this.train.model.smoke;
    s.m.position.set(t.x + (Math.random() - 0.5) * 0.3, t.y, z);
    s.m.scale.setScalar(0.5);
    s.life = 0; s.max = 2.2 + Math.random();
    s.m.visible = true;
  }

  tracer(a, b) {
    const tr = this.tracers[this.tracerI];
    this.tracerI = (this.tracerI + 1) % this.tracers.length;
    const pos = tr.l.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z); pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    tr.life = 0.07;
    tr.l.material.opacity = 0.9;
  }

  updateFx(dt) {
    for (const pt of this.parts) {
      if (pt.life <= 0) continue;
      pt.life -= dt;
      if (pt.life <= 0) { pt.m.visible = false; continue; }
      pt.vel.y -= pt.g * dt;
      pt.m.position.addScaledVector(pt.vel, dt);
      if (pt.m.position.y < 0.05) { pt.m.position.y = 0.05; pt.vel.set(0, 0, 0); }
    }
    const night = 1 - (this.dayF ?? 1);
    for (const s of this.smoke) {
      if (!s.m.visible) continue;
      s.life += dt;
      const k = s.life / s.max;
      if (k >= 1) { s.m.visible = false; continue; }
      s.m.position.y += dt * 2.2;
      s.m.position.z -= this.train.speed * dt * 0.6;
      s.m.scale.setScalar(0.5 + k * 2.4);
      s.m.material.opacity = (1 - k) * 0.55;
      s.m.material.color.setScalar(0.42 - night * 0.25);
    }
    for (const tr of this.tracers) {
      if (tr.life <= 0) continue;
      tr.life -= dt;
      tr.l.material.opacity = Math.max(0, tr.life / 0.07) * 0.9;
    }
    for (const w of this.wavers) w.userData.parts.armR.rotation.z = Math.sin(this.time * 6) * 0.4;
  }
}

function raySphere(o, d, cx, cy, cz, r) {
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : -1;
}
