// ============================================================
// Dead Tracks — peer-to-peer networking (PeerJS / WebRTC)
// The host's browser runs the game; up to 3 friends join with a room code.
// PeerJS's free public broker is only used to introduce the browsers;
// game traffic then flows directly between them.
// ============================================================
const PREFIX = 'deadtracks-v1-';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_PLAYERS = 4;

function randomCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += LETTERS[(Math.random() * LETTERS.length) | 0];
  return s;
}

export class Net {
  constructor() {
    this.peer = null;
    this.role = null;          // null | 'host' | 'client'
    this.conns = new Map();    // host: peerId -> DataConnection
    this.players = new Map();  // host: peerId -> { name, color, inGame }
    this.lobby = [];           // client: [{ name, color }]
    this.listeners = new Set();
    this.code = null;
    this.myId = null;
    this.hostConn = null;
    this.name = 'Player';
    try { this.name = localStorage.getItem('deadtracks_name') || this.name; } catch (e) { /* ignore */ }
  }

  setName(n) {
    this.name = (n || '').trim().slice(0, 16) || 'Player';
    try { localStorage.setItem('deadtracks_name', this.name); } catch (e) { /* ignore */ }
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  dispatch(msg, from) { for (const fn of [...this.listeners]) fn(msg, from); }
  get available() { return typeof window.Peer === 'function'; }

  host() {
    return new Promise((resolve, reject) => {
      if (!this.available) return reject(new Error('The multiplayer library could not load. Check your internet connection.'));
      const code = randomCode();
      const peer = new window.Peer(PREFIX + code, { debug: 0 });
      let opened = false;
      peer.on('open', () => {
        opened = true;
        this.peer = peer; this.role = 'host'; this.code = code; this.myId = 'host';
        resolve(code);
      });
      peer.on('error', err => {
        if (opened) { this.dispatch({ t: '_error', text: String(err.type || err) }); return; }
        try { peer.destroy(); } catch (e) { /* ignore */ }
        if (err.type === 'unavailable-id') this.host().then(resolve, reject);
        else reject(new Error(niceError(err)));
      });
      peer.on('connection', conn => this.setupHostConn(conn));
      peer.on('disconnected', () => { try { if (this.peer === peer) peer.reconnect(); } catch (e) { /* ignore */ } });
    });
  }

  setupHostConn(conn) {
    conn.on('open', () => {
      if (this.conns.size >= MAX_PLAYERS - 1) {
        conn.send({ t: 'full' });
        setTimeout(() => conn.close(), 400);
        return;
      }
      this.conns.set(conn.peer, conn);
    });
    conn.on('data', msg => { if (msg && msg.t && this.conns.has(conn.peer)) this.dispatch(msg, conn.peer); });
    conn.on('close', () => {
      if (!this.conns.has(conn.peer)) return;
      this.conns.delete(conn.peer);
      const pl = this.players.get(conn.peer);
      this.players.delete(conn.peer);
      this.dispatch({ t: '_leave', name: pl ? pl.name : 'A player' }, conn.peer);
    });
    conn.on('error', () => { /* handled by close */ });
  }

  join(code) {
    code = (code || '').trim().toUpperCase();
    return new Promise((resolve, reject) => {
      if (!this.available) return reject(new Error('The multiplayer library could not load. Check your internet connection.'));
      if (code.length < 4) return reject(new Error('Enter the 5-letter room code from the host.'));
      const peer = new window.Peer({ debug: 0 });
      let done = false;
      const fail = text => {
        if (done) return;
        done = true; clearTimeout(timer);
        try { peer.destroy(); } catch (e) { /* ignore */ }
        reject(new Error(text));
      };
      const timer = setTimeout(() => fail('Could not connect. Check the code. Some school or work networks block peer-to-peer games.'), 15000);
      peer.on('open', id => {
        const conn = peer.connect(PREFIX + code, { reliable: true });
        conn.on('open', () => {
          if (done) return;
          done = true; clearTimeout(timer);
          this.peer = peer; this.role = 'client'; this.code = code; this.myId = id; this.hostConn = conn;
          resolve();
        });
        conn.on('data', msg => { if (msg && msg.t) this.dispatch(msg, 'host'); });
        conn.on('close', () => {
          if (this.hostConn !== conn) return;
          this.reset();
          this.dispatch({ t: '_hostleft' }, 'host');
        });
      });
      peer.on('error', err => {
        if (err.type === 'peer-unavailable') fail(`No game found with code ${code}.`);
        else if (!done) fail(niceError(err));
      });
    });
  }

  // client -> host, or host -> one client
  send(msg, to) {
    if (this.role === 'client') { if (this.hostConn && this.hostConn.open) this.hostConn.send(msg); }
    else if (this.role === 'host') { const c = this.conns.get(to); if (c && c.open) c.send(msg); }
  }

  // host -> every client (optionally only those already in the running game)
  broadcast(msg, { except = null, inGame = false } = {}) {
    if (this.role !== 'host') return;
    for (const [id, c] of this.conns) {
      if (id === except || !c.open) continue;
      if (inGame && !(this.players.get(id) && this.players.get(id).inGame)) continue;
      c.send(msg);
    }
  }

  lobbyList() {
    if (this.role === 'host') return [{ name: this.name, host: true }, ...[...this.players.values()].map(p => ({ name: p.name }))];
    return this.lobby;
  }

  leave() {
    const peer = this.peer;
    this.reset();
    try { if (peer) peer.destroy(); } catch (e) { /* ignore */ }
  }

  reset() {
    this.peer = null; this.role = null; this.code = null; this.hostConn = null; this.myId = null;
    this.conns.clear(); this.players.clear(); this.lobby = [];
  }
}

function niceError(err) {
  const t = err && err.type;
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Could not reach the matchmaking server. Check your internet connection.';
  if (t === 'browser-incompatible') return 'This browser does not support peer-to-peer connections.';
  if (t === 'webrtc') return 'The connection was blocked. Some school or work networks block peer-to-peer games.';
  return 'Connection error: ' + (t || err);
}
