import { Game } from './game.js';
import { UI } from './ui.js';
import { AudioFX } from './audio.js';
import { Save } from './save.js';
import { Net } from './net.js';
import { Admin } from './admin.js';

const save = new Save();
const audio = new AudioFX();
const net = new Net();
const ui = new UI(save, audio, net);
const game = new Game(document.getElementById('game'), ui, audio, save);
ui.game = game;
window.deadTracks = game; // handy for debugging in the console
game.admin = new Admin(game); // admin panel: press F9 in a run (delete these two Admin lines to remove it)

// leaving the page closes the multiplayer room cleanly
window.addEventListener('beforeunload', () => net.leave());

// wait briefly for the western font so painted signs use it
const fontReady = document.fonts ? Promise.race([document.fonts.load('64px Rye'), new Promise(r => setTimeout(r, 2500))]) : Promise.resolve();
fontReady.finally(() => {
  document.getElementById('loading').classList.add('hidden');
  ui.showMenu();
});
