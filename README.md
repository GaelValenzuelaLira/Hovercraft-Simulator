# 3D Hovercraft Simulator

A web-based 3D hovercraft driving simulator built with **Three.js**, **Vite**, and **Vanilla JavaScript (ES Modules)**, featuring procedural Web Audio synthesis and full Keyboard + Xbox controller support.

## Purpose

This simulator was developed for an **expo showcase** as an interactive hands-on station paired with a **real hovercraft built by our team**. Before stepping into the physical craft, expo visitors play this simulator first to get a feel for air-cushion momentum, lateral drifting through turns, forward-only braking (no reverse), and obstacle avoidance in a safe, engaging environment.

## Key Features

- **Live 3D Standby & Orbital Camera:** Opens directly into the active 3D sunset scene with a 360° orbital camera revolving around the floating hovercraft until the player presses **Play** (or `Enter` / Xbox `A`).
- **Air-Cushion Arcade Physics:** Responsive floating feel over animated waves, dedicated **Drift** mode for carving tight turns without losing speed, and **strict no-reverse braking** (holding brake smoothly brings speed down to `0 km/h`).
- **Dual Switchable Cameras:** Smoothly toggle at any time between **Third-Person 3D** (with dynamic turbo FOV) and **Top-Down** views (`V`, Xbox `Y`, or the HUD button).
- **Infinite Procedural Waterway:** Chunk-based winding river/canal with automatic recycling, turbo launch ramps, aerial bonus rings, golden target trails, time-extension clocks (`+10s`), rocky islets, navigation buoys, and swaying coastal vegetation.
- **Hull Integrity & Damage System:** Impact-proportional collision damage with brief invulnerability cooldown, a live integrity bar on the HUD, dark smoke emitting from the rear turbine once damage reaches 50%, and a damage Game Over state at `0%`.
- **Procedural Web Audio:** 100% synthesized soundscape (dynamic turbine pitch, water glide, drift spray, ramp launches, splashes, pickups, collisions, and alerts) with no external audio files required.
- **Persistent High Score:** Timed `01:30` runs with `localStorage` high score tracking and clean translucent dark-mode HUD.
- **Bilingual Interface (ES / EN):** Automatically detects the system/browser language between Spanish and English on startup, with an instant top-right `ES / EN` switcher that persists your choice.

## Controls

Keyboard and Xbox controller (via the browser Gamepad API) work simultaneously.

| Action | Keyboard | Xbox Controller |
| :--- | :--- | :--- |
| **Accelerate** | `W` / `Up Arrow` | `RT` (Right Trigger) |
| **Steer** | `A` / `D` or `Left` / `Right Arrow` | `Left Stick` |
| **Brake** *(no reverse)* | `S` / `Down Arrow` | `LT` (Left Trigger) |
| **Drift** | `Space` / `Shift` | `RB` (Right Bumper) |
| **Switch Camera** | `V` | `Y` |
| **Start / Restart** | `Enter` | `A` |
| **Mute / Unmute Audio** | `M` | HUD Mute Button |

## Tech Stack

- [Vite](https://vitejs.dev/) — Dev server and production bundler
- [Three.js](https://threejs.org/) — 3D WebGL rendering, custom GLSL water/sky/wind shaders, and instanced geometry
- **Web Audio API** — Procedural engine, water, and UI sound synthesis
- **Gamepad API** — Analog Xbox controller input with deadzone handling
- **HTML5 / CSS3 / ES Modules** — Modular architecture with zero external UI frameworks

## Project Structure

```text
.
├── index.html
├── package.json
├── vite.config.js
└── src/
    ├── main.js                      # Scene setup, lighting, cameras, and main loop
    ├── style.css                    # Dark-mode HUD and title overlay styling
    ├── core/
    │   ├── I18n.js                  # Spanish/English localization with OS language detection
    │   ├── InputManager.js          # Unified Keyboard + Xbox Gamepad input handler
    │   └── AudioManager.js          # Procedural Web Audio synthesizer
    ├── entities/
    │   └── Hovercraft.js            # Procedural 3D craft, physics, damage, spray & smoke
    ├── ui/
    │   └── HUD.js                   # HUD telemetry, timer, integrity bar, and Game Over modal
    └── world/
        ├── Water.js                 # Custom GLSL animated sunset water shader
        ├── TrackGenerator.js        # Infinite river chunks, instanced vegetation & buoys
        └── ObstaclesAndPickups.js   # Pooled ramps, targets, clocks, rings & obstacles
```

## Getting Started (Step-by-Step)

Follow these steps to download, install, and run the simulator locally on any computer.

### 1. Install Node.js

Make sure **Node.js (LTS version, v18 or higher)** is installed on your machine:

1. Download it from [nodejs.org](https://nodejs.org/).
2. Run the installer with the default options.
3. Open a **new** terminal window (Command Prompt, PowerShell, or macOS/Linux Terminal) and verify the installation:
   ```bash
   node -v
   npm -v
   ```
   Both commands should print version numbers.

### 2. Download or Clone the Project

Clone the repository with Git (or click **Code -> Download ZIP** on GitHub and extract the folder):

```bash
git clone https://github.com/<your-username>/<your-repo-name>.git
```

### 3. Open the Project Folder in Your Terminal

Navigate into the root folder of the project (the directory that contains `package.json`):

* **Windows (Command Prompt / CMD):**
  ```cmd
  cd /d "path\to\project-folder"
  ```
* **Windows (PowerShell) / macOS / Linux:**
  ```bash
  cd "path/to/project-folder"
  ```

### 4. Install Dependencies

Install Vite and Three.js by running:

```bash
npm install
```

> **Windows PowerShell tip:** If PowerShell blocks `npm` with a script execution policy error (`npm.ps1 cannot be loaded`), either use **Command Prompt (CMD)** instead or run `npm.cmd install` and `npm.cmd run dev`.

### 5. Start the Development Server

Launch the local Vite server:

```bash
npm run dev
```

Vite will print a local address in the terminal, usually:

```text
➜  Local:   http://localhost:5173/
```

### 6. Open and Play

1. Open **`http://localhost:5173/`** in any modern browser (Chrome, Edge, Firefox, or Safari).
2. *(Optional)* Connect an **Xbox controller** via USB or Bluetooth and press any button so the browser detects it (the top-right HUD pill updates live when connected).
3. Click **Play** (or press `Enter` on keyboard / `A` on the Xbox controller) to begin.

To stop the local server at any time, go back to the terminal and press `Ctrl + C`.

---

### Production Build (Optional)

If you want to generate an optimized static build for hosting or previewing:

```bash
npm run build
npm run preview
```
