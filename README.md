# Among Us — LAN Multiplayer Edition

A complete, zero-dependency Node.js + HTML5 Canvas multiplayer **Among Us** game built to play with friends over your local Wi-Fi / LAN, featuring **2 complete maps**.

## Quick Start

1. Start the server:
   ```bash
   npm start
   ```
   (or `node server.js`, optional `PORT=8080 node server.js`)

2. Open on your computer:
   `http://localhost:3000`

3. **Invite Friends on Your Wi-Fi / LAN**:
   - The server terminal and Home Screen automatically display your local network URL (e.g. `http://192.168.1.x:3000`).
   - Friends on phones, tablets, or laptops on the same Wi-Fi simply open that URL in their browser and join your 4-letter Room Code (or click your room under **Active Network Rooms**).

## 2 Complete Maps

1. **The Skeld** (`skeld`) — Classic starship with 14 rooms (Cafeteria, MedBay, Upper/Lower Engines, Reactor, Security, Electrical, Storage, Admin, Communications, Shields, Navigation, O2, Weapons), 4 vent loops, 11 lockable doors, Security Cameras, and Admin Table.
2. **Polus Outpost** (`polus`) — Frozen alien research base with outdoor snow courtyards, Dropship, Office, Admin, Laboratory, Upper/Lower Decon into Specimen Room, Boiler Room, Weapons, Communications, Storage, O2, Electrical, Security, 3 vent loops, Security Cameras, Admin Table, and **Vitals Monitor**.

## Controls

- **Move**: `W A S D` / Arrow Keys (or on-screen Touch Joystick on mobile)
- **Use / Fix / Interact**: `E` or `Space` (or **USE** button)
- **Report Body**: `R` (or **REPORT** button)
- **Kill** *(Impostor)*: `Q` or `K` (or **KILL** button)
- **Vent** *(Impostor)*: `V` (click yellow directional arrows on screen to travel between connected vents)
- **Map / Sabotage Map**: `M` or `Tab` (Impostors can trigger Lights, Comms, Reactor, O2, and lock doors)
