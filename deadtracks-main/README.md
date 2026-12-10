# Dead Tracks

A 3D zombie train-survival game that runs in the browser. Drive your steam train 6 km west from **Dust Junction** to **Haven Valley**. Keep the boiler fed, loot towns, sell trinkets and zombie bodies, buy better guns, and survive the nights.

This is a fan-made, non-commercial game. It's built with plain HTML, CSS and JavaScript plus [three.js](https://threejs.org/), which loads from a CDN. There is no build step and there are no asset files. Every model, texture and sound is generated in code.

## Play it locally

Browsers block ES modules on `file://` URLs, so serve the folder with any static server instead of double-clicking `index.html`:

```bash
cd dead-tracks
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Put it on GitHub Pages (github.io)

1. Create a new **public** repository on GitHub, for example `dead-tracks`.
2. Upload the *contents* of this folder (`index.html`, `style.css`, `js/`, `README.md`) to the root of the repo. You can drag them onto the repo page with **Add file → Upload files**, or use git:

   ```bash
   cd dead-tracks
   git init
   git add .
   git commit -m "Dead Tracks"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/dead-tracks.git
   git push -u origin main
   ```

3. In the repo, go to **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to *Deploy from a branch*. Pick branch `main` and folder `/ (root)`, then click **Save**.
5. Wait a minute or two. The game will be live at `https://YOUR-USERNAME.github.io/dead-tracks/`.

All paths are relative, so the game also works from a repo subfolder.

## Multiplayer (co-op, up to 4 players)

1. Open the **Multiplayer** tab and type your name.
2. **Host:** Click **Host game** and share the 5-letter room code. Pick the difficulty and train on the Ride Out tab, then click **Start the ride**.
3. **Friends:** Type the code and click **Join**. Each player picks their own class on the Ride Out tab. Friends can also join a ride that has already started.

How it works:

- **The host runs the game.** Zombies, the train, fuel, loot and the shared cargo hold all live on the host's computer, and everyone else sees a copy. The host should have the fastest computer and connection.
- **Each player keeps their own** backpack, cash, weapons, class and tickets.
- **Anyone can drive,** but only one person at a time.
- **Dying in co-op** respawns you on the train after 8 seconds and costs you half your cash.
- **Reaching Haven Valley** makes you safe. The run ends when the whole crew is safe, or when the host ends it.

Players connect directly to each other using [PeerJS](https://peerjs.com/) (WebRTC). The free PeerJS cloud server only introduces the browsers to each other. No game server is needed, so it works on GitHub Pages. Some school, office or strict home networks block direct connections. If joining keeps failing, try a different network. Connected players can see each other's IP address, which is normal for peer-to-peer games.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Shift | Sprint |
| Space | Jump (brake while driving) |
| Mouse | Look |
| Left click / right click | Shoot or swing / aim |
| R | Reload |
| E | Interact: pick up, bag bodies, drive, feed furnace, open shops |
| Tab | Backpack and train cargo |
| H | Use bandage |
| 1–5 / mouse wheel | Switch weapon |
| T | Train whistle |
| Esc | Pause |

## Features

- **4 difficulties:** Easy, Normal, Hard and Nightmare. They scale zombie health and damage, spawn rate, fuel burn, starting cash, sell prices and the ticket reward.
- **7 classes** with different perks: Drifter, Medic, Gunslinger, Brawler, Engineer, Scavenger and Night Watch.
- **3 trains** (Old Rattler, Ironhorse, Behemoth), each with 4 permanent upgrade tracks: Engine, Boiler, Firebox and Cargo Hold.
- **Shops:** Every town has a Trading Post, where you sell trinkets, bodies and fuel and buy supplies, and a Gunsmith, where you buy weapons, ammo and bandages.
- **Backpack and cargo hold:** Slots are limited, and bodies take 2–3 slots each. You can stash loot in the cargo car and sell it whenever the train is parked near a shop.
- **Day/night cycle:** Nights are harder. Howlers only come out after dark.
- **Landmarks:** Dust Junction, Rustwater, Cinder Mill (a good place to refuel), Bleak Hollow, Fort Ashgrove (with free weapons), Saltpeter Flats, Last Chance Outpost and Haven Valley.
- **Tickets:** You earn tickets every run and spend them on unlocks. Progress is saved in your browser's localStorage.

## Admin panel

Press the **/** (slash) key, **F9**, the backtick key, or the backslash key (\) during a run. On a small keyboard without an F-row, use backslash. The default password is `troll`. Inside: fly, noclip, god mode, speed and jump boosts, infinite ammo and cash, free weapons, teleports, train and zombie controls, and a few pranks for co-op.

- **F** toggles fly and **N** toggles noclip once you have unlocked the panel.
- To set your own password, open the game, press F12, open the Console and run `deadTracks.admin.hash('mypassword')`. Paste the result into `PASSWORD_HASH` at the top of `js/admin.js`.
- This is a convenience lock, not real security: anyone who reads the code can find the hash.
- Zombie, train and time tools only work for the host (or in solo play). Fly, speed and god mode work for everyone.
- To remove the panel completely, delete the two `Admin` lines in `js/main.js`.

## Tweaking

All the balance numbers live in `js/data.js`: weapon damage, prices, zombie stats, train stats, difficulty multipliers and loot tables. Change a number, refresh the page, and play.

## Files

```
index.html      page layout, HUD and menus
style.css       all styling
js/main.js      startup
js/game.js      game loop: train, player, zombies, combat, items, shops
js/net.js       peer-to-peer connections (PeerJS): host, join, send
js/multiplayer.js  co-op sync: snapshots, other players, shared train/cargo
js/world.js     procedural world: track, towns, buildings, collision
js/models.js    low-poly models: characters, train, weapons, pickups
js/ui.js        menus, HUD, backpack and shop panels
js/audio.js     synthesized sound effects
js/data.js      all game data and balance
js/save.js      saving progress to localStorage
```
