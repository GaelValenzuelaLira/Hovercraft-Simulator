<div align="center">

<h1>3D Hovercraft Simulator</h1>

<p>
  <strong>Real-Time WebGL Simulator</strong> &nbsp;·&nbsp; <strong>Custom GLSL Shaders</strong> &nbsp;·&nbsp; <strong>Keyboard &amp; Xbox</strong>
</p>

<p>
  <em>Arcade air-cushion drift physics, sunset water shaders, procedural Web Audio synthesis, and bilingual ES/EN UI — running directly in the browser with no external 3D models or audio files.</em>
</p>

<p>
  <img src="https://skillicons.dev/icons?i=html,css,js,threejs,vite&theme=dark" alt="HTML5, CSS3, JavaScript, Three.js, Vite" />
</p>

<p>
  <img src="https://flat.badgen.net/badge/Web%20Audio%20API/Procedural%20SFX/18181B?labelColor=27272A" alt="Web Audio API - Procedural SFX" />
  <img src="https://flat.badgen.net/badge/Gamepad%20API/Xbox%20Controller/18181B?labelColor=27272A" alt="Gamepad API - Xbox Controller" />
</p>

<p>
  <a href="#purpose--background">Purpose</a> &nbsp;·&nbsp;
  <a href="#gameplay-guide">Gameplay</a> &nbsp;·&nbsp;
  <a href="#controls">Controls</a> &nbsp;·&nbsp;
  <a href="#technologies-used">Technologies</a> &nbsp;·&nbsp;
  <a href="#technical--performance-highlights">Performance</a> &nbsp;·&nbsp;
  <a href="#project-structure">Structure</a> &nbsp;·&nbsp;
  <a href="#getting-started">Getting Started</a>
</p>

<br />

<img src="assets/preview.png" alt="3D Hovercraft Simulator Gameplay Preview" width="100%" />

</div>

---

## Purpose & Background

This project was created for a **public expo showcase** as an interactive pre-driving simulator paired with a **real hovercraft built by our team**.

Driving a hovercraft feels very different from driving a car: it floats on an air cushion with lateral momentum, drifts wide through turns, and has **no reverse gear**. Before stepping into our physical craft, expo visitors play this simulator first to safely practice steering, controlled drifting, forward-only braking, and obstacle avoidance in an engaging 3D coastal course.

## Gameplay Guide

When the page loads, you start in a **live 3D standby mode**: the sunset sea, wind-swept hillsides, and floating hovercraft are already active while a 360° camera orbits the craft. Press **Play** (or <kbd>Enter</kbd> / Xbox <kbd>A</kbd>) to smoothly transition into the race.

Each run begins with **01:30** on the countdown timer and **100% hull integrity**. Your goal is to travel as far as possible and rack up the highest score before either time runs out or hull integrity drops to `0%`.

### Interactive Course Elements

| Element | Visual Cue | What It Does |
| :--- | :--- | :--- |
| **Golden Targets** | Rotating golden octahedrons & rings | Awards **`+100 pts`**. Placed in guiding racing lines that lead toward ramps, curve apexes, and safe slalom passages. |
| **Time Clocks** | Pulsing emerald-green / cyan stopwatches | Adds **`+10 seconds`** to the countdown timer with a dedicated chime and HUD toast. |
| **Turbo Ramps** | Metal launch wedges with glowing orange arrows | Boosts speed and launches the hovercraft into the air with arcade gravity and a water-splash landing. |
| **Aerial Rings** | Glowing golden-white hoops after ramps | Fly through mid-air after jumping a ramp to earn **`+250 pts`**. |
| **Rocks, Islets & Buoys** | Mossy coastal islets and red/yellow hazard buoys | Collisions slow you down, bounce the craft softly, and deal impact-proportional hull damage. |
| **Current Zones** | Subtle moving white sea-foam streaks | Gently pushes the craft along the water flow and adds extra wave chop. |

### Key Mechanics

* **Air-Cushion Drift Physics:** Hold the **Drift** button while steering to sharpen your turn angle and slide smoothly around river bends while keeping momentum high.
* **No Reverse Gear (Realistic Constraint):** Holding **Brake** smoothly reduces speed down to `0 km/h` and **never** drives backward, mirroring the real hovercraft's propulsion behavior.
* **Hull Integrity & Engine Smoke:** Hitting rocks, buoys, or riverbanks reduces integrity (with a ~0.5s grace cooldown per impact). Once damage reaches **50%**, dark smoke begins billowing from the rear turbine and thickens as damage worsens. Reaching `0%` integrity ends the run.
* **Switchable Cameras (<kbd>V</kbd> / <kbd>Y</kbd>):** Smoothly blend at any moment between **3D View** (elevated chase view with dynamic turbo FOV) and **Top-Down View** (overhead look-ahead perspective).
* **Automatic Language Detection (`ES / EN`):** Automatically detects whether your PC/browser is set to Spanish or English on startup, with a live **`ES / EN`** toggle available on the title and Game Over screens.

## Controls

Keyboard and Xbox controller work **simultaneously**. Plug in an Xbox controller via USB or Bluetooth at any time and press any button to drive with analog triggers and stick steering.

| Action | Keyboard | Xbox Controller |
| :--- | :--- | :--- |
| **Accelerate** | <kbd>W</kbd> or <kbd>↑</kbd> | <kbd>RT</kbd> *(analog)* |
| **Steer Left / Right** | <kbd>A</kbd> / <kbd>D</kbd> or <kbd>←</kbd> / <kbd>→</kbd> | <kbd>Left Stick</kbd> *(horizontal, with deadzone)* |
| **Brake** *(slows to 0, no reverse)* | <kbd>S</kbd> or <kbd>↓</kbd> | <kbd>LT</kbd> *(analog)* |
| **Drift** | <kbd>Space</kbd> or <kbd>Shift</kbd> | <kbd>RB</kbd> |
| **Switch Camera (3D / Top-Down)** | <kbd>V</kbd> | <kbd>Y</kbd> |
| **Start / Restart** | <kbd>Enter</kbd> | <kbd>A</kbd> |
| **Mute / Unmute Audio** | <kbd>M</kbd> | HUD Mute Button |

## Technologies Used

This project is built with modern browser standards and a lightweight, zero-framework modular architecture:

| Technology | Role in the Project |
| :--- | :--- |
| **JavaScript (ES6+ Modules)** | Core simulation logic, arcade hovercraft physics, procedural track generation, input handling, and UI state management organized into clean independent modules. |
| **[Three.js](https://threejs.org/) (WebGL)** | Real-time 3D scene rendering, procedural 3D hovercraft construction, ACES Filmic tone mapping, soft dynamic shadows, and `InstancedMesh` rendering for high FPS. |
| **Custom GLSL Shaders** | Powers the animated reflective sunset water surface (with multi-octave ripples, Fresnel reflections, and V-wake foam), the gradient sunset sky dome with a visible sun disc, and GPU vertex-animated wind waves bending trees, shrubs, and hillside grass. |
| **[Vite](https://vitejs.dev/)** | Ultra-fast development server with Hot Module Replacement (HMR) and optimized ES2020 production bundling. |
| **HTML5 & CSS3** | Minimalist open-air HUD with crisp tabular telemetry, hairline dividers, warm sunset-matched accents, and responsive layouts with zero external CSS libraries. |
| **Web Audio API** | 100% procedural audio synthesizer generating engine/turbine RPM harmonics, water glide, drift spray, turbo/ramp launches, water splashes, pickups, collisions, and damage alerts with no external `.mp3`/`.wav` assets required. |
| **Gamepad API** | Native browser polling and event handling for Xbox controllers, supporting analog trigger curves, stick deadzones, and live connect/disconnect status detection. |
| **Web Storage API (`localStorage`)** | Persists your all-time high score and preferred UI language (`ES` or `EN`) locally in the browser. |

## Technical & Performance Highlights

* **Infinite Procedural Chunk Recycling:** The winding river, embankments, buoys, vegetation, ramps, and collectibles are generated segment-by-segment ahead of the craft and cleanly recycled behind it.
* **Object Pooling & Shared Geometries:** Ramps, golden targets, clocks, aerial rings, rocks, buoys, water spray, and turbine damage smoke all reuse pre-allocated meshes, shared geometries, and typed-array particle buffers to prevent frame stutters and GPU memory leaks.
* **Instanced Foliage & Buoys:** Hundreds of multi-layered trees, shrubs, swaying grass tufts, floating wind leaves, and navigation buoys are batched using `THREE.InstancedMesh` to minimize draw calls.
* **Capped Pixel Ratio & Tight Shadow Frustum:** Caps renderer resolution at `Math.min(window.devicePixelRatio, 2)` and centers an optimized `512×512` directional shadow frustum tightly around the hovercraft.
* **100% Procedural Assets:** Every 3D mesh, canvas texture (ramp arrows, clock dials, spray/smoke puffs), and sound effect is generated in code, making the repository compact and portable.

## Project Structure

```text
.
├── assets/
│   └── preview.png                  # Gameplay preview screenshot
├── index.html                       # Application shell, HUD layout & overlays
├── package.json                     # Dependencies (three, vite) and npm scripts
├── vite.config.js                   # Vite server and build configuration
└── src/
    ├── main.js                      # Scene setup, sunset lighting, cameras & main loop
    ├── style.css                    # Dark-mode HUD, title screen & responsive styles
    ├── core/
    │   ├── I18n.js                  # Auto-detecting ES/EN localization manager
    │   ├── InputManager.js          # Simultaneous Keyboard + Xbox Gamepad input
    │   └── AudioManager.js          # Procedural Web Audio API sound engine
    ├── entities/
    │   └── Hovercraft.js            # Procedural 3D craft, physics, damage, spray & smoke
    ├── ui/
    │   └── HUD.js                   # Live HUD updates, integrity bar, language & Game Over
    └── world/
        ├── Water.js                 # Custom GLSL sunset water shader & CPU wave math
        ├── TrackGenerator.js        # Infinite river chunks, instanced foliage, wind & buoys
        └── ObstaclesAndPickups.js   # Object-pooled ramps, breadcrumb paths, clocks & hazards
```

## Getting Started

Follow these steps to download, install, and run the simulator locally on any computer.

### 1. Install Node.js

Make sure **Node.js (LTS version, v18 or higher)** is installed:

1. Download it from [nodejs.org](https://nodejs.org/).
2. Run the installer with the default options.
3. Open a **new** terminal window (Command Prompt, PowerShell, or macOS/Linux Terminal) and verify the installation:
   ```bash
   node -v
   npm -v
   ```
   Both commands should print version numbers.

### 2. Download or Clone the Project

Click the green **Code** button on GitHub to either:
* **Download ZIP** and extract the folder to your computer, **or**
* Clone it via Git using the repository URL:
  ```bash
  git clone <repository-url>
  ```

### 3. Open the Project Folder in Your Terminal

Navigate into the root folder of the project (the directory that contains `package.json`):

* **Windows (Quick trick in File Explorer):** Open the project folder, press <kbd>Ctrl</kbd> + <kbd>L</kbd> in the address bar, type `cmd`, and press <kbd>Enter</kbd>.
* **Windows (Command Prompt / CMD):**
  ```cmd
  cd /d "path\to\project-folder"
  ```
* **Windows (PowerShell) / macOS / Linux:**
  ```bash
  cd "path/to/project-folder"
  ```

### 4. Install Dependencies

Install **Vite** and **Three.js** by running:

```bash
npm install
```

> **Windows PowerShell tip:** If PowerShell blocks `npm` with a script execution policy error (`npm.ps1 cannot be loaded`), either use **Command Prompt (CMD)** or run `npm.cmd install` and `npm.cmd run dev`.

### 5. Start the Development Server

Launch the local Vite server:

```bash
npm run dev
```

Vite will print a local URL in the terminal, usually:

```text
➜  Local:   http://localhost:5173/
```

### 6. Open and Play

1. Open **`http://localhost:5173/`** in any modern browser (Chrome, Edge, Firefox, or Safari).
2. *(Optional)* Connect an **Xbox controller** via USB or Bluetooth and press any button so the browser activates it.
3. *(Optional)* Switch between **ES** and **EN** on the title or Game Over screen (the simulator auto-detects your PC language on first launch).
4. Click **Play** (or press <kbd>Enter</kbd> on keyboard / <kbd>A</kbd> on the Xbox controller) to start!

To stop the local server at any time, return to the terminal and press <kbd>Ctrl</kbd> + <kbd>C</kbd>.

### Production Build (Optional)

To generate an optimized static production build in `dist/` and preview it locally:

```bash
npm run build
npm run preview
```

---

<div align="center">

<p><em>Built with Three.js, custom GLSL shaders, and Vite — 100% procedural, directly in the browser.</em></p>

</div>
