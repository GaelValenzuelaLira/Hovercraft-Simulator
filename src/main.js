/**
 * main.js
 * Punto de entrada del Simulador de Aerodeslizador 3D.
 *
 * Coordina:
 * - Escena Three.js de atardecer cálido con sombras y pixelRatio optimizados.
 * - Pantalla de título viva (standby) con cámara orbital 360° continua y transición suave a juego.
 * - Sistema de cámaras alternables (Vista 3D <-> Vista Cenital).
 * - Lógica de integridad/daño, Game Over por tiempo o avería crítica y bucle principal sin asignaciones extra.
 */

import * as THREE from 'three';
import { I18n } from './core/I18n.js';
import { InputManager } from './core/InputManager.js';
import { AudioManager } from './core/AudioManager.js';
import { Water } from './world/Water.js';
import { TrackGenerator } from './world/TrackGenerator.js';
import { ObstaclesAndPickups } from './world/ObstaclesAndPickups.js';
import { Hovercraft } from './entities/Hovercraft.js';
import { HUD } from './ui/HUD.js';

const INITIAL_TIME_SECONDS = 90; // 01:30
const TARGET_POINTS = 100;
const AERIAL_RING_POINTS = 250;
const CLOCK_BONUS_SECONDS = 10;

const FOG_COLOR = 0x70515a;
const FOG_DENSITY = 0.00145;
const SUN_DIR = new THREE.Vector3(-0.3, 0.145, -0.942).normalize();

function createSunsetSkyDome() {
  const geo = new THREE.SphereGeometry(960, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: SUN_DIR.clone() },
      uZenithColor: { value: new THREE.Color(0x13203d) },
      uUpperMidColor: { value: new THREE.Color(0x3a3763) },
      uPurpleBand: { value: new THREE.Color(0x6d4b6e) },
      uHorizonColor: { value: new THREE.Color(0xe8894c) },
      uHorizonGold: { value: new THREE.Color(0xffbe6b) },
      uSunDiscColor: { value: new THREE.Color(0xfff1cc) }
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uUpperMidColor;
      uniform vec3 uPurpleBand;
      uniform vec3 uHorizonColor;
      uniform vec3 uHorizonGold;
      uniform vec3 uSunDiscColor;

      varying vec3 vDir;

      void main() {
        vec3 d = normalize(vDir);
        vec3 sDir = normalize(uSunDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 col = mix(uHorizonColor, uPurpleBand, smoothstep(0.02, 0.24, h));
        col = mix(col, uUpperMidColor, smoothstep(0.20, 0.48, h));
        col = mix(col, uZenithColor, smoothstep(0.42, 0.88, h));

        float sunAzimuth = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sDir.x, 0.0, sDir.z))), 0.0);
        float horizonGlowMask = exp(-h * 5.8) * pow(sunAzimuth, 2.2);
        col = mix(col, uHorizonGold, horizonGlowMask * 0.68);

        float c1 = sin(d.x * 7.5 + d.z * 4.2) * cos(d.z * 6.5 - d.x * 3.8);
        float c2 = sin(d.x * 15.0 - d.z * 9.0) * 0.5 + 0.5;
        float cloudShape = smoothstep(0.18, 0.72, c1 * 0.65 + c2 * 0.35);
        float cloudHeightMask = smoothstep(0.05, 0.16, h) * (1.0 - smoothstep(0.26, 0.55, h));
        vec3 cloudLit = mix(vec3(0.62, 0.38, 0.45), vec3(1.0, 0.68, 0.40), pow(sunAzimuth, 1.8));
        col = mix(col, cloudLit, cloudShape * cloudHeightMask * 0.38);

        float sunDot = max(dot(d, sDir), 0.0);
        col += vec3(1.0, 0.58, 0.24) * pow(sunDot, 10.0) * 0.42;
        col += vec3(1.0, 0.82, 0.52) * pow(sunDot, 64.0) * 0.55;

        float sunDisc = smoothstep(0.9982, 0.9992, sunDot);
        col = mix(col, uSunDiscColor * 1.15, sunDisc);

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

class HovercraftSimulator {
  constructor() {
    this.container = document.getElementById('canvas-container');

    // Estado del juego: 'start' (standby vivo orbital 360°) | 'playing' | 'gameover'
    this.gameState = 'start';
    this.score = 0;
    this.timeRemaining = INITIAL_TIME_SECONDS;
    this.distanceMeters = 0;
    this.topSpeedKmh = 0;
    this.targetsCollected = 0;
    this._furthestZ = -4;

    // Cámara orbital 360° en standby y transición suave al iniciar juego
    this.cameraMode = '3d';
    this._cameraBlend = 0; // 0 = 3D, 1 = Cenital
    this._orbitAngle = -0.55;
    this._entryTransition = 1; // 0 -> 1 al pasar de órbita standby a vista activa
    this._entryStartPos = new THREE.Vector3();
    this._entryStartTarget = new THREE.Vector3();
    this._entryStartFov = 54;

    this._camHeading = 0;
    this._camShake = 0;
    this._camPos3D = new THREE.Vector3(0, 7.5, 7.4);
    this._camTarget3D = new THREE.Vector3(0, 1.1, -25.5);
    this._camPosTop = new THREE.Vector3(0, 72, 6);
    this._camTargetTop = new THREE.Vector3(0, 0, -22);
    this._currentLookAt = new THREE.Vector3(0, 1.1, -4);

    // Vectores temporales reutilizables (cero asignaciones por frame)
    this._desiredPos3D = new THREE.Vector3();
    this._desiredTarget3D = new THREE.Vector3();
    this._desiredPosTop = new THREE.Vector3();
    this._desiredTargetTop = new THREE.Vector3();
    this._blendedPos = new THREE.Vector3();
    this._blendedTarget = new THREE.Vector3();
    this._idleNoopCallbacks = {};

    this.elapsedTime = 0;
    this._lastTimestamp = 0;

    this._initRendererAndScene();
    this._initModules();
    this._bindResize();
    this._startLoop();
  }

  _initRendererAndScene() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    // Limitar pixelRatio para fluidez constante en pantallas HiDPI / Retina
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(FOG_COLOR);
    this.scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

    this.camera = new THREE.PerspectiveCamera(
      54,
      window.innerWidth / window.innerHeight,
      0.3,
      1100
    );

    this.skyDome = createSunsetSkyDome();
    this.scene.add(this.skyDome);

    // Iluminación atmosférica cálida de atardecer
    const hemiLight = new THREE.HemisphereLight(0xffc394, 0x29445e, 1.35);
    this.scene.add(hemiLight);

    // Sombras optimizadas (512x512 con frustum compacto alrededor del aerodeslizador)
    this.sunLight = new THREE.DirectionalLight(0xffb86c, 2.15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(512, 512);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 95;
    const d = 22;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const fillLight = new THREE.DirectionalLight(0xb8ccef, 0.95);
    fillLight.position.set(26, 24, 34);
    this.scene.add(fillLight);

    const warmBounce = new THREE.DirectionalLight(0xffa066, 0.45);
    warmBounce.position.set(-24, 12, 20);
    this.scene.add(warmBounce);
  }

  _initModules() {
    this.i18n = new I18n();
    this.input = new InputManager();
    this.audio = new AudioManager();

    this.water = new Water(this.scene, {
      sunDir: SUN_DIR,
      fogColor: new THREE.Color(FOG_COLOR),
      fogDensity: FOG_DENSITY
    });

    this.track = new TrackGenerator(this.scene, this.water);
    this.obstacles = new ObstaclesAndPickups(this.scene, this.track, this.water);

    this.track.onChunkCreated = (chunkData) => this.obstacles.populateChunk(chunkData);
    this.track.onChunkRemoved = (chunkIndex) => this.obstacles.removeChunk(chunkIndex);

    this.hovercraft = new Hovercraft(this.scene, this.water, this.track);

    this.hud = new HUD(this.i18n, {
      onStart: () => this.startGame(),
      onRestart: () => this.startGame(),
      onToggleCamera: () => this.toggleCameraMode(),
      onToggleMute: () => this.toggleMute()
    });

    // Preparar mundo vivo inicial en estado Standby
    this.track.reset();
    this.hovercraft.reset();
    this.hud.setCameraMode(this.cameraMode);
    this.hud.setMuted(this.audio.muted);
    this.hud.showStartScreen();
  }

  startGame() {
    this.audio.init();

    const startingFromStandby = this.gameState === 'start';

    this.score = 0;
    this.timeRemaining = INITIAL_TIME_SECONDS;
    this.distanceMeters = 0;
    this.topSpeedKmh = 0;
    this.targetsCollected = 0;
    this._furthestZ = -4;
    this._camHeading = 0;
    this._camShake = 0;

    if (startingFromStandby) {
      // Transición fluida sin regenerar el mundo vivo ni provocar cortes visuales
      this._entryStartPos.copy(this.camera.position);
      this._entryStartTarget.copy(this._currentLookAt);
      this._entryStartFov = this.camera.fov;
      this._entryTransition = 0;

      const pos = this.hovercraft.position;
      this._camPos3D.set(pos.x, pos.y + 7.2, pos.z + 11.4);
      this._camTarget3D.set(pos.x, pos.y + 1.1, pos.z - 21.5);
      this._camPosTop.set(pos.x, 72, pos.z - 7);
      this._camTargetTop.set(pos.x, 0, pos.z - 24);
    } else {
      // Reinicio completo tras Game Over (restablece mundo, integridad al 100% y limpia humo)
      this._entryTransition = 1;
      this.obstacles.clear();
      this.track.reset();
      this.hovercraft.reset();

      this._camPos3D.set(0, 7.55, 7.4);
      this._camTarget3D.set(0, 1.1, -25.5);
      this._camPosTop.set(0, 72, -11);
      this._camTargetTop.set(0, 0, -28);
      this._currentLookAt.copy(this._camTarget3D);
    }

    this.gameState = 'playing';
    this.hud.showPlayingHUD();
    this.hud.update({
      score: 0,
      timeRemaining: this.timeRemaining,
      speedKmh: 0,
      maxSpeedKmh: this.hovercraft.getMaxSpeedKmh(),
      integrity: this.hovercraft.integrity,
      isTurbo: false,
      isDrifting: false,
      isAirborne: false,
      inCurrent: false
    });
  }

  _handleDamageFeedback(damageResult) {
    if (!damageResult || !damageResult.applied) return;

    this.hud.flashDamage();

    if (damageResult.destroyed) {
      this.hud.update({
        score: this.score,
        timeRemaining: this.timeRemaining,
        speedKmh: this.hovercraft.getSpeedKmh(),
        maxSpeedKmh: this.hovercraft.getMaxSpeedKmh(),
        integrity: 0,
        isTurbo: false,
        isDrifting: false,
        isAirborne: this.hovercraft.isAirborne,
        inCurrent: false
      });
      this.audio.playDestroyed();
      this.finishGame('damage');
      return;
    }

    if (damageResult.prevIntegrity > 30 && damageResult.integrity <= 30) {
      this.audio.playDamageWarning();
      this.hud.showToast(this.i18n.t('toastCriticalDamage'), 'red');
    } else if (damageResult.prevIntegrity > 50 && damageResult.integrity <= 50) {
      this.hud.showToast(this.i18n.t('toastEngineDamaged'), 'amber');
    }
  }

  finishGame(reason = 'timeout') {
    if (this.gameState === 'gameover') return;
    this.gameState = 'gameover';

    const isNewRecord = this.hud.commitScore(this.score);
    if (reason === 'timeout') {
      this.audio.playGameOver();
    }
    this.audio.updateContinuous({ active: false });

    this.hud.showGameOver({
      score: this.score,
      distanceMeters: this.distanceMeters,
      topSpeedKmh: this.topSpeedKmh,
      targetsCollected: this.targetsCollected,
      isNewRecord,
      reason
    });
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === '3d' ? 'topdown' : '3d';
    this.hud.setCameraMode(this.cameraMode);
    this.audio.playCameraSwitch();
  }

  toggleMute() {
    this.audio.init();
    const muted = this.audio.toggleMute();
    this.hud.setMuted(muted);
  }

  _updateCamera(dt) {
    const pos = this.hovercraft.position;

    if (this.gameState === 'start') {
      // Cámara orbital 360° continua alrededor del aerodeslizador flotando en el agua
      this._orbitAngle = (this._orbitAngle + dt * 0.28) % (Math.PI * 2);
      const radius = 11.4;
      const elevation = 3.55 + Math.sin(this._orbitAngle * 1.5) * 0.45;

      this.camera.position.set(
        pos.x + Math.sin(this._orbitAngle) * radius,
        pos.y + elevation,
        pos.z + Math.cos(this._orbitAngle) * radius
      );
      this._currentLookAt.set(pos.x, pos.y + 1.05, pos.z);
      this.camera.fov += (54 - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(this._currentLookAt);
      return;
    }

    // Mezcla suave entre cámara 3D (0) y Cenital (1)
    const targetBlend = this.cameraMode === 'topdown' ? 1 : 0;
    const blendStep = 1 - Math.exp(-5.5 * dt);
    this._cameraBlend += (targetBlend - this._cameraBlend) * blendStep;
    const b = this._cameraBlend;
    const smoothB = b * b * (3 - 2 * b);

    // --- 1. Cámara Tercera Persona (3D) ---
    const yawDiff = Math.atan2(
      Math.sin(this.hovercraft.yaw - this._camHeading),
      Math.cos(this.hovercraft.yaw - this._camHeading)
    );
    const headingFollow = this.hovercraft.isDrifting ? 3.2 : 5.4;
    this._camHeading += yawDiff * (1 - Math.exp(-headingFollow * dt));

    const camFwdX = -Math.sin(this._camHeading);
    const camFwdZ = -Math.cos(this._camHeading);

    const speedRatio = Math.min(1.2, this.hovercraft.horizontalSpeed / 40);
    // Cámara 3D más elevada e inclinada hacia adelante para encuadrar el aerodeslizador abajo
    // y ofrecer amplia visibilidad anticipada de obstáculos, rampas y trazadas
    const distBehind = 11.4 + speedRatio * 1.4;
    const height3D = 7.2 + Math.max(0, pos.y - 0.5) * 0.5;

    this._desiredPos3D.set(
      pos.x - camFwdX * distBehind,
      Math.max(3.6, pos.y + height3D),
      pos.z - camFwdZ * distBehind
    );
    this._desiredTarget3D.set(
      pos.x + camFwdX * 21.5,
      pos.y + 1.1,
      pos.z + camFwdZ * 21.5
    );

    const posLerp3D = 1 - Math.exp(-8.5 * dt);
    this._camPos3D.lerp(this._desiredPos3D, posLerp3D);
    this._camTarget3D.lerp(this._desiredTarget3D, 1 - Math.exp(-11 * dt));

    // --- 2. Cámara Cenital (Top-Down) ajustada al canal ligeramente más estrecho ---
    const trackAhead = this.track.getTrackInfoAtZ(pos.z - 26);
    this._desiredPosTop.set(
      THREE.MathUtils.lerp(pos.x, trackAhead.centerX, 0.35),
      72 + speedRatio * 7,
      pos.z - 7
    );
    this._desiredTargetTop.set(
      THREE.MathUtils.lerp(pos.x, trackAhead.centerX, 0.42),
      0,
      pos.z - 23
    );

    const posLerpTop = 1 - Math.exp(-6.5 * dt);
    this._camPosTop.lerp(this._desiredPosTop, posLerpTop);
    this._camTargetTop.lerp(this._desiredTargetTop, posLerpTop);

    this._blendedPos.lerpVectors(this._camPos3D, this._camPosTop, smoothB);
    this._blendedTarget.lerpVectors(this._camTarget3D, this._camTargetTop, smoothB);

    const targetFov3D = 60 + speedRatio * 4.5 + (this.hovercraft.isTurbo ? 8.0 : 0);
    const targetFovTop = 52;
    const activeFov = THREE.MathUtils.lerp(targetFov3D, targetFovTop, smoothB);

    // Interpolación suave inicial desde la cámara orbital 360° hasta la vista de juego activa
    if (this._entryTransition < 1) {
      this._entryTransition = Math.min(1, this._entryTransition + dt / 1.05);
      const t = this._entryTransition;
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.camera.position.lerpVectors(this._entryStartPos, this._blendedPos, ease);
      this._currentLookAt.lerpVectors(this._entryStartTarget, this._blendedTarget, ease);
      this.camera.fov = THREE.MathUtils.lerp(this._entryStartFov, activeFov, ease);
    } else {
      this.camera.position.copy(this._blendedPos);
      this._currentLookAt.copy(this._blendedTarget);
      this.camera.fov += (activeFov - this.camera.fov) * Math.min(1, dt * 6.5);
    }

    if (this._camShake > 0.001) {
      const shakeAmt = this._camShake * (1 - smoothB * 0.5);
      this.camera.position.x += (Math.random() - 0.5) * shakeAmt;
      this.camera.position.y += (Math.random() - 0.5) * shakeAmt * 0.7;
      this._camShake *= Math.exp(-11 * dt);
    }

    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this._currentLookAt);
  }

  _updateLightingAndSky() {
    const pos = this.hovercraft.position;
    this.skyDome.position.copy(this.camera.position);

    this.sunLight.position.set(
      pos.x + SUN_DIR.x * 50,
      pos.y + Math.max(18, SUN_DIR.y * 90),
      pos.z + SUN_DIR.z * 50
    );
    this.sunLight.target.position.set(pos.x, pos.y, pos.z);
    this.sunLight.target.updateMatrixWorld();
  }

  _step(dt) {
    this.elapsedTime += dt;

    const inputState = this.input.update();
    this.hud.setGamepadConnected(this.input.gamepadConnected);

    if (inputState.muteTogglePressed) {
      this.toggleMute();
    }

    // --- Estado 'start' (Mundo vivo en espera con órbita 360°; controles bloqueados hasta Play / A / Enter) ---
    if (this.gameState === 'start') {
      if (inputState.confirmPressed) {
        this.startGame();
        return;
      }
      this.hovercraft.updateIdle(dt);
      const fwd = this.hovercraft.getForwardVector2D();
      this.water.update(dt, this.hovercraft.position, fwd.x, fwd.z, 0);
      this.track.update(this.hovercraft.position.z, this.elapsedTime, this.hovercraft.position.x);
      this.obstacles.update(dt, this.elapsedTime, this.hovercraft, this._idleNoopCallbacks, false);
      this._updateCamera(dt);
      this._updateLightingAndSky();
      return;
    }

    // --- Estado 'gameover' ---
    if (this.gameState === 'gameover') {
      if (inputState.confirmPressed) {
        this.startGame();
        return;
      }
      const env = { inCurrentZone: false, currentPushX: 0, currentPushZ: 0 };
      this.hovercraft.update(dt, { throttle: 0, brake: 0.65, steer: 0, drift: false }, env);
      const fwd = this.hovercraft.getForwardVector2D();
      this.water.update(dt, this.hovercraft.position, fwd.x, fwd.z, this.hovercraft.horizontalSpeed);
      this.track.update(this.hovercraft.position.z, this.elapsedTime, this.hovercraft.position.x);
      this._updateCamera(dt);
      this._updateLightingAndSky();
      return;
    }

    // --- Estado 'playing' ---
    if (inputState.cameraTogglePressed) {
      this.toggleCameraMode();
    }

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0) {
      this.hud.update({
        score: this.score,
        timeRemaining: 0,
        speedKmh: this.hovercraft.getSpeedKmh(),
        maxSpeedKmh: this.hovercraft.getMaxSpeedKmh(),
        integrity: this.hovercraft.integrity,
        isTurbo: false,
        isDrifting: false,
        isAirborne: this.hovercraft.isAirborne,
        inCurrent: false
      });
      this.finishGame('timeout');
      return;
    }

    // Interacciones con objetivos, relojes, rampas, aros, corrientes y obstáculos
    const envState = this.obstacles.update(dt, this.elapsedTime, this.hovercraft, {
      onTargetCollected: () => {
        this.score += TARGET_POINTS;
        this.targetsCollected += 1;
        this.audio.playTargetPickup(false);
        this.hud.showToast(this.i18n.t('toastTarget', { pts: TARGET_POINTS }), 'amber');
      },
      onClockCollected: () => {
        this.timeRemaining += CLOCK_BONUS_SECONDS;
        this.audio.playClockPickup();
        this.hud.showTimeBonus(CLOCK_BONUS_SECONDS);
      },
      onAerialRingCollected: () => {
        this.score += AERIAL_RING_POINTS;
        this.targetsCollected += 1;
        this.audio.playTargetPickup(true);
        this.hud.showToast(this.i18n.t('toastAerialRing', { pts: AERIAL_RING_POINTS }), 'amber');
      },
      onRampLaunch: () => {
        this.hovercraft.launchFromRamp();
        this.audio.playRampLaunch();
        this.hud.showToast(this.i18n.t('toastRampLaunch'), 'blue');
      },
      onObstacleHit: (item, nx, nz, overlap) => {
        const { intensity, damageResult } = this.hovercraft.applyObstacleCollision(
          nx,
          nz,
          overlap,
          item.subtype
        );
        this._camShake = Math.min(1.15, 0.35 + intensity * 0.58);
        if (!damageResult?.destroyed) {
          this.audio.playCollision(intensity);
        }
        this._handleDamageFeedback(damageResult);
      }
    });

    if (this.gameState !== 'playing') return;

    this.hovercraft.update(dt, inputState, envState, {
      onSplash: (intensity) => {
        this.audio.playSplash(intensity);
        this._camShake = Math.max(this._camShake, intensity * 0.25);
      },
      onBankCollision: (intensity, damageResult) => {
        this._camShake = Math.max(this._camShake, intensity * 0.35);
        if (!damageResult?.destroyed) {
          this.audio.playCollision(intensity * 0.75);
        }
        this._handleDamageFeedback(damageResult);
      }
    });

    if (this.gameState !== 'playing') return;

    if (this.hovercraft.position.z < this._furthestZ) {
      const gainedMeters = this._furthestZ - this.hovercraft.position.z;
      this._furthestZ = this.hovercraft.position.z;
      this.distanceMeters += gainedMeters;
      this.score += gainedMeters * 0.15;
    }

    const speedKmh = this.hovercraft.getSpeedKmh();
    if (speedKmh > this.topSpeedKmh) {
      this.topSpeedKmh = speedKmh;
    }

    const fwd = this.hovercraft.getForwardVector2D();
    this.water.update(dt, this.hovercraft.position, fwd.x, fwd.z, this.hovercraft.horizontalSpeed);
    this.track.update(this.hovercraft.position.z, this.elapsedTime, this.hovercraft.position.x);
    this._updateCamera(dt);
    this._updateLightingAndSky();

    this.audio.updateContinuous({
      active: true,
      speedNorm: this.hovercraft.horizontalSpeed / 38.5,
      throttle: inputState.throttle,
      driftIntensity: this.hovercraft.driftIntensity,
      turboActive: this.hovercraft.isTurbo,
      isAirborne: this.hovercraft.isAirborne
    });

    this.hud.update({
      score: this.score,
      timeRemaining: this.timeRemaining,
      speedKmh,
      maxSpeedKmh: this.hovercraft.getMaxSpeedKmh(),
      integrity: this.hovercraft.integrity,
      isTurbo: this.hovercraft.isTurbo,
      isDrifting: this.hovercraft.isDrifting,
      isAirborne: this.hovercraft.isAirborne,
      inCurrent: this.hovercraft.inCurrent
    });
  }

  _bindResize() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
  }

  _startLoop() {
    const tick = (timestamp) => {
      requestAnimationFrame(tick);
      if (!this._lastTimestamp) this._lastTimestamp = timestamp;
      const dt = Math.min(0.05, Math.max(0.001, (timestamp - this._lastTimestamp) / 1000));
      this._lastTimestamp = timestamp;

      this._step(dt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }
}

new HovercraftSimulator();
