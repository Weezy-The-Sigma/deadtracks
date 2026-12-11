// ============================================================
// Dead Tracks — menus, HUD, backpack and shop panels
// ============================================================
import {
  DIFFICULTIES, CLASSES, TRAINS, UPGRADES, upgradeCost, WEAPONS, AMMO, ITEMS, LANDMARKS, TRACK_LENGTH as TL, START_Z, SUPPLIES, MAX_WEAPONS,
} from './data.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const km = m => (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m');

export class UI {
  constructor(save, audio, net) {
    this.save = save; this.audio = audio; this.net = net; this.game = null;
    this.mpStatus = ''; this.mpBusy = false;
    net.on((m, from) => this.onNet(m, from));
    this.tab = 'play';
    this.sel = { ...save.data.last };
    this.sens = 1;
    try { const s = parseFloat(localStorage.getItem('deadtracks_sens')); if (!isNaN(s)) this.sens = s; } catch (e) { /* ignore */ }
    this.promptHtml = null;
    this.hotbarKey = '';

    document.querySelectorAll('.menu-tabs [data-tab]').forEach(b => b.addEventListener('click', () => {
      this.tab = b.dataset.tab; this.audio.init(); this.audio.click(); this.renderMenu();
    }));
    $('#menu-body').addEventListener('click', e => this.onMenuClick(e));
    $('#menu-body').addEventListener('change', e => {
      if (e.target.id === 'mp-name') { this.net.setName(e.target.value); e.target.value = this.net.name; }
    });
    $('#menu-body').addEventListener('keydown', e => {
      if (e.target.id === 'mp-code' && e.key === 'Enter') this.mpJoin();
    });
    $('#panel').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b || !this.game) return;
      this.game.uiAction(b.dataset.act, b.dataset.a, b.dataset.b, b.dataset.id);
    });
    $('#resume-btn').addEventListener('click', () => this.game.setPaused(false));
    $('#quit-btn').addEventListener('click', () => { this.showPause(false); this.game.quit(); });
    $('#end-menu').addEventListener('click', () => { $('#end').classList.add('hidden'); this.showMenu(); });
    $('#end-again').addEventListener('click', () => { $('#end').classList.add('hidden'); this.startRun(); });
    const vol = $('#vol'), sens = $('#sens');
    vol.value = this.audio.volume; sens.value = this.sens;
    vol.addEventListener('input', () => this.audio.setVolume(parseFloat(vol.value)));
    sens.addEventListener('input', () => {
      this.sens = parseFloat(sens.value);
      try { localStorage.setItem('deadtracks_sens', String(this.sens)); } catch (e) { /* ignore */ }
    });
  }

  // ---------------------------------------------------------- main menu
  showMenu() {
    $('#hud').classList.add('hidden');
    $('#menu').classList.remove('hidden');
    this.renderMenu();
  }

  renderMenu() {
    const d = this.save.data;
    $('#tix').textContent = d.tickets;
    document.querySelectorAll('.menu-tabs [data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === this.tab));
    let h = '';
    if (this.tab === 'play') h = this.playTab();
    else if (this.tab === 'mp') h = this.mpTab();
    else if (this.tab === 'depot') h = this.depotTab();
    else h = this.guideTab();
    $('#menu-body').innerHTML = h;
    $('#mp-dot').classList.toggle('hidden', !this.net.role);
  }

  // ---------------------------------------------------------- multiplayer lobby
  mpTab() {
    const n = this.net, s = this.sel;
    const cls = CLASSES.find(c => c.id === s.cls) || CLASSES[0];
    const status = this.mpStatus ? `<p class="mp-status ${this.mpStatusBad ? 'bad' : ''}">${esc(this.mpStatus)}</p>` : '';
    const players = n.lobbyList().map(p => `<li><span class="pdot"></span>${esc(p.name)}${p.host ? ' <span class="tag">host</span>' : ''}${p.name === n.name && n.role === 'client' ? ' <span class="tag">you</span>' : ''}</li>`).join('');
    if (n.role === 'host') {
      const df = DIFFICULTIES[s.difficulty], tr = TRAINS.find(t => t.id === s.train);
      const count = n.lobbyList().length;
      return `<section class="mp"><h3>Your room</h3>
        <div class="room"><div><div class="dim">Room code. Share it with friends.</div><div class="code">${n.code}</div></div>
          <button class="ghost" data-mp="copy">Copy code</button></div>
        <h4>Crew (${count}/4)</h4><ul class="plist">${players}</ul>
        <p class="dim">Difficulty <b>${df.name}</b> · Train <b>${tr ? tr.name : ''}</b> · Your class <b>${cls.name}</b>. Change these on the Ride Out tab.</p>
        ${status}
        <div class="mp-btns"><button class="big" data-mp="start">Start the ride</button><button class="ghost" data-mp="leave">Close room</button></div>
        <p class="dim small">Friends can also join after the ride has started.</p></section>`;
    }
    if (n.role === 'client') {
      return `<section class="mp"><h3>Joined room ${n.code}</h3>
        <h4>Crew</h4><ul class="plist">${players}</ul>
        <p>Waiting for the host to start the ride… <span class="dim">Your class: <b>${cls.name}</b> (change it on the Ride Out tab).</span></p>
        ${status}
        <div class="mp-btns"><button class="ghost" data-mp="leave">Leave room</button></div></section>`;
    }
    return `<section class="mp"><h3>Ride with friends</h3>
      <p>Play co-op with up to 4 players. One person hosts and shares a 5-letter code, and everyone else joins with it. Each player keeps their own backpack, cash, weapons and class. The train, its fuel and the cargo hold are shared. If you die, you respawn on the train and lose half your cash.</p>
      <label class="mp-name">Your name <input id="mp-name" maxlength="16" value="${esc(n.name)}"></label>
      <div class="mp-grid">
        <div class="mp-card"><h4>Host a game</h4><p class="dim">You pick the difficulty and train. Your computer runs the world, so the host should have the fastest computer.</p>
          <button class="big" data-mp="host" ${this.mpBusy ? 'disabled' : ''}>Host game</button></div>
        <div class="mp-card"><h4>Join a game</h4><p class="dim">Type the code your friend sees on their screen.</p>
          <div class="join-row"><input id="mp-code" maxlength="5" placeholder="ABCDE" autocomplete="off" spellcheck="false"><button class="big" data-mp="join" ${this.mpBusy ? 'disabled' : ''}>Join</button></div></div>
      </div>
      ${status}
      <p class="dim small">Players connect directly to each other through the free PeerJS matchmaking service. Some school and office networks block this. Use the same kind of network or a home connection if joining fails.</p></section>`;
  }

  setMpStatus(text, bad = false) {
    this.mpStatus = text; this.mpStatusBad = bad;
    this.mpRefresh(true);
  }

  mpRefresh(force) {
    if ($('#menu').classList.contains('hidden') || this.tab !== 'mp') return;
    const a = document.activeElement;
    if (!force && a && a.tagName === 'INPUT') return;
    this.renderMenu();
  }

  async mpHost() {
    const nameEl = $('#mp-name');
    if (nameEl) this.net.setName(nameEl.value);
    this.mpBusy = true; this.setMpStatus('Opening a room…');
    try {
      await this.net.host();
      this.mpBusy = false; this.setMpStatus('');
    } catch (err) {
      this.mpBusy = false; this.setMpStatus(err.message, true);
    }
  }

  async mpJoin() {
    const nameEl = $('#mp-name'), codeEl = $('#mp-code');
    if (nameEl) this.net.setName(nameEl.value);
    const code = codeEl ? codeEl.value : '';
    this.mpBusy = true; this.setMpStatus('Connecting…');
    try {
      await this.net.join(code);
      const cls = CLASSES.find(c => c.id === this.sel.cls) || CLASSES[0];
      this.net.send({ t: 'hello', name: this.net.name, color: cls.color });
      this.mpBusy = false; this.setMpStatus('');
    } catch (err) {
      this.mpBusy = false; this.setMpStatus(err.message, true);
    }
  }

  broadcastLobby() {
    this.net.broadcast({ t: 'lobby', players: this.net.lobbyList() });
  }

  onNet(m, from) {
    const n = this.net, g = this.game;
    switch (m.t) {
      case 'hello': {
        if (n.role !== 'host') return;
        const name = String(m.name || 'Player').slice(0, 16);
        const color = /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#8b6b4a';
        n.players.set(from, { name, color, inGame: false });
        this.broadcastLobby();
        this.mpRefresh();
        if (g && g.running && g.isHost && !g.ended) g.mp.sendStart(from);
        break;
      }
      case '_leave':
        if (n.role !== 'host') return;
        this.broadcastLobby();
        this.mpRefresh();
        if (g && g.running && g.isHost) { g.mp.removeRemote(from); this.notify(`${m.name} disconnected`, 'warn'); }
        break;
      case 'lobby': n.lobby = m.players || []; this.mpRefresh(); break;
      case 'full': this.setMpStatus('That game is full (4 players max).', true); n.leave(); break;
      case 'start': this.startClient(m); break;
      case '_hostleft':
        if (g && g.running && !g.ended) g.end(!!g.player.safe, 'Lost connection to the host', true);
        this.setMpStatus('The host closed the room.', true);
        break;
    }
  }

  startClient(m) {
    $('#menu').classList.add('hidden');
    $('#end').classList.add('hidden');
    this.closePanel();
    this.audio.init();
    this.game.start({
      difficulty: m.difficulty, cls: this.sel.cls, train: m.train, mode: 'client', net: this.net,
      seed: m.seed, cargoCap: m.cargoCap, maxFuel: m.maxFuel,
    });
  }

  playTab() {
    const d = this.save.data, s = this.sel;
    const diffs = Object.values(DIFFICULTIES).map(df => `
      <button class="card diff ${s.difficulty === df.id ? 'sel' : ''}" data-pick="difficulty" data-id="${df.id}" style="--accent:${df.color}">
        <div class="card-title">${df.name}</div>
        <div class="card-desc">${df.desc}</div>
        <div class="chips"><span>Tickets ×${df.reward}</span>${d.best[df.id] ? `<span>Best ${km(d.best[df.id])}</span>` : ''}${d.wins[df.id] ? `<span class="good">${d.wins[df.id]} win${d.wins[df.id] > 1 ? 's' : ''}</span>` : ''}</div>
      </button>`).join('');
    const classes = CLASSES.map(c => {
      const owned = d.classes.includes(c.id);
      return `<div class="card cls ${owned ? '' : 'locked'} ${s.cls === c.id ? 'sel' : ''}" ${owned ? `data-pick="cls" data-id="${c.id}"` : ''} style="--accent:${c.color}">
        <div class="swatch" style="background:${c.color}"></div>
        <div class="card-title">${c.name}</div>
        <div class="card-desc">${c.desc}</div>
        ${owned ? '' : `<button class="buy" data-unlock="class" data-id="${c.id}" ${d.tickets < c.cost ? 'disabled' : ''}>Unlock · ${c.cost} tickets</button>`}
      </div>`;
    }).join('');
    const trains = TRAINS.map(t => {
      const owned = d.trains.includes(t.id);
      const u = this.save.upg(t.id);
      const lv = u.engine + u.boiler + u.firebox + u.cargo;
      return `<div class="card train ${owned ? '' : 'locked'} ${s.train === t.id ? 'sel' : ''}" ${owned ? `data-pick="train" data-id="${t.id}"` : ''} style="--accent:#${t.trim.toString(16).padStart(6, '0')}">
        <div class="card-title">${t.name} ${lv ? `<span class="lv">+${lv}</span>` : ''}</div>
        <div class="card-desc">${t.desc}</div>
        ${this.bar('Speed', t.speed * (1 + 0.1 * u.engine), 26)}
        ${this.bar('Fuel tank', t.tank * (1 + 0.2 * u.boiler), 300)}
        ${this.bar('Cargo', t.cargo + 4 * u.cargo, 36)}
        ${owned ? '' : `<button class="buy" data-unlock="train" data-id="${t.id}" ${d.tickets < t.cost ? 'disabled' : ''}>Unlock · ${t.cost} tickets</button>`}
      </div>`;
    }).join('');
    const touch = matchMedia('(pointer: coarse)').matches;
    return `
      <section><h3>Difficulty</h3><div class="cards four">${diffs}</div></section>
      <section><h3>Class</h3><div class="cards">${classes}</div></section>
      <section><h3>Train</h3><div class="cards three">${trains}</div></section>
      <div class="ride">
        ${this.net.role === 'client'
          ? `<button id="ride-btn" class="big" disabled>Waiting for host</button><span class="dim">You're in room ${this.net.code}. The host starts the ride.</span>`
          : `<button id="ride-btn" class="big" data-ride="1">${this.net.role === 'host' ? `Ride out with ${this.net.lobbyList().length} player${this.net.lobbyList().length > 1 ? 's' : ''}` : 'Ride out'}</button>`}
        <span class="dim">${touch ? 'Dead Tracks needs a keyboard and mouse.' : 'Click the game to lock your mouse · Esc to pause'}</span>
      </div>`;
  }

  bar(label, v, max) {
    return `<div class="stat"><span>${label}</span><div class="stat-bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div><b>${Math.round(v)}</b></div>`;
  }

  depotTab() {
    const d = this.save.data;
    return `<p class="lead">Spend tickets on permanent upgrades. Every upgrade applies to that train on every future run.</p>` +
      TRAINS.map(t => {
        const owned = d.trains.includes(t.id);
        if (!owned) return `<div class="depot locked"><h4>${t.name}</h4><p class="dim">Locked. Unlock it on the Ride Out tab for ${t.cost} tickets.</p></div>`;
        const u = this.save.upg(t.id);
        const rows = UPGRADES.map(up => {
          const lvl = u[up.id], max = lvl >= up.max, cost = upgradeCost(up, lvl, t);
          const pips = Array.from({ length: up.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
          return `<div class="up-row"><div><b>${up.name}</b><span class="dim"> ${up.desc} per level</span></div><div class="pips">${pips}</div>
            ${max ? '<span class="maxed">MAX</span>' : `<button class="buy" data-upgrade="${up.id}" data-train="${t.id}" ${d.tickets < cost ? 'disabled' : ''}>${cost} tickets</button>`}</div>`;
        }).join('');
        return `<div class="depot"><h4>${t.name}</h4>${rows}</div>`;
      }).join('') +
      `<div class="danger-zone"><button class="ghost" data-reset="1">Reset all progress</button></div>`;
  }

  guideTab() {
    return `<div class="guide">
      <div><h4>Goal</h4><p>Drive your train 6 km west from Dust Junction to <b>Haven Valley</b>. Keep it fuelled, keep yourself alive, and get rich on the way.</p>
      <h4>The train</h4><p>Press <kbd>E</kbd> at the lever in the cab to drive. Use <kbd>W</kbd>/<kbd>S</kbd> for the throttle and <kbd>Space</kbd> to brake. Burn <b>coal, firewood and oil cans</b> by pressing <kbd>E</kbd> at the glowing furnace. If you leave the lever with the throttle open, the train keeps going without you.</p>
      <h4>Loot and money</h4><p>Search houses, wagons and towns for trinkets. You can also bag zombie bodies (2–3 slots each). Sell everything at a <b>Trading Post</b> and spend the cash at the <b>Gunsmith</b> next door. Store extra loot in the train's cargo car. You can sell cargo whenever the train is parked near the shop.</p>
      <h4>Night</h4><p>Zombies are faster and more numerous at night. Howlers only come out after dark. Your train's headlight and your lantern help, but it's safest to keep moving.</p></div>
      <div><h4>Controls</h4><table>
        <tr><td><kbd>W A S D</kbd></td><td>Move</td></tr><tr><td><kbd>Shift</kbd></td><td>Sprint</td></tr>
        <tr><td><kbd>Space</kbd></td><td>Jump / brake while driving</td></tr><tr><td>Mouse</td><td>Look</td></tr>
        <tr><td>Left click</td><td>Shoot / swing</td></tr><tr><td>Right click</td><td>Aim</td></tr>
        <tr><td><kbd>R</kbd></td><td>Reload</td></tr><tr><td><kbd>E</kbd></td><td>Interact / pick up / drive</td></tr>
        <tr><td><kbd>Tab</kbd></td><td>Backpack &amp; cargo</td></tr><tr><td><kbd>H</kbd></td><td>Use bandage</td></tr>
        <tr><td><kbd>1</kbd>–<kbd>5</kbd> / wheel</td><td>Switch weapon</td></tr><tr><td><kbd>T</kbd></td><td>Train whistle</td></tr>
        <tr><td><kbd>Esc</kbd></td><td>Pause</td></tr></table>
      <h4>Tickets</h4><p>Every run earns tickets based on distance travelled and zombies killed. Reaching Haven Valley earns a big bonus. Harder difficulties multiply the reward. Spend tickets on classes, trains and upgrades.</p></div>
    </div>`;
  }

  onMenuClick(e) {
    const d = this.save.data;
    this.audio.init();
    const mpBtn = e.target.closest('[data-mp]');
    if (mpBtn) {
      const a = mpBtn.dataset.mp;
      if (a === 'host') this.mpHost();
      else if (a === 'join') this.mpJoin();
      else if (a === 'leave') { this.net.leave(); this.setMpStatus(''); }
      else if (a === 'start') this.startRun();
      else if (a === 'copy') {
        try { navigator.clipboard.writeText(this.net.code); this.setMpStatus('Code copied!'); } catch (err) { /* ignore */ }
      }
      return;
    }
    const unlock = e.target.closest('[data-unlock]');
    if (unlock) {
      e.stopPropagation();
      const id = unlock.dataset.id;
      const item = unlock.dataset.unlock === 'class' ? CLASSES.find(c => c.id === id) : TRAINS.find(t => t.id === id);
      if (d.tickets >= item.cost) {
        d.tickets -= item.cost;
        (unlock.dataset.unlock === 'class' ? d.classes : d.trains).push(id);
        this.sel[unlock.dataset.unlock === 'class' ? 'cls' : 'train'] = id;
        this.save.store(); this.audio.cash();
      }
      this.renderMenu(); return;
    }
    const upg = e.target.closest('[data-upgrade]');
    if (upg) {
      const t = TRAINS.find(x => x.id === upg.dataset.train), up = UPGRADES.find(x => x.id === upg.dataset.upgrade);
      const u = this.save.upg(t.id), cost = upgradeCost(up, u[up.id], t);
      if (d.tickets >= cost && u[up.id] < up.max) { d.tickets -= cost; u[up.id]++; this.save.store(); this.audio.cash(); }
      this.renderMenu(); return;
    }
    if (e.target.closest('[data-reset]')) {
      if (confirm('Reset all tickets, unlocks and upgrades? This cannot be undone.')) { this.save.reset(); this.sel = { ...this.save.data.last }; this.renderMenu(); }
      return;
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) { this.sel[pick.dataset.pick] = pick.dataset.id; this.audio.click(); this.renderMenu(); return; }
    if (e.target.closest('[data-ride]')) this.startRun();
  }

  startRun() {
    const d = this.save.data;
    if (this.net.role === 'client') { this.tab = 'mp'; this.renderMenu(); $('#menu').classList.remove('hidden'); return; }
    if (!d.classes.includes(this.sel.cls)) this.sel.cls = 'drifter';
    if (!d.trains.includes(this.sel.train)) this.sel.train = 'rattler';
    d.last = { ...this.sel };
    this.save.store();
    $('#menu').classList.add('hidden');
    this.audio.init();
    const host = this.net.role === 'host';
    this.game.start({ difficulty: this.sel.difficulty, cls: this.sel.cls, train: this.sel.train, mode: host ? 'host' : 'solo', net: host ? this.net : null });
  }

  // ---------------------------------------------------------- HUD
  startHud(g) {
    $('#hud').classList.remove('hidden');
    $('#notes').innerHTML = '';
    $('#prompt').innerHTML = ''; this.promptHtml = '';
    this.hotbarKey = '';
    $('#route-labels').innerHTML = LANDMARKS.map(l => `<div class="route-mark ${l.type}" style="left:${(l.z / TL) * 100}%"><i></i><span>${esc(l.name)}</span></div>`).join('');
    $('#train-name').textContent = g.train.def.name;
    $('#class-name').textContent = g.cls.name + ' · ' + g.diff.name;
    this.updateHud(g);
  }

  updateHud(g) {
    const p = g.player, t = g.train;
    $('#hp-fill').style.width = (p.hp / p.maxHp) * 100 + '%';
    $('#hp-text').textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    $('#st-fill').style.width = (p.stamina / p.maxStamina) * 100 + '%';
    const h = g.hours, hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 15) * 15;
    $('#clock').innerHTML = `Day ${g.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${g.isNight ? '<span class="night">NIGHT</span>' : ''}`;
    $('#cash').textContent = '$' + p.cash;
    $('#bag').textContent = `Backpack ${g.bagUsed()}/${p.slots}`;
    const bandages = p.backpack.filter(i => i === 'bandage').length;
    $('#bandages').textContent = `Bandages ${bandages}`;
    // weapon
    const id = g.weaponId, w = WEAPONS[id];
    $('#wpn-name').textContent = w.name;
    if (w.type === 'gun') {
      $('#ammo').innerHTML = p.reloadT > 0 ? '<span class="dim">Reloading…</span>' : `<b>${p.mag[id] || 0}</b> / ${p.ammo[w.ammo]}`;
    } else $('#ammo').innerHTML = '<span class="dim">Melee</span>';
    const key = p.weapons.join(',') + '|' + p.cur;
    if (key !== this.hotbarKey) {
      this.hotbarKey = key;
      $('#hotbar').innerHTML = p.weapons.map((wid, i) => `<div class="slot ${i === p.cur ? 'on' : ''}"><kbd>${i + 1}</kbd>${WEAPONS[wid].name}</div>`).join('');
    }
    // train
    const mph = Math.abs(t.speed) * 2.237;
    $('#t-speed').textContent = `${Math.round(mph)} mph${t.speed < -0.2 ? ' (reverse)' : ''}`;
    $('#fuel-fill').style.width = (t.fuel / t.maxFuel) * 100 + '%';
    $('#fuel-fill').classList.toggle('low', t.fuel < t.maxFuel * 0.2);
    $('#fuel-text').textContent = `${Math.round(t.fuel)} / ${t.maxFuel}`;
    $('#throttle-fill').style.height = Math.max(0, t.throttle) * 100 + '%';
    $('#throttle-rev').style.height = Math.max(0, -t.throttle) / 0.4 * 30 + '%';
    $('#t-throttle').textContent = `Throttle ${Math.round(t.throttle * 100)}%`;
    $('#t-cargo').textContent = `Cargo ${g.cargoUsed()}/${t.cargoCap}`;
    const gap = Math.hypot(p.pos.x, p.pos.z - t.z);
    $('#t-dist').textContent = p.rideTrain || p.driving ? 'You are aboard' : `Train is ${Math.round(gap)} m away`;
    $('#t-dist').classList.toggle('warn', gap > 50);
    $('#train-panel').classList.toggle('driving', p.driving);
    // route
    $('#route-fill').style.width = (Math.max(g.maxZ, 0) / TL) * 100 + '%';
    $('#route-train').style.left = (t.z / TL) * 100 + '%';
    $('#route-player').style.left = (Math.max(0, p.pos.z) / TL) * 100 + '%';
    $('#route-text').textContent = `${km(Math.max(0, TL - p.pos.z))} to Haven Valley`;
    $('#vignette').style.opacity = p.hp < p.maxHp * 0.3 ? 0.35 + Math.sin(g.time * 5) * 0.1 : 0;
    // co-op crew list
    if (g.mp) {
      const rows = g.mp.crew().map(c => `<div class="crew-row"><span class="pdot" style="background:${esc(c.color)}"></span><span class="cname">${esc(c.name)}</span>
        <span class="chp"><i style="width:${Math.round(c.hp * 100)}%"></i></span><span class="dim">${c.dead ? 'down' : c.safe ? 'safe' : Math.round(c.dist) + ' m'}</span></div>`).join('');
      $('#crew').innerHTML = rows;
      if (p.dead) $('#t-dist').textContent = `Respawning in ${Math.ceil(p.respawnT)}s…`;
    } else $('#crew').innerHTML = '';
  }

  setPrompt(html) {
    if (html === this.promptHtml) return;
    this.promptHtml = html;
    const el = $('#prompt');
    el.innerHTML = html;
    el.classList.toggle('show', !!html);
  }

  notify(text, type = '') {
    const el = document.createElement('div');
    el.className = 'note ' + type;
    el.textContent = text;
    const box = $('#notes');
    box.appendChild(el);
    while (box.children.length > 5) box.removeChild(box.firstChild);
    setTimeout(() => el.classList.add('out'), type === 'tip' ? 6500 : 3500);
    setTimeout(() => el.remove(), type === 'tip' ? 7200 : 4200);
  }

  banner(title, sub) {
    const el = $('#banner');
    el.innerHTML = `<div class="b-title">${esc(title)}</div><div class="b-sub">${esc(sub || '')}</div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  flashDamage() {
    const el = $('#hurt');
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }

  hitmarker(head) {
    const el = $('#hitmarker');
    el.classList.toggle('head', head);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  showPause(v) {
    $('#pause').classList.toggle('hidden', !v);
    const g = this.game;
    $('#pause-note').textContent = g && g.mp
      ? (g.isHost ? 'Co-op: the game keeps running while paused. Ending the run ends it for everyone.' : 'Co-op: the game keeps running while paused. Leaving earns tickets for your distance.')
      : 'Abandoning still earns tickets for the distance you covered.';
    $('#quit-btn').textContent = g && g.isHost ? 'End run for everyone' : g && g.mp ? 'Leave the ride' : 'Abandon run';
    if (v) this.showClickHint(false);
  }

  showClickHint(v) {
    $('#click-hint').classList.toggle('hidden', !v);
  }

  // ---------------------------------------------------------- panels
  openPanel(kind, data) {
    this.panelKind = kind; this.panelData = data;
    $('#panel').classList.remove('hidden');
    this.refreshPanel();
  }
  closePanel() {
    this.panelKind = null;
    $('#panel').classList.add('hidden');
    $('#panel').innerHTML = '';
  }
  refreshPanel() {
    if (!this.panelKind || !this.game) return;
    const g = this.game;
    let h = '';
    if (this.panelKind === 'inventory') h = this.inventoryPanel(g);
    else if (this.panelKind === 'trade') h = this.tradePanel(g, this.panelData);
    else if (this.panelKind === 'gun') h = this.gunPanel(g, this.panelData);
    $('#panel').innerHTML = `<div class="panel-box">${h}</div>`;
  }

  group(list) {
    const m = new Map();
    for (const id of list) m.set(id, (m.get(id) || 0) + 1);
    return [...m.entries()].sort((a, b) => ITEMS[b[0]].value - ITEMS[a[0]].value);
  }

  itemCell(id, n) {
    const d = ITEMS[id];
    return `<span class="dot" style="background:#${d.color.toString(16).padStart(6, '0')}"></span><span class="ibox"><span class="iname">${d.name}${n > 1 ? ` <b>×${n}</b>` : ''}</span><span class="tag ${d.cat}">${d.cat}${d.size > 1 ? ` · ${d.size} slots` : ''}</span></span>`;
  }

  head(title, sub, g) {
    return `<div class="panel-head"><div><h2>${esc(title)}</h2>${sub ? `<div class="dim">${sub}</div>` : ''}</div>
      <div class="cash-big">$${g.player.cash}</div><button class="ghost" data-act="close">Close <kbd>E</kbd></button></div>`;
  }

  inventoryPanel(g) {
    const p = g.player, t = g.train, near = g.cargoReachable();
    const bag = this.group(p.backpack).map(([id, n]) => {
      const d = ITEMS[id];
      return `<div class="row">${this.itemCell(id, n)}<span class="price">$${g.sellPrice(id)}</span>
        <span class="acts">${d.cat === 'supply' ? `<button data-act="use" data-id="${id}">Use</button>` : ''}
        ${near ? `<button data-act="tocargo" data-id="${id}">To cargo →</button>` : ''}
        <button class="ghost" data-act="drop" data-id="${id}">Drop</button></span></div>`;
    }).join('') || '<div class="empty">Your backpack is empty. Loot houses, wagons and zombie bodies.</div>';
    const cargo = near ? (this.group(t.cargo).map(([id, n]) => `<div class="row">${this.itemCell(id, n)}<span class="price">$${g.sellPrice(id)}</span>
        <span class="acts"><button data-act="tobag" data-id="${id}">← Take</button></span></div>`).join('') || '<div class="empty">The cargo hold is empty.</div>')
      : '<div class="empty">Get closer to your train to use the cargo hold.</div>';
    const ammo = Object.entries(AMMO).map(([k, a]) => `<span>${a.name}: <b>${p.ammo[k]}</b></span>`).join('');
    return this.head('Backpack', `Cargo value: $${t.cargo.reduce((s, id) => s + g.sellPrice(id), 0)} · Backpack value: $${p.backpack.reduce((s, id) => s + g.sellPrice(id), 0)}`, g) +
      `<div class="cols">
        <div class="col"><h3>Backpack <span class="dim">${g.bagUsed()}/${p.slots} slots</span></h3><div class="list">${bag}</div>
          ${near ? '<button class="wide" data-act="storeall">Store all loot in cargo →</button>' : ''}</div>
        <div class="col"><h3>${esc(t.def.name)} cargo <span class="dim">${g.cargoUsed()}/${t.cargoCap} slots</span></h3><div class="list">${cargo}</div></div>
      </div><div class="panel-foot">${ammo}<span>Weapons: <b>${p.weapons.length}/${MAX_WEAPONS}</b></span></div>`;
  }

  tradePanel(g, s) {
    const p = g.player, t = g.train, near = g.trainNearShop(s);
    const sellRows = (list, src) => this.group(list).map(([id, n]) => `<div class="row">${this.itemCell(id, n)}<span class="price">$${g.sellPrice(id)}</span>
        <span class="acts"><button data-act="sell" data-a="${src}" data-b="1" data-id="${id}">Sell 1</button>${n > 1 ? `<button data-act="sell" data-a="${src}" data-b="all" data-id="${id}">All $${g.sellPrice(id) * n}</button>` : ''}</span></div>`).join('');
    const bag = sellRows(p.backpack, 'bag') || '<div class="empty">Nothing in your backpack.</div>';
    const cargo = near ? (sellRows(t.cargo, 'cargo') || '<div class="empty">Cargo hold is empty.</div>') : '<div class="empty">Park your train near the station to sell cargo.</div>';
    const supplies = SUPPLIES.map(x => `<div class="row">${this.itemCell(x.id, 1)}<span class="price">$${x.price}</span><span class="acts"><button data-act="buysupply" data-a="${x.id}" ${p.cash < x.price ? 'disabled' : ''}>Buy</button></span></div>`).join('');
    return this.head(s.name, 'Trinkets, bodies, fuel and anything else you drag in.', g) +
      `<div class="cols three">
        <div class="col"><h3>Sell from backpack</h3><div class="list">${bag}</div><button class="wide" data-act="sellvaluables" data-a="bag">Sell all trinkets &amp; bodies</button></div>
        <div class="col"><h3>Sell from cargo</h3><div class="list">${cargo}</div>${near ? '<button class="wide" data-act="sellvaluables" data-a="cargo">Sell all trinkets &amp; bodies</button>' : ''}</div>
        <div class="col"><h3>Buy supplies</h3><div class="list">${supplies}</div></div>
      </div>`;
  }

  gunPanel(g, s) {
    const p = g.player;
    const weapons = Object.entries(WEAPONS).filter(([, w]) => w.price > 0).map(([id, w]) => {
      const owned = p.weapons.includes(id);
      const stats = w.type === 'gun'
        ? `${w.pellets ? `${w.pellets}×${w.dmg}` : w.dmg} dmg · ${w.mag} rounds · ${AMMO[w.ammo].name}`
        : `${w.dmg} dmg melee · ${w.rate}s swing`;
      return `<div class="wcard ${owned ? 'owned' : ''}"><div class="card-title">${w.name}</div><div class="dim">${stats}</div>
        ${owned ? '<span class="maxed">Owned</span>' : `<button data-act="buyweapon" data-a="${id}" ${p.cash < w.price ? 'disabled' : ''}>Buy $${w.price}</button>`}</div>`;
    }).join('');
    const ammo = Object.entries(AMMO).map(([k, a]) => `<div class="row"><span class="dot" style="background:#c9a24a"></span><span class="ibox"><span class="iname">${a.name} ×${a.pack}</span><span class="tag">you have ${p.ammo[k]}</span></span><span class="price">$${a.price}</span>
      <span class="acts"><button data-act="buyammo" data-a="${k}" ${p.cash < a.price ? 'disabled' : ''}>Buy</button></span></div>`).join('');
    const band = SUPPLIES.filter(x => x.id === 'bandage').map(x => `<div class="row">${this.itemCell(x.id, 1)}<span class="price">$${x.price}</span><span class="acts"><button data-act="buysupply" data-a="${x.id}" ${p.cash < x.price ? 'disabled' : ''}>Buy</button></span></div>`).join('');
    return this.head(s.name, `Weapon slots ${p.weapons.length}/${MAX_WEAPONS}`, g) +
      `<div class="wgrid">${weapons}</div>
       <div class="cols"><div class="col"><h3>Ammunition</h3><div class="list">${ammo}</div></div>
       <div class="col"><h3>Medical</h3><div class="list">${band}</div></div></div>`;
  }

  // ---------------------------------------------------------- end screen
  showEnd(r) {
    $('#hud').classList.add('hidden');
    $('#pause').classList.add('hidden');
    const mins = Math.floor(r.time / 60), secs = Math.floor(r.time % 60);
    $('#end-title').textContent = r.win ? 'You made it to Haven Valley!' : 'The line ends here';
    $('#end-title').className = r.win ? 'win' : 'lose';
    $('#end-reason').textContent = `${r.reason} · ${r.difficulty} · ${r.cls} · ${r.train}`;
    $('#end-stats').innerHTML = `
      <div><b>${km(r.dist)}</b><span>Distance</span></div>
      <div><b>${r.kills}</b><span>Zombies killed</span></div>
      <div><b>$${r.earned}</b><span>Cash earned</span></div>
      <div><b>${mins}:${String(secs).padStart(2, '0')}</b><span>Time · Day ${r.days}</span></div>`;
    const b = r.breakdown;
    $('#end-tickets').innerHTML = `+${r.tickets} tickets <span class="dim">(${b.base} distance${b.winBonus ? ` + ${b.winBonus} arrival` : ''} + ${b.killBonus} kills) × ${b.mult}</span>`;
    const client = this.net.role === 'client';
    $('#end-again').classList.toggle('hidden', client);
    $('#end-again').textContent = this.net.role === 'host' ? 'Ride again with crew' : 'Ride again';
    $('#end-menu').textContent = this.net.role ? 'Back to lobby' : 'Main menu';
    if (this.net.role) this.tab = 'mp';
    $('#end').classList.remove('hidden');
  }
}
