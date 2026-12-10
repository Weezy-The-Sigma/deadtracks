// Progress (tickets, unlocks, upgrades) is stored in this browser's localStorage.
const KEY = 'deadtracks_save_v1';

export class Save {
  constructor() { this.data = this.load(); }
  defaults() {
    return {
      tickets: 0, classes: ['drifter'], trains: ['rattler'], upgrades: {}, best: {}, wins: {}, runs: 0,
      last: { difficulty: 'normal', cls: 'drifter', train: 'rattler' },
    };
  }
  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return Object.assign(this.defaults(), JSON.parse(raw));
    } catch (e) { /* storage unavailable */ }
    return this.defaults();
  }
  store() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* ignore */ }
  }
  upg(trainId) {
    if (!this.data.upgrades[trainId]) this.data.upgrades[trainId] = { engine: 0, boiler: 0, firebox: 0, cargo: 0 };
    return this.data.upgrades[trainId];
  }
  reset() { this.data = this.defaults(); this.store(); }
}
