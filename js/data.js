// ============================================================
// Dead Tracks — game data (tweak balance here)
// ============================================================

export const TRACK_LENGTH = 6000; // metres from Dust Junction to Haven Valley
export const CHUNK = 100;
export const START_Z = 30;

export const DIFFICULTIES = {
  easy: {
    id: 'easy', name: 'Easy', color: '#7bc47f',
    desc: 'Fewer, weaker dead. Fuel lasts longer and traders pay more.',
    zHp: 0.7, zDmg: 0.6, zSpeed: 0.9, spawn: 0.6, maxZ: 12, startCash: 150,
    fuel: 0.75, reward: 0.75, sell: 1.15, cycle: 480,
  },
  normal: {
    id: 'normal', name: 'Normal', color: '#e0b84f',
    desc: 'The way west was meant to be ridden.',
    zHp: 1, zDmg: 1, zSpeed: 1, spawn: 1, maxZ: 20, startCash: 75,
    fuel: 1, reward: 1, sell: 1, cycle: 420,
  },
  hard: {
    id: 'hard', name: 'Hard', color: '#e07a3f',
    desc: 'Tougher hordes, hungrier engines, stingier traders.',
    zHp: 1.4, zDmg: 1.35, zSpeed: 1.08, spawn: 1.4, maxZ: 28, startCash: 40,
    fuel: 1.2, reward: 1.6, sell: 0.9, cycle: 400,
  },
  nightmare: {
    id: 'nightmare', name: 'Nightmare', color: '#d0453a',
    desc: 'Fast nights, relentless dead, no starting cash. Huge ticket rewards.',
    zHp: 2, zDmg: 1.8, zSpeed: 1.15, spawn: 2, maxZ: 38, startCash: 0,
    fuel: 1.4, reward: 2.5, sell: 0.8, cycle: 330,
  },
};

export const CLASSES = [
  { id: 'drifter', name: 'Drifter', cost: 0, color: '#8b6b4a',
    desc: '+12% move speed and +25% stamina.', mods: { speed: 1.12, stamina: 1.25 } },
  { id: 'medic', name: 'Medic', cost: 60, color: '#e8e4da',
    desc: 'Regenerates 1 HP/sec. Bandages heal double. Starts with 3 bandages.',
    mods: { regen: 1, bandage: 2, startBandages: 3 } },
  { id: 'gunslinger', name: 'Gunslinger', cost: 80, color: '#3b4a6b',
    desc: '+25% gun damage, 35% faster reloads, +24 revolver rounds.',
    mods: { gunDmg: 1.25, reload: 0.65, startAmmo: { pistol: 24 } } },
  { id: 'brawler', name: 'Brawler', cost: 80, color: '#9c3b2e',
    desc: '+75% melee damage, +40 max HP, starts with a Machete.',
    mods: { meleeDmg: 1.75, maxHp: 40, startWeapon: 'machete' } },
  { id: 'engineer', name: 'Engineer', cost: 120, color: '#c9862b',
    desc: 'Train burns 30% less fuel and runs 15% faster.',
    mods: { fuelEff: 0.7, trainSpeed: 1.15 } },
  { id: 'scavenger', name: 'Scavenger', cost: 120, color: '#5c7a3a',
    desc: '+6 backpack slots and +25% sell prices.',
    mods: { slots: 6, sell: 1.25 } },
  { id: 'nightwatch', name: 'Night Watch', cost: 180, color: '#4a3b6b',
    desc: 'Takes 40% less damage at night and sees much farther in the dark.',
    mods: { nightArmor: 0.6, nightVision: true } },
];

export const TRAINS = [
  { id: 'rattler', name: 'Old Rattler', cost: 0, color: 0x7a2e22, trim: 0xc9a24a,
    desc: 'Dependable, slow and thirsty.', speed: 14, tank: 100, burn: 0.55, cargo: 10, plow: 1 },
  { id: 'ironhorse', name: 'Ironhorse', cost: 200, color: 0x2b3d52, trim: 0xc8c8c8,
    desc: 'Built for speed with a bigger boiler.', speed: 20, tank: 140, burn: 0.6, cargo: 12, plow: 1.3 },
  { id: 'behemoth', name: 'Behemoth', cost: 450, color: 0x3a3a36, trim: 0xd8752a,
    desc: 'Armored plow shreds anything on the rails. Huge cargo hold.', speed: 16, tank: 200, burn: 0.65, cargo: 24, plow: 3 },
];

export const UPGRADES = [
  { id: 'engine', name: 'Engine', desc: '+10% top speed', max: 3, base: 40 },
  { id: 'boiler', name: 'Boiler', desc: '+20% fuel capacity', max: 3, base: 35 },
  { id: 'firebox', name: 'Firebox', desc: '-12% fuel burn', max: 3, base: 45 },
  { id: 'cargo', name: 'Cargo Hold', desc: '+4 cargo slots', max: 3, base: 30 },
];

export function upgradeCost(u, level, train) {
  const tier = train.cost >= 400 ? 1.5 : train.cost >= 150 ? 1.25 : 1;
  return Math.round(u.base * (level + 1) * tier);
}

export const WEAPONS = {
  shovel:   { name: 'Shovel', type: 'melee', dmg: 28, rate: 0.6, range: 2.5, price: 0 },
  machete:  { name: 'Machete', type: 'melee', dmg: 42, rate: 0.42, range: 2.5, price: 70 },
  sledge:   { name: 'Sledgehammer', type: 'melee', dmg: 100, rate: 1.05, range: 2.9, price: 160 },
  revolver: { name: 'Revolver', type: 'gun', ammo: 'pistol', dmg: 34, rate: 0.3, mag: 6, reload: 1.6, spread: 0.012, price: 60 },
  rifle:    { name: 'Hunting Rifle', type: 'gun', ammo: 'rifle', dmg: 95, rate: 0.95, mag: 5, reload: 2.2, spread: 0.002, price: 140 },
  shotgun:  { name: 'Double Barrel', type: 'gun', ammo: 'shells', dmg: 16, pellets: 8, rate: 0.75, mag: 2, reload: 1.9, spread: 0.075, price: 170 },
  repeater: { name: 'Lever Repeater', type: 'gun', ammo: 'rifle', dmg: 48, rate: 0.26, mag: 12, reload: 2.6, spread: 0.008, price: 260 },
};
export const MAX_WEAPONS = 5;

export const AMMO = {
  pistol: { name: 'Pistol Rounds', pack: 12, price: 12 },
  rifle:  { name: 'Rifle Rounds', pack: 10, price: 18 },
  shells: { name: 'Shotgun Shells', pack: 8, price: 16 },
};

// Everything that can live in the backpack / cargo hold
export const ITEMS = {
  // trinkets
  horseshoe: { name: 'Rusty Horseshoe', cat: 'trinket', value: 6, color: 0x8a5a3a, shape: 'torus' },
  spoon:     { name: 'Silver Spoon', cat: 'trinket', value: 12, color: 0xcfd6dc, shape: 'bar' },
  journal:   { name: 'Leather Journal', cat: 'trinket', value: 14, color: 0x6b3e1e, shape: 'box' },
  harmonica: { name: 'Harmonica', cat: 'trinket', value: 18, color: 0xb0b0b8, shape: 'bar' },
  lantern:   { name: 'Old Lantern', cat: 'trinket', value: 16, color: 0xd9a441, shape: 'can' },
  badge:     { name: 'Tin Star Badge', cat: 'trinket', value: 22, color: 0xd9c27a, shape: 'gem' },
  watch:     { name: 'Pocket Watch', cat: 'trinket', value: 30, color: 0xe6c35c, shape: 'disc' },
  tooth:     { name: 'Gold Tooth', cat: 'trinket', value: 34, color: 0xffd24a, shape: 'gem' },
  compass:   { name: 'Brass Compass', cat: 'trinket', value: 40, color: 0xc28f3c, shape: 'disc' },
  necklace:  { name: 'Pearl Necklace', cat: 'trinket', value: 65, color: 0xf4efe6, shape: 'torus' },
  goldbar:   { name: 'Gold Bar', cat: 'trinket', value: 140, size: 2, color: 0xffc61a, shape: 'bar' },
  // fuel
  coal:     { name: 'Coal', cat: 'fuel', fuel: 16, value: 3, color: 0x222222, shape: 'rock' },
  firewood: { name: 'Firewood', cat: 'fuel', fuel: 9, value: 2, color: 0x7a4f2a, shape: 'log' },
  oilcan:   { name: 'Oil Can', cat: 'fuel', fuel: 32, value: 8, color: 0xa02a1e, shape: 'can' },
  // supplies
  bandage:  { name: 'Bandage', cat: 'supply', heal: 35, value: 5, color: 0xf0f0f0, shape: 'box' },
  // zombie bodies (2 slots each)
  corpse_shambler: { name: 'Shambler Body', cat: 'corpse', value: 12, size: 2, color: 0x6f8f4e, shape: 'corpse' },
  corpse_runner:   { name: 'Runner Body', cat: 'corpse', value: 15, size: 2, color: 0x9fae8a, shape: 'corpse' },
  corpse_brute:    { name: 'Brute Body', cat: 'corpse', value: 48, size: 3, color: 0x56703f, shape: 'corpse' },
  corpse_howler:   { name: 'Howler Body', cat: 'corpse', value: 34, size: 2, color: 0x4a3f5c, shape: 'corpse' },
};

export const ZOMBIES = {
  shambler: { name: 'Shambler', hp: 60, speed: 2.6, dmg: 10, scale: 1, skin: 0x6f8f4e, shirt: 0x4a4038, pants: 0x2d2a24, eyes: 0xd8e05a },
  runner:   { name: 'Runner', hp: 38, speed: 5.4, dmg: 7, scale: 0.95, skin: 0x9fae8a, shirt: 0x6b2e2e, pants: 0x3a3530, eyes: 0xff5a3a },
  brute:    { name: 'Brute', hp: 280, speed: 2.15, dmg: 26, scale: 1.45, skin: 0x56703f, shirt: 0x2e3a4a, pants: 0x262626, eyes: 0xff8a1a },
  bloater:  { name: 'Bloater', hp: 55, speed: 2.0, dmg: 0, scale: 1.12, skin: 0xa8b04a, shirt: 0x5a5a2e, pants: 0x3a3a22, eyes: 0xb6ff3a, explode: 40, belly: true },
  howler:   { name: 'Howler', hp: 130, speed: 4.8, dmg: 16, scale: 1.1, skin: 0x4a3f5c, shirt: 0x1e1a24, pants: 0x18161c, eyes: 0xff1a1a },
};

export const LANDMARKS = [
  { z: 30, name: 'Dust Junction', sub: 'Last stop before the wastes', type: 'town', houses: 3, zombies: 0 },
  { z: 950, name: 'Rustwater', sub: 'Trading town', type: 'town', houses: 5, zombies: 5 },
  { z: 1900, name: 'Cinder Mill', sub: 'Coal mill — refuel here', type: 'mill' },
  { z: 2850, name: 'Bleak Hollow', sub: 'Trading town', type: 'town', houses: 6, zombies: 7 },
  { z: 3750, name: 'Fort Ashgrove', sub: 'Abandoned army fort', type: 'fort' },
  { z: 4650, name: 'Saltpeter Flats', sub: 'Trading town', type: 'town', houses: 5, zombies: 8 },
  { z: 5450, name: 'Last Chance Outpost', sub: 'Final trader', type: 'outpost' },
  { z: 6000, name: 'Haven Valley', sub: 'Safe at last', type: 'haven' },
];

export const LOOT_TABLE = [
  ['horseshoe', 14], ['spoon', 10], ['journal', 10], ['harmonica', 8], ['lantern', 8],
  ['badge', 7], ['watch', 6], ['tooth', 5], ['compass', 4], ['necklace', 2], ['goldbar', 0.8],
  ['coal', 10], ['firewood', 9], ['oilcan', 3], ['bandage', 6],
  ['cash', 10], ['ammo_pistol', 7], ['ammo_rifle', 3], ['ammo_shells', 3],
];

export const SUPPLIES = [
  { id: 'bandage', price: 15 },
  { id: 'coal', price: 9 },
  { id: 'oilcan', price: 22 },
];

export function pickWeighted(table, r) {
  let total = 0;
  for (const [, w] of table) total += w;
  let x = r * total;
  for (const [id, w] of table) { x -= w; if (x <= 0) return id; }
  return table[0][0];
}
