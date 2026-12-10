// ============================================================
// Dead Tracks — admin panel
// Press F9, the ` key, or the \ key in a run to open it. F toggles fly, N toggles noclip.
//
// PASSWORD: the default is "troll". To pick your own, open the game, press F12,
// go to the Console and run:   deadTracks.admin.hash('yourpassword')
// then paste the result into PASSWORD_HASH below.
//
// This runs in the player's browser, so it keeps casual players out but a
// determined kid who reads the code can find the hash. It is not real security.
//
// To remove the admin panel completely, delete the two Admin lines in main.js.
// ============================================================
import { WEAPONS, MAX_WEAPONS, ZOMBIES, LANDMARKS, CLASSES, TRAINS, TRACK_LENGTH as TL } from './data.js';

const PASSWORD_HASH = 'fd66627402574';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function hash(s) { // tiny non-cryptographic string hash (cyrb53)
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export class Admin {
  constructor(game) {
    this.g = game;
    this.s = {
      god: false, stamina: false, ammo: false, rapid: false, cash: false, dmgMul: 1,
      fly: false, flySpeed: 20, noclip: false, speedMul: 1, jumpMul: 1, lowGrav: false, spin: false,
      infFuel: false, trainMul: 1, freezeZ: false, freezeTime: false, bright: false, noFog: false,
    };
    this.open = false; this.gate = false;
    try { this.unlocked = sessionStorage.getItem('dt_admin') === '1'; } catch (e) { this.unlocked = false; }
    this.hash = hash;
    this.wrap();
    this.build();
    window.addEventListener('keydown', e => this.onKey(e), true);
    window.addEventListener('keyup', e => { if (this.open || this.gate) e.stopImmediatePropagation(); }, true);
  }

  // ------------------------------------------------------------ hooks into the game
  wrap() {
    const g = this.g, s = this.s;
    const update = g.update.bind(g);
    g.update = dt => {
      if (this.open && !g.mp) return;           // solo: the world freezes while the panel is open
      this.pre(dt);
      const cT = g.cycleT, day = g.day;
      update(dt);
      if (s.freezeTime && !g.isClient) { g.cycleT = cT; g.day = day; }
      this.post(dt);
    };
    const updatePlayer = g.updatePlayer.bind(g);
    g.updatePlayer = dt => {
      const p = g.player;
      if (s.fly && !p.dead && !p.driving) { this.flyStep(dt); return; }
      const was = p.grounded;
      updatePlayer(dt);
      if (s.jumpMul !== 1 && was && !p.grounded && p.vy > 0) p.vy *= s.jumpMul;
    };
    const physY = g.physY.bind(g);
    g.physY = (e, dt) => { if (s.lowGrav && e === g.player) e.vy += 26 * 0.75 * dt; physY(e, dt); };
    const hurt = g.hurtPlayer.bind(g);
    g.hurtPlayer = (d, src) => { if (s.god) return; hurt(d, src); };
    const hit = g.hitZombie.bind(g);
    g.hitZombie = (z, dmg, head, dir) => hit(z, dmg * s.dmgMul, head, dir);
    const uz = g.updateZombies.bind(g);
    g.updateZombies = dt => { if (s.freezeZ) return; uz(dt); };
  }

  wrapWorld() { // the world object is rebuilt for every run
    const w = this.g.world, g = this.g, s = this.s;
    if (!w || w._adm) return;
    w._adm = true;
    const move = w.move.bind(w), resolve = w.resolve.bind(w);
    w.move = (e, dx, dz, r, h) => {
      if (s.noclip && e === g.player) { e.pos.x += dx; e.pos.z += dz; w.settle(e, r, h); return false; }
      return move(e, dx, dz, r, h);
    };
    w.resolve = (e, r, h) => (s.noclip && e === g.player ? false : resolve(e, r, h));
  }

  pre(dt) {
    const g = this.g, s = this.s, p = g.player, t = g.train;
    this.wrapWorld();
    if (!g.running || !p) return;
    // movement speed (mods is shared with the class definition, so remember the original)
    if (g.mods !== this._mods) { this._mods = g.mods; this._baseSpeed = g.mods.speed; }
    g.mods.speed = s.speedMul === 1 ? this._baseSpeed : (this._baseSpeed || 1) * s.speedMul;
    if (s.rapid) { p.fireCd = 0; p.reloadT = 0; }
    if (t) {
      if (t !== this._train) { this._train = t; this._baseMax = t.maxSpeed; }
      t.maxSpeed = this._baseMax * s.trainMul;
      if (s.infFuel && !g.isClient) t.fuel = t.maxFuel;
    }
  }

  post(dt) {
    const g = this.g, s = this.s, p = g.player;
    if (!g.running || !p) return;
    if (s.stamina) p.stamina = p.maxStamina;
    if (s.cash) p.cash = Math.max(p.cash, 999999);
    if (s.ammo) {
      for (const id of p.weapons) {
        const w = WEAPONS[id];
        if (w.ammo) { p.mag[id] = w.mag; p.ammo[w.ammo] = Math.max(p.ammo[w.ammo], 99); }
      }
    }
    if (s.spin && !p.dead && !p.driving) p.yaw += dt * 14;
    if (s.bright && g.hemi) g.hemi.intensity = 2.4;
    if (s.noFog && g.scene && g.scene.fog) { g.scene.fog.near = 2000; g.scene.fog.far = 4000; }
  }

  flyStep(dt) {
    const g = this.g, p = g.player, k = g.keys, s = this.s;
    const sp = s.flySpeed * ((k.ShiftLeft || k.ShiftRight) ? 2.5 : 1);
    const cp = Math.cos(p.pitch), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let mx = 0, my = 0, mz = 0;
    if (k.KeyW) { mx += sy * cp; my += Math.sin(p.pitch); mz += cy * cp; }
    if (k.KeyS) { mx -= sy * cp; my -= Math.sin(p.pitch); mz -= cy * cp; }
    if (k.KeyA) { mx += cy; mz -= sy; }
    if (k.KeyD) { mx -= cy; mz += sy; }
    if (k.Space) my += 1;
    if (k.ControlLeft || k.KeyC) my -= 1;
    const len = Math.hypot(mx, my, mz) || 1;
    const moving = !!(k.KeyW || k.KeyA || k.KeyS || k.KeyD || k.Space || k.ControlLeft || k.KeyC);
    if (moving) {
      p.pos.x = clamp(p.pos.x + (mx / len) * sp * dt, -380, 380);
      p.pos.z += (mz / len) * sp * dt;
      p.pos.y = Math.max(0.05, p.pos.y + (my / len) * sp * dt);
    }
    p.vy = 0; p.grounded = false; p.rideTrain = false;
    p.moveAmt = moving ? 1 : Math.max(0, p.moveAmt - dt * 6);
    p.walkPhase += dt * 8 * (moving ? 1 : 0);
  }

  setFly(v) {
    this.s.fly = v;
    const g = this.g, p = g.player;
    if (!v && p) { p.vy = 0; g.world.settle(p, 0.4, 2.2); }
    this.note(v ? 'Fly ON — WASD follows where you look, Space up, Ctrl/C down, Shift fast' : 'Fly OFF');
    this.sync();
  }

  // ------------------------------------------------------------ actions
  note(msg, type = 'good') { try { this.g.ui.notify(msg, type); } catch (e) { /* ignore */ } }
  hostOnly() { if (this.g.isClient) { this.note('Only the host (or solo play) can do that', 'warn'); return true; } return false; }

  tp(x, y, z) {
    const g = this.g, p = g.player;
    p.pos.set(x, y, z); p.vy = 0; p.rideTrain = false;
    g.world.update([z, g.train.z]);
    g.world.settle(p, 0.4, 2.2);
  }
  tpTrain() {
    const g = this.g, c = g.train.model.points.cargo;
    this.tp(c.x, c.y + 0.3, g.train.z + c.z);
    g.player.rideTrain = true;
  }
  tpOffset(d) { const p = this.g.player; this.tp(p.pos.x, Math.max(p.pos.y, 1.5), clamp(p.pos.z + d, -50, TL + 20)); }

  heal() { const p = this.g.player; p.hp = p.maxHp; p.stamina = p.maxStamina; this.note('Healed'); }
  revive() {
    const p = this.g.player;
    if (!p.dead) { this.heal(); return; }
    p.dead = false; p.hp = p.maxHp; p.vy = 0; p.model.rotation.x = 0; this.note('Revived');
  }
  addCash(n) { this.g.player.cash += n; this.note(`+$${n}`); }
  giveWeapon(id) {
    const g = this.g, p = g.player, w = WEAPONS[id];
    if (!p.weapons.includes(id)) { if (p.weapons.length >= MAX_WEAPONS) p.weapons[p.cur] = id; else p.weapons.push(id); }
    p.cur = p.weapons.indexOf(id);
    g.equipWeapon();
    if (w.ammo) { p.ammo[w.ammo] += 200; p.mag[id] = w.mag; }
    this.note(`Got ${w.name}`);
  }
  giveAmmo() { const p = this.g.player; for (const k of Object.keys(p.ammo)) p.ammo[k] += 200; this.note('+200 of every ammo type'); }
  bandages() { const p = this.g.player; for (let i = 0; i < 5; i++) p.backpack.push('bandage'); this.note('+5 bandages'); }
  tickets(n) { const sv = this.g.save; sv.data.tickets += n; sv.store(); this.note(`+${n} tickets (saved)`); }
  unlockAll() {
    const sv = this.g.save;
    sv.data.classes = CLASSES.map(c => c.id); sv.data.trains = TRAINS.map(t => t.id); sv.store();
    this.note('All classes and trains unlocked');
  }

  refuel() { if (this.hostOnly()) return; const t = this.g.train; t.fuel = t.maxFuel; this.note('Tank full'); }
  stopTrain() { if (this.hostOnly()) return; const t = this.g.train; t.speed = 0; t.throttle = 0; this.note('Train stopped'); }
  moveTrain(d) {
    if (this.hostOnly()) return;
    const g = this.g, t = g.train;
    const nz = clamp(t.z + d, -60 - t.model.back + 0.2, TL - t.model.front - 0.1), dz = nz - t.z;
    t.z = nz; t.dz = dz;
    if (g.player.rideTrain) g.player.pos.z += dz;
    this.note(`Train moved ${Math.round(dz)} m`);
  }

  spawnHorde(type, n, where) {
    if (this.hostOnly()) return;
    const g = this.g;
    let centres = [g.player.pos];
    if (where === 'friends') {
      centres = g.mp ? [...g.mp.remotes.values()].filter(r => !r.dead).map(r => r.pos) : [];
      if (!centres.length) { this.note('No friends in this room', 'warn'); return; }
    }
    for (const c of centres) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 10;
        g.spawnZombie(type, c.x + Math.cos(a) * r, c.z + Math.sin(a) * r);
      }
    }
    this.note(`Spawned ${n} ${ZOMBIES[type].name}${n > 1 ? 's' : ''}${where === 'friends' ? ' on your friends' : ''}`);
  }
  killAll() {
    if (this.hostOnly()) return;
    let n = 0;
    for (const z of this.g.zombies) if (z.alive) { this.g.killZombie(z); n++; }
    this.note(`Removed ${n} zombies`);
  }
  boomFriends() {
    if (this.hostOnly()) return;
    const g = this.g;
    if (!g.mp || !g.mp.remotes.size) { this.note('No friends in this room', 'warn'); return; }
    for (const r of g.mp.remotes.values()) if (!r.dead) g.explode(r.pos.clone(), 40);
    this.note('BOOM!');
  }
  timeOfDay(hour) { if (this.hostOnly()) return; this.g.cycleT = ((hour - 6 + 24) % 24) / 24; this.note(hour === 12 ? 'Noon' : 'Midnight'); }

  // ------------------------------------------------------------ keys / open / close
  onKey(e) {
    const g = this.g;
    if (this.open || this.gate) {
      const typing = e.target && e.target.tagName === 'INPUT';
      if (e.code === 'F9' || e.code === 'Escape' || ((e.code === 'Backquote' || e.code === 'Backslash' || e.code === 'Slash') && !typing)) { this.close(); e.preventDefault(); }
      else if (e.code === 'Enter' && this.gate) this.tryUnlock();
      e.stopImmediatePropagation();
      return;
    }
    if (!g.running || g.paused || g.panel || g.ended) return;
    if (e.code === 'F9' || e.code === 'Backquote' || e.code === 'Backslash' || e.code === 'Slash') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (this.unlocked) this.show(); else this.showGate();
    } else if (this.unlocked && e.code === 'KeyF' && !e.repeat) this.setFly(!this.s.fly);
    else if (this.unlocked && e.code === 'KeyN' && !e.repeat) { this.s.noclip = !this.s.noclip; this.note(`Noclip ${this.s.noclip ? 'ON' : 'OFF'}`); this.sync(); }
  }
  freezeInput() {
    const g = this.g;
    g.panel = 'admin'; g.mouseDown = false; g.aiming = false; g.keys = {};
    if (document.pointerLockElement) document.exitPointerLock();
  }
  showGate() { this.freezeInput(); this.gate = true; this.gateEl.style.display = 'flex'; this.pw.value = ''; this.gateMsg.textContent = ''; setTimeout(() => this.pw.focus(), 30); }
  tryUnlock() {
    if (hash(this.pw.value) === PASSWORD_HASH) {
      this.unlocked = true;
      try { sessionStorage.setItem('dt_admin', '1'); } catch (e) { /* ignore */ }
      this.gateEl.style.display = 'none'; this.gate = false; this.show();
    } else { this.gateMsg.textContent = 'Wrong password'; this.pw.value = ''; }
  }
  show() { this.freezeInput(); this.open = true; this.root.style.display = 'block'; this.sync(); }
  close() {
    this.open = false; this.gate = false;
    this.root.style.display = 'none'; this.gateEl.style.display = 'none';
    if (this.g.panel === 'admin') this.g.panel = null;
    this.g.lock();
  }
  lockPanel() { this.unlocked = false; try { sessionStorage.removeItem('dt_admin'); } catch (e) { /* ignore */ } this.close(); }

  // ------------------------------------------------------------ interface
  build() {
    const css = document.createElement('style');
    css.textContent = `
    #adm,#adm-gate{font:13px/1.35 system-ui,sans-serif;color:#f2ead8;z-index:9999}
    #adm{position:fixed;top:0;right:0;bottom:0;width:330px;background:#1b1713ee;border-left:2px solid #c9a24a;overflow-y:auto;padding:10px 12px;display:none}
    #adm h2{margin:0 0 2px;font-size:18px;color:#e0b84f}
    #adm h3{margin:12px 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#c9a24a;border-bottom:1px solid #fff2;padding-bottom:2px}
    #adm label.t{display:flex;align-items:center;gap:6px;margin:2px 0;cursor:pointer}
    #adm button{margin:2px 3px 2px 0;padding:4px 8px;background:#3a2f22;color:#f2ead8;border:1px solid #c9a24a88;border-radius:5px;cursor:pointer}
    #adm button:hover{background:#5a4528}
    #adm select,#adm input[type=range]{width:100%;margin:2px 0}
    #adm small{opacity:.7}
    #adm-gate{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:#000a}
    #adm-gate div{background:#1b1713;border:2px solid #c9a24a;border-radius:10px;padding:18px 22px;text-align:center}
    #adm-gate input{padding:6px 10px;margin:8px 0;border-radius:6px;border:1px solid #c9a24a;background:#0e0c09;color:#fff}
    #adm-gate button{padding:6px 14px;background:#c9a24a;border:0;border-radius:6px;font-weight:700;cursor:pointer}`;
    document.head.appendChild(css);

    this.gateEl = document.createElement('div'); this.gateEl.id = 'adm-gate';
    const box = document.createElement('div');
    const title = document.createElement('div'); title.textContent = 'Admin password'; title.style.fontWeight = '700';
    this.pw = document.createElement('input'); this.pw.type = 'password'; this.pw.autocomplete = 'off';
    const ok = document.createElement('button'); ok.textContent = 'Unlock'; ok.onclick = () => this.tryUnlock();
    this.gateMsg = document.createElement('div'); this.gateMsg.style.color = '#ff7a6a'; this.gateMsg.style.minHeight = '18px';
    const hint = document.createElement('small'); hint.textContent = 'Esc to cancel';
    box.append(title, this.pw, document.createElement('br'), ok, this.gateMsg, hint);
    this.gateEl.append(box);

    const r = this.root = document.createElement('div'); r.id = 'adm';
    this.refs = [];
    const h2 = document.createElement('h2'); h2.textContent = 'Admin panel'; r.append(h2);
    const tip = document.createElement('small'); tip.textContent = 'F9 or ` closes · F = fly · N = noclip. Solo: the game pauses while this is open.'; r.append(tip);

    const sec = t => { const h = document.createElement('h3'); h.textContent = t; r.append(h); };
    const btn = (t, fn) => { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; r.append(b); return b; };
    const tog = (t, key, fn) => {
      const l = document.createElement('label'); l.className = 't';
      const c = document.createElement('input'); c.type = 'checkbox';
      c.onchange = () => { if (fn) fn(c.checked); else this.s[key] = c.checked; };
      l.append(c, document.createTextNode(t)); r.append(l);
      this.refs.push(() => { c.checked = !!this.s[key]; });
    };
    const sld = (t, key, min, max, step, fmt) => {
      const l = document.createElement('div'); const lab = document.createElement('span');
      const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step;
      const show = () => { lab.textContent = `${t}: ${fmt ? fmt(this.s[key]) : this.s[key]}`; };
      i.oninput = () => { this.s[key] = parseFloat(i.value); show(); };
      l.append(lab, i); r.append(l);
      this.refs.push(() => { i.value = this.s[key]; show(); });
    };
    const sel = (t, opts, fn, init) => {
      const l = document.createElement('div'); l.textContent = t;
      const s = document.createElement('select');
      for (const [v, name] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = name; s.append(o); }
      if (init != null) s.value = init;
      s.onchange = () => fn(s.value);
      l.append(s); r.append(l); return s;
    };

    sec('You');
    tog('God mode (no damage)', 'god');
    tog('Infinite stamina', 'stamina');
    tog('Infinite ammo', 'ammo');
    tog('Rapid fire + instant reload', 'rapid');
    tog('Infinite cash', 'cash');
    sel('Damage multiplier', [[1, '1x'], [3, '3x'], [10, '10x'], [100, '100x'], [1000, '1000x (one-shot)']], v => { this.s.dmgMul = +v; }, 1);
    btn('Heal', () => this.heal()); btn('Revive', () => this.revive());
    btn('+$1,000', () => this.addCash(1000)); btn('+$100,000', () => this.addCash(100000));
    btn('+5 bandages', () => this.bandages()); btn('+200 ammo', () => this.giveAmmo());
    btn('+1000 tickets', () => this.tickets(1000)); btn('Unlock all classes + trains', () => this.unlockAll());

    sec('Movement');
    tog('Fly (F)', 'fly', v => this.setFly(v));
    sld('Fly speed', 'flySpeed', 5, 120, 1);
    tog('Noclip — walk through walls (N)', 'noclip');
    sld('Walk speed', 'speedMul', 1, 6, 0.25, v => v + 'x');
    sld('Jump power', 'jumpMul', 1, 4, 0.25, v => v + 'x');
    tog('Low gravity', 'lowGrav');
    tog('Spin (friends see it)', 'spin');

    sec('Weapons');
    const ws = sel('Give a weapon', Object.entries(WEAPONS).map(([id, w]) => [id, w.name]), () => {}, 'revolver');
    btn('Give selected', () => this.giveWeapon(ws.value));

    sec('Teleport');
    btn('To train', () => this.tpTrain());
    for (const lm of LANDMARKS) btn(lm.name, () => this.tp(6, 1.5, lm.z));
    btn('+300 m', () => this.tpOffset(300)); btn('-300 m', () => this.tpOffset(-300));

    sec('Train (host / solo)');
    tog('Infinite fuel', 'infFuel');
    sld('Top speed', 'trainMul', 1, 4, 0.25, v => v + 'x');
    btn('Refuel', () => this.refuel()); btn('Stop now', () => this.stopTrain());
    btn('Train -500 m', () => this.moveTrain(-500)); btn('Train +500 m', () => this.moveTrain(500)); btn('Train +1500 m', () => this.moveTrain(1500));

    sec('Zombies (host / solo)');
    const zt = sel('Type', Object.entries(ZOMBIES).map(([id, z]) => [id, z.name]), () => {}, 'shambler');
    let count = 10;
    const zc = sel('How many', [[1, '1'], [5, '5'], [10, '10'], [25, '25'], [50, '50']], v => { count = +v; }, 10);
    btn('Spawn around me', () => this.spawnHorde(zt.value, count, 'me'));
    btn('Spawn on my friends', () => this.spawnHorde(zt.value, count, 'friends'));
    btn('Explode friends', () => this.boomFriends());
    btn('Kill all zombies', () => this.killAll());
    tog('Freeze zombies', 'freezeZ');

    sec('World');
    btn('Noon', () => this.timeOfDay(12)); btn('Midnight', () => this.timeOfDay(0));
    tog('Freeze time of day', 'freezeTime');
    tog('Full bright', 'bright');
    tog('No fog', 'noFog');

    sec('Panel');
    btn('Close', () => this.close());
    btn('Lock panel (ask password again)', () => this.lockPanel());

    document.body.append(this.gateEl, r);
  }
  sync() { for (const f of this.refs) f(); }
}
