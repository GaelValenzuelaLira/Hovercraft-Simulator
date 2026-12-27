/**
 * Hovercraft.js
 * Modelo 3D procedural del aerodeslizador, física arcade sobre agua, sistema de integridad/daño
 * y pools optimizados de partículas de espuma y humo de motor.
 *
 * Características:
 * - Paleta deportiva viva (rojo deportivo, azul eléctrico, blanco perla, detalles naranja y cromo).
 * - Regla estricta SIN REVERSA: frenar reduce la velocidad hasta 0 y jamás retrocede.
 * - Integridad (0–100%): daño proporcional al impacto contra rocas, boyas y orillas con cooldown de ~0.5s.
 * - Humo gris/oscuro desde la turbina trasera al superar el 50% de daño, aumentando con el deterioro.
 * - Flotación física real activa tanto en juego como en standby (pantalla de título).
 */

import * as THREE from 'three';

const BASE_MAX_SPEED = 38.5;
const TURBO_MAX_SPEED = 54.5;
const ACCEL_RATE = 24.5;
const TURBO_ACCEL_RATE = 42.0;
const BRAKE_DECEL = 40.0;
const NATURAL_DRAG = 0.42;
const GRAVITY = 26.5;

const MAX_SPRAY_PARTICLES = 160;
const MAX_SMOKE_PARTICLES = 96;
const DAMAGE_COOLDOWN_SEC = 0.52;

function createSprayTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(242, 248, 255, 0.88)');
  grad.addColorStop(0.45, 'rgba(215, 228, 240, 0.45)');
  grad.addColorStop(1, 'rgba(205, 220, 234, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSmokeTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Textura suave de voluta de humo (el tono gris/oscuro se controla por color de vértice)
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.5, 'rgba(235, 235, 235, 0.48)');
  grad.addColorStop(1, 'rgba(200, 200, 200, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Hovercraft {
  constructor(scene, water, trackGenerator) {
    this.scene = scene;
    this.water = water;
    this.track = trackGenerator;

    this.collisionRadius = 1.85;

    // Estado cinemático
    this.position = new THREE.Vector3(0, 0.3, -4);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.speed = 0;
    this.horizontalSpeed = 0;
    this.lateralSpeed = 0;

    // Estado de conducción
    this.isAirborne = false;
    this.airTime = 0;
    this.turboTimer = 0;
    this.isTurbo = false;
    this.isDrifting = false;
    this.driftIntensity = 0;
    this.inCurrent = false;

    // Sistema de integridad / daño
    this.maxIntegrity = 100;
    this.integrity = 100;
    this._damageCooldown = 0;
    this._smokeEmitAccum = 0;

    // Orientación visual suavizada
    this._pitch = 0;
    this._roll = 0;
    this._fanAngle = 0;
    this._rudderAngle = 0;
    this._bankHitCooldown = 0;
    this._minZReached = -4;
    this._time = 0;
    this._forward2D = { x: 0, z: -1 };

    // Modelo 3D
    this.root = new THREE.Group();
    this.visualBody = new THREE.Group();
    this.root.add(this.visualBody);
    this._fanRotor = null;
    this._rudders = [];
    this._skirtMesh = null;
    this._turboExhaustMat = null;

    this._buildModel();
    this.scene.add(this.root);

    // Pools pre-asignados de partículas (espuma de agua + humo de daño)
    this._initSprayParticles();
    this._initSmokeParticles();
  }

  _buildModel() {
    const matSkirt = new THREE.MeshStandardMaterial({
      color: 0x181c22,
      roughness: 0.84,
      metalness: 0.1
    });
    const matHull = new THREE.MeshStandardMaterial({
      color: 0x1678f0,
      emissive: 0x06285a,
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.52
    });
    const matHullUpper = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.22
    });
    const matMetal = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      roughness: 0.2,
      metalness: 0.85
    });
    const matCanopy = new THREE.MeshStandardMaterial({
      color: 0x0d2b4e,
      roughness: 0.08,
      metalness: 0.9
    });
    const matAccent = new THREE.MeshStandardMaterial({
      color: 0xf03a24,
      emissive: 0x5c1108,
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.28
    });
    const matOrangeAccent = new THREE.MeshStandardMaterial({
      color: 0xff821c,
      emissive: 0x592700,
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.25
    });
    const matNavRed = new THREE.MeshStandardMaterial({
      color: 0xc94a4a,
      emissive: 0x5c1919,
      emissiveIntensity: 0.6,
      roughness: 0.3
    });
    const matNavGreen = new THREE.MeshStandardMaterial({
      color: 0x3b9b6d,
      emissive: 0x154d32,
      emissiveIntensity: 0.6,
      roughness: 0.3
    });
    const matHeadlight = new THREE.MeshStandardMaterial({
      color: 0xf0f4f8,
      emissive: 0xc8d8ea,
      emissiveIntensity: 0.5,
      roughness: 0.2
    });
    this._turboExhaustMat = new THREE.MeshStandardMaterial({
      color: 0x32465c,
      emissive: 0x0a84ff,
      emissiveIntensity: 0.0,
      roughness: 0.4,
      metalness: 0.5
    });

    // --- 1. Faldón neumático inferior ---
    const skirtGroup = new THREE.Group();
    const skirtShape = new THREE.Shape();
    skirtShape.moveTo(-1.18, -1.6);
    skirtShape.quadraticCurveTo(-1.32, 0.2, -0.95, 1.85);
    skirtShape.quadraticCurveTo(0, 2.52, 0.95, 1.85);
    skirtShape.quadraticCurveTo(1.32, 0.2, 1.18, -1.6);
    skirtShape.quadraticCurveTo(0, -2.05, -1.18, -1.6);

    const skirtGeo = new THREE.ExtrudeGeometry(skirtShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.16,
      bevelThickness: 0.14
    });
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMesh = new THREE.Mesh(skirtGeo, matSkirt);
    skirtMesh.position.y = 0.04;
    skirtMesh.castShadow = true;
    skirtMesh.receiveShadow = true;
    skirtGroup.add(skirtMesh);

    const ribGeo = new THREE.BoxGeometry(0.16, 0.34, 0.28);
    for (let i = -3; i <= 3; i++) {
      const z = i * 0.5;
      const w = 1.33 - Math.abs(i) * 0.05;
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(ribGeo, i % 2 === 0 ? matAccent : matOrangeAccent);
        rib.position.set(side * w, 0.28, z);
        skirtGroup.add(rib);
      }
    }
    this._skirtMesh = skirtGroup;
    this.visualBody.add(skirtGroup);

    // --- 2. Casco principal ---
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-1.05, -1.48);
    hullShape.quadraticCurveTo(-1.16, 0.2, -0.82, 1.72);
    hullShape.quadraticCurveTo(0, 2.34, 0.82, 1.72);
    hullShape.quadraticCurveTo(1.16, 0.2, 1.05, -1.48);
    hullShape.quadraticCurveTo(0, -1.85, -1.05, -1.48);

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.28,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.08,
      bevelThickness: 0.08
    });
    hullGeo.rotateX(-Math.PI / 2);
    const hullBase = new THREE.Mesh(hullGeo, matHull);
    hullBase.position.y = 0.52;
    hullBase.castShadow = true;
    hullBase.receiveShadow = true;
    this.visualBody.add(hullBase);

    const deckUpper = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.22, 2.85), matHullUpper);
    deckUpper.position.set(0, 0.86, -0.15);
    deckUpper.castShadow = true;
    this.visualBody.add(deckUpper);

    const bowCap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.78, 0.95, 6), matHullUpper);
    bowCap.rotation.x = -Math.PI / 2;
    bowCap.scale.set(1.25, 1.0, 0.32);
    bowCap.position.set(0, 0.84, -1.78);
    this.visualBody.add(bowCap);

    const trimGeo = new THREE.BoxGeometry(0.09, 0.11, 2.78);
    const accentGeo = new THREE.BoxGeometry(0.09, 0.085, 2.55);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(trimGeo, matMetal);
      rail.position.set(side * 1.07, 0.72, -0.08);
      this.visualBody.add(rail);

      const stripe = new THREE.Mesh(accentGeo, matAccent);
      stripe.position.set(side * 0.78, 0.93, -0.18);
      this.visualBody.add(stripe);
    }

    const bowStripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 1.05), matAccent);
    bowStripe.position.set(0, 0.97, -1.35);
    this.visualBody.add(bowStripe);

    // --- 3. Cabina acristalada ---
    const canopyGeo = new THREE.SphereGeometry(0.74, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const canopy = new THREE.Mesh(canopyGeo, matCanopy);
    canopy.scale.set(0.95, 0.74, 1.85);
    canopy.position.set(0, 0.92, -0.45);
    canopy.castShadow = true;
    this.visualBody.add(canopy);

    const archGeo = new THREE.TorusGeometry(0.68, 0.045, 8, 18, Math.PI);
    const arch = new THREE.Mesh(archGeo, matMetal);
    arch.scale.set(1.04, 0.85, 1.0);
    arch.position.set(0, 0.92, 0.22);
    this.visualBody.add(arch);

    const navGeo = new THREE.SphereGeometry(0.065, 8, 8);
    const portLight = new THREE.Mesh(navGeo, matNavRed);
    portLight.position.set(-0.92, 0.82, -1.35);
    const starboardLight = new THREE.Mesh(navGeo, matNavGreen);
    starboardLight.position.set(0.92, 0.82, -1.35);
    this.visualBody.add(portLight, starboardLight);

    const headGeo = new THREE.BoxGeometry(0.24, 0.065, 0.08);
    for (const side of [-1, 1]) {
      const hl = new THREE.Mesh(headGeo, matHeadlight);
      hl.position.set(side * 0.42, 0.82, -2.14);
      this.visualBody.add(hl);
    }

    // --- 4. Turbina trasera carenada y ventilador animado ---
    const shroudGroup = new THREE.Group();
    shroudGroup.position.set(0, 1.54, 1.32);

    const shroudOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.84, 0.88, 0.62, 22, 1, true),
      matAccent
    );
    shroudOuter.rotation.x = Math.PI / 2;
    shroudOuter.castShadow = true;
    shroudGroup.add(shroudOuter);

    const shroudInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.8, 0.62, 22, 1, true),
      matHull
    );
    shroudInner.rotation.x = Math.PI / 2;
    shroudInner.material.side = THREE.BackSide;
    shroudGroup.add(shroudInner);

    const lipGeo = new THREE.TorusGeometry(0.82, 0.06, 8, 24);
    const frontLip = new THREE.Mesh(lipGeo, matHullUpper);
    frontLip.position.z = -0.3;
    const rearLip = new THREE.Mesh(lipGeo, matHullUpper);
    rearLip.position.z = 0.3;
    shroudGroup.add(frontLip, rearLip);

    const strutGeo = new THREE.BoxGeometry(0.15, 0.68, 0.42);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(strutGeo, matOrangeAccent);
      strut.position.set(side * 0.62, -0.58, 0.02);
      strut.rotation.z = side * 0.25;
      shroudGroup.add(strut);
    }

    const hubExhaust = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.22, 0.36, 10),
      this._turboExhaustMat
    );
    hubExhaust.rotation.x = Math.PI / 2;
    hubExhaust.position.z = 0.14;
    shroudGroup.add(hubExhaust);

    const rotor = new THREE.Group();
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.24, 10), matMetal);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    const bladeGeo = new THREE.BoxGeometry(0.15, 0.64, 0.035);
    const bladeCount = 6;
    for (let i = 0; i < bladeCount; i++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.z = (i / bladeCount) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, matMetal);
      blade.position.y = 0.39;
      blade.rotation.y = 0.36;
      bladePivot.add(blade);
      rotor.add(bladePivot);
    }
    this._fanRotor = rotor;
    shroudGroup.add(rotor);

    const rudderGeo = new THREE.BoxGeometry(0.08, 1.24, 0.44);
    const rudderTipGeo = new THREE.BoxGeometry(0.09, 0.26, 0.46);
    for (const side of [-1, 1]) {
      const rudderPivot = new THREE.Group();
      rudderPivot.position.set(side * 0.36, 0, 0.36);
      const rudderMesh = new THREE.Mesh(rudderGeo, matHullUpper);
      rudderMesh.position.z = 0.16;
      const rudderTip = new THREE.Mesh(rudderTipGeo, matOrangeAccent);
      rudderTip.position.set(0, 0.5, 0.16);
      rudderPivot.add(rudderMesh, rudderTip);
      shroudGroup.add(rudderPivot);
      this._rudders.push(rudderPivot);
    }

    this.visualBody.add(shroudGroup);
  }

  /**
   * Pool pre-asignado de partículas de espuma y salpicadura.
   */
  _initSprayParticles() {
    this._sprayParticles = [];
    this._sprayPositions = new Float32Array(MAX_SPRAY_PARTICLES * 3);
    this._sprayCursor = 0;

    for (let i = 0; i < MAX_SPRAY_PARTICLES; i++) {
      this._sprayParticles.push({
        active: false,
        x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, maxAge: 0.65
      });
      this._sprayPositions[i * 3 + 1] = -50;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._sprayPositions, 3));

    this._sprayTexture = createSprayTexture();
    const mat = new THREE.PointsMaterial({
      size: 0.76,
      map: this._sprayTexture,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      color: 0xf5f8fb,
      sizeAttenuation: true
    });

    this.particleSystem = new THREE.Points(geo, mat);
    this.particleSystem.frustumCulled = false;
    this.scene.add(this.particleSystem);
  }

  /**
   * Pool pre-asignado de partículas de humo gris/oscuro del motor cuando el daño >= 50%.
   */
  _initSmokeParticles() {
    this._smokeParticles = [];
    this._smokePositions = new Float32Array(MAX_SMOKE_PARTICLES * 3);
    this._smokeColors = new Float32Array(MAX_SMOKE_PARTICLES * 3);
    this._smokeCursor = 0;

    for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
      this._smokeParticles.push({
        active: false,
        x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0,
        age: 0, maxAge: 1.1,
        shade: 0.3
      });
      this._smokePositions[i * 3 + 1] = -50;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this._smokePositions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this._smokeColors, 3));

    this._smokeTexture = createSmokeTexture();
    const mat = new THREE.PointsMaterial({
      size: 1.85,
      map: this._smokeTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      sizeAttenuation: true
    });

    this.smokeSystem = new THREE.Points(geo, mat);
    this.smokeSystem.frustumCulled = false;
    this.scene.add(this.smokeSystem);
  }

  _spawnSprayParticle(x, y, z, vx, vy, vz, maxAge = 0.6) {
    const p = this._sprayParticles[this._sprayCursor];
    this._sprayCursor = (this._sprayCursor + 1) % MAX_SPRAY_PARTICLES;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
  }

  _spawnSmokeParticle(x, y, z, vx, vy, vz, shade, maxAge = 1.15) {
    const p = this._smokeParticles[this._smokeCursor];
    this._smokeCursor = (this._smokeCursor + 1) % MAX_SMOKE_PARTICLES;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.shade = shade;
  }

  _emitSplashBurst(intensity = 1) {
    const count = Math.floor(20 * Math.min(1.4, intensity));
    const wh = this.water.getHeightAt(this.position.x, this.position.z);
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = (3.5 + Math.random() * 5.2) * intensity;
      this._spawnSprayParticle(
        this.position.x + Math.cos(ang) * 1.4,
        wh + 0.15,
        this.position.z + Math.sin(ang) * 1.6,
        Math.cos(ang) * spd + this.velocity.x * 0.25,
        2.5 + Math.random() * 4.0 * intensity,
        Math.sin(ang) * spd + this.velocity.z * 0.25,
        0.5 + Math.random() * 0.32
      );
    }
  }

  _updateSprayParticles(dt, fwdX, fwdZ, rightX, rightZ) {
    if (!this.isAirborne && this.horizontalSpeed > 2.5) {
      const wh = this.water.getHeightAt(this.position.x, this.position.z);
      const sternX = this.position.x - fwdX * 1.9;
      const sternZ = this.position.z - fwdZ * 1.9;

      const emitCount = this.isTurbo ? 3 : 2;
      for (let i = 0; i < emitCount; i++) {
        const side = (Math.random() - 0.5) * 1.85;
        const spread = (Math.random() - 0.5) * 2.2;
        this._spawnSprayParticle(
          sternX + rightX * side,
          wh + 0.18 + Math.random() * 0.14,
          sternZ + rightZ * side,
          -fwdX * (4.5 + this.horizontalSpeed * 0.2) + rightX * spread,
          0.9 + Math.random() * 1.35,
          -fwdZ * (4.5 + this.horizontalSpeed * 0.2) + rightZ * spread,
          0.4 + Math.random() * 0.3
        );
      }

      if (this.driftIntensity > 0.18) {
        const slideDir = Math.sign(this.lateralSpeed) || 1;
        const driftCount = Math.ceil(this.driftIntensity * 3);
        for (let i = 0; i < driftCount; i++) {
          const along = (Math.random() - 0.5) * 2.1;
          this._spawnSprayParticle(
            this.position.x + fwdX * along + rightX * slideDir * 1.15,
            wh + 0.15,
            this.position.z + fwdZ * along + rightZ * slideDir * 1.15,
            rightX * slideDir * (3.5 + Math.random() * 3.2) - fwdX * 2.0,
            1.5 + Math.random() * 1.9,
            rightZ * slideDir * (3.5 + Math.random() * 3.2) - fwdZ * 2.0,
            0.44 + Math.random() * 0.26
          );
        }
      }
    }

    const posArr = this._sprayPositions;
    const damp = Math.exp(-1.8 * dt);
    for (let i = 0; i < MAX_SPRAY_PARTICLES; i++) {
      const p = this._sprayParticles[i];
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        posArr[i * 3 + 1] = -50;
        continue;
      }

      p.vy -= 7.8 * dt;
      p.vx *= damp;
      p.vz *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05) p.y = 0.05;

      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;
    }

    this.particleSystem.geometry.attributes.position.needsUpdate = true;
  }

  /**
   * Emite y actualiza el humo gris/oscuro desde la turbina trasera cuando daño >= 50%.
   */
  _updateSmokeParticles(dt, fwdX, fwdZ, rightX, rightZ) {
    const damageRatio = this.getDamageRatio();

    if (damageRatio >= 0.5) {
      // Severidad normalizada de 0 (al 50% de daño) a 1 (al 100% de daño)
      const severity = Math.min(1, (damageRatio - 0.5) / 0.5);
      // Frecuencia creciente: ~14 partículas/s al 50% -> ~44 partículas/s al 100%
      const emitRate = 14 + severity * 30;
      this._smokeEmitAccum += dt * emitRate;

      const engineX = this.position.x - fwdX * 1.55;
      const engineY = this.position.y + 1.55;
      const engineZ = this.position.z - fwdZ * 1.55;

      while (this._smokeEmitAccum >= 1) {
        this._smokeEmitAccum -= 1;
        const jitterR = (Math.random() - 0.5) * 0.65;
        const jitterY = (Math.random() - 0.5) * 0.35;
        // Humo pasa de gris medio (0.44) a gris carbón muy oscuro (0.14) al empeorar el daño
        const shade = (0.42 - severity * 0.26) * (0.85 + Math.random() * 0.3);

        this._spawnSmokeParticle(
          engineX + rightX * jitterR,
          engineY + jitterY,
          engineZ + rightZ * jitterR,
          this.velocity.x * 0.35 - fwdX * (2.6 + severity * 2.2) + rightX * ((Math.random() - 0.5) * 2.2),
          2.2 + severity * 2.4 + Math.random() * 1.4,
          this.velocity.z * 0.35 - fwdZ * (2.6 + severity * 2.2) + rightZ * ((Math.random() - 0.5) * 2.2),
          shade,
          0.95 + severity * 0.55 + Math.random() * 0.35
        );
      }
    } else {
      this._smokeEmitAccum = 0;
    }

    const posArr = this._smokePositions;
    const colArr = this._smokeColors;
    const drag = Math.exp(-1.35 * dt);
    let anyActive = false;

    for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
      const p = this._smokeParticles[i];
      if (!p.active) continue;
      anyActive = true;

      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        posArr[i * 3 + 1] = -50;
        continue;
      }

      const lifeT = p.age / p.maxAge;
      p.vx *= drag;
      p.vz *= drag;
      p.vy *= Math.exp(-0.4 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;

      // Oscurecimiento/desvanecimiento suave al disiparse el humo
      const fade = 1.0 - lifeT * 0.55;
      const c = p.shade * fade;
      colArr[i * 3] = c;
      colArr[i * 3 + 1] = c * 1.02;
      colArr[i * 3 + 2] = c * 1.06;
    }

    if (anyActive || damageRatio >= 0.5) {
      this.smokeSystem.geometry.attributes.position.needsUpdate = true;
      this.smokeSystem.geometry.attributes.color.needsUpdate = true;
    }
  }

  getDamageRatio() {
    return 1 - this.integrity / this.maxIntegrity;
  }

  /**
   * Aplica daño respetando un enfriamiento de ~0.5s para evitar daño múltiple en un mismo roce.
   */
  applyDamage(rawAmount) {
    if (this._damageCooldown > 0 || this.integrity <= 0) {
      return {
        applied: false,
        amount: 0,
        integrity: this.integrity,
        damageRatio: this.getDamageRatio(),
        destroyed: this.integrity <= 0
      };
    }

    const prevIntegrity = this.integrity;
    const amount = Math.max(1, Math.round(rawAmount));
    this.integrity = Math.max(0, this.integrity - amount);
    this._damageCooldown = DAMAGE_COOLDOWN_SEC;

    return {
      applied: true,
      amount,
      prevIntegrity,
      integrity: this.integrity,
      damageRatio: this.getDamageRatio(),
      destroyed: this.integrity <= 0
    };
  }

  reset() {
    this.position.set(0, 0.35, -4);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.speed = 0;
    this.horizontalSpeed = 0;
    this.lateralSpeed = 0;
    this.isAirborne = false;
    this.airTime = 0;
    this.turboTimer = 0;
    this.isTurbo = false;
    this.isDrifting = false;
    this.driftIntensity = 0;
    this.inCurrent = false;

    this.integrity = this.maxIntegrity;
    this._damageCooldown = 0;
    this._smokeEmitAccum = 0;

    this._pitch = 0;
    this._roll = 0;
    this._rudderAngle = 0;
    this._bankHitCooldown = 0;
    this._minZReached = -4;

    // Limpiar pools de partículas de espuma y humo
    for (let i = 0; i < MAX_SPRAY_PARTICLES; i++) {
      this._sprayParticles[i].active = false;
      this._sprayPositions[i * 3 + 1] = -50;
    }
    this.particleSystem.geometry.attributes.position.needsUpdate = true;

    for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
      this._smokeParticles[i].active = false;
      this._smokePositions[i * 3 + 1] = -50;
    }
    this.smokeSystem.geometry.attributes.position.needsUpdate = true;

    this._syncTransform();
  }

  triggerTurbo(duration = 2.4, boostImpulse = 13.5) {
    this.turboTimer = Math.max(this.turboTimer, duration);
    this.isTurbo = true;

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const targetMinSpeed = Math.min(TURBO_MAX_SPEED, Math.max(this.speed + boostImpulse, 44));
    const delta = Math.max(0, targetMinSpeed - this.speed);
    this.velocity.x += fwdX * delta;
    this.velocity.z += fwdZ * delta;
    this.speed = targetMinSpeed;
  }

  launchFromRamp() {
    this.triggerTurbo(2.2, 12.0);
    this.isAirborne = true;
    this.airTime = 0;
    this.velocity.y = 14.4;
    this.position.y = Math.max(this.position.y, 2.3);
    this._pitch = 0.28;
  }

  /**
   * Colisión contra roca, islote o boya: rebote suave + daño proporcional al impacto.
   */
  applyObstacleCollision(nx, nz, overlap, subtype = 'rock') {
    this.position.x += nx * (overlap + 0.35);
    this.position.z += nz * (overlap + 0.35);

    const impactSpeed = this.horizontalSpeed;
    this.velocity.x *= 0.42;
    this.velocity.z *= 0.42;

    const bounceStrength = Math.max(5.5, Math.min(13.0, impactSpeed * 0.45));
    this.velocity.x += nx * bounceStrength;
    this.velocity.z += nz * bounceStrength;

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const newFwd = Math.max(0, this.velocity.x * fwdX + this.velocity.z * fwdZ);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const newLat = this.velocity.x * rightX + this.velocity.z * rightZ;

    this.velocity.x = fwdX * newFwd + rightX * newLat;
    this.velocity.z = fwdZ * newFwd + rightZ * newLat;
    this.speed = newFwd;

    this._emitSplashBurst(0.65);

    // Daño proporcional a la fuerza del impacto (rocas dañan algo más que boyas)
    const subtypeMult = subtype === 'buoy' ? 0.72 : 1.0;
    const rawDamage = THREE.MathUtils.clamp((9 + impactSpeed * 0.62) * subtypeMult, 8, 34);
    const damageResult = this.applyDamage(rawDamage);

    return {
      intensity: Math.min(1.2, impactSpeed / 26),
      damageResult
    };
  }

  update(dt, input, envState, callbacks = {}) {
    this._time += dt;
    if (this._bankHitCooldown > 0) this._bankHitCooldown = Math.max(0, this._bankHitCooldown - dt);
    if (this._damageCooldown > 0) this._damageCooldown = Math.max(0, this._damageCooldown - dt);

    const throttle = input ? input.throttle : 0;
    const brake = input ? input.brake : 0;
    const steer = input ? input.steer : 0;
    const wantDrift = Boolean(input && input.drift);

    if (this.turboTimer > 0) {
      this.turboTimer = Math.max(0, this.turboTimer - dt);
    }
    this.isTurbo = this.turboTimer > 0;

    // --- 1. Dirección y Derrape ---
    const movingForDrift = this.horizontalSpeed > 7.5 && !this.isAirborne;
    this.isDrifting = wantDrift && movingForDrift && Math.abs(steer) > 0.04;

    const baseTurnRate = this.isAirborne ? 0.85 : (wantDrift && movingForDrift ? 2.72 : 1.78);
    const speedTurnFactor = 0.72 + Math.min(0.38, this.horizontalSpeed / 55);
    const yawDelta = -steer * baseTurnRate * speedTurnFactor * dt;
    this.yaw += yawDelta;

    const trackInfo = this.track.getTrackInfoAtZ(this.position.z);
    const relYaw = Math.atan2(
      Math.sin(this.yaw - trackInfo.yaw),
      Math.cos(this.yaw - trackInfo.yaw)
    );
    const maxRelYaw = 1.42;
    if (Math.abs(relYaw) > maxRelYaw) {
      this.yaw = trackInfo.yaw + Math.sign(relYaw) * maxRelYaw;
    }

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // --- 2. Velocidad (REGLA ESTRICTA SIN REVERSA) ---
    let vFwd = this.velocity.x * fwdX + this.velocity.z * fwdZ;
    let vLat = this.velocity.x * rightX + this.velocity.z * rightZ;
    if (vFwd < 0) vFwd = 0;

    const maxSpeed = this.isTurbo ? TURBO_MAX_SPEED : BASE_MAX_SPEED;
    const accel = this.isTurbo ? TURBO_ACCEL_RATE : ACCEL_RATE;

    if (brake > 0) {
      vFwd = Math.max(0, vFwd - BRAKE_DECEL * brake * dt);
      vLat *= Math.exp(-5.8 * dt);
    } else if (throttle > 0 || this.isTurbo) {
      const effectiveThrottle = this.isTurbo ? Math.max(throttle, 0.85) : throttle;
      if (vFwd < maxSpeed) {
        vFwd = Math.min(maxSpeed, vFwd + accel * effectiveThrottle * dt);
      } else {
        vFwd = Math.max(maxSpeed, vFwd - 11.5 * dt);
      }
    } else {
      vFwd *= Math.exp(-NATURAL_DRAG * dt);
      if (vFwd < 0.08) vFwd = 0;
    }

    const lateralGrip = this.isAirborne
      ? 0.45
      : (wantDrift && movingForDrift ? 1.52 : 4.15);
    vLat *= Math.exp(-lateralGrip * dt);

    if (this.isDrifting && throttle > 0.2) {
      vFwd = Math.min(maxSpeed, vFwd + 3.2 * dt);
    }

    this.velocity.x = fwdX * vFwd + rightX * vLat;
    this.velocity.z = fwdZ * vFwd + rightZ * vLat;

    this.inCurrent = Boolean(envState && envState.inCurrentZone);
    if (this.inCurrent && !this.isAirborne) {
      this.velocity.x += envState.currentPushX * dt * 0.9;
      this.velocity.z += envState.currentPushZ * dt * 0.9;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    const updatedFwd = Math.max(0, this.velocity.x * fwdX + this.velocity.z * fwdZ);
    this.speed = updatedFwd;
    this.lateralSpeed = this.velocity.x * rightX + this.velocity.z * rightZ;
    this.horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    const slipRatio = Math.min(1, Math.abs(this.lateralSpeed) / 14);
    this.driftIntensity = (wantDrift && movingForDrift)
      ? Math.max(slipRatio, Math.abs(steer) * 0.55)
      : slipRatio * 0.35;

    // --- 3. Contención contra orillas (con daño proporcional en choques fuertes) ---
    const newTrack = this.track.getTrackInfoAtZ(this.position.z);
    const bankLimit = newTrack.halfWidth - 2.35;
    const offsetX = this.position.x - newTrack.centerX;

    if (Math.abs(offsetX) > bankLimit) {
      const side = Math.sign(offsetX);
      this.position.x = newTrack.centerX + side * bankLimit;

      if (this.velocity.x * side > 0) {
        const grazeSpeed = Math.abs(this.velocity.x);
        this.velocity.x = -side * Math.max(3.0, grazeSpeed * 0.42);
        this.velocity.z *= 0.86;
        this.yaw += (newTrack.yaw - this.yaw) * 0.16;

        if (this._bankHitCooldown <= 0 && grazeSpeed > 3.8) {
          this._bankHitCooldown = 0.48;
          const bankDamage = grazeSpeed > 4.5
            ? this.applyDamage(THREE.MathUtils.clamp(5 + grazeSpeed * 0.48, 6, 18))
            : null;
          callbacks.onBankCollision?.(Math.min(1, grazeSpeed / 18), bankDamage);
        }
      }
    }

    if (this.position.z < this._minZReached) {
      this._minZReached = this.position.z;
    }
    if (this.position.z > this._minZReached + 45) {
      this.position.z = this._minZReached + 45;
      if (this.velocity.z > 0) this.velocity.z = 0;
    }

    // --- 4. Flotación vertical y saltos ---
    const extraChop = this.inCurrent ? 1.15 : 0;
    const waterY = this.water.getHeightAt(this.position.x, this.position.z, extraChop);
    const hoverClearance = 0.24 + Math.sin(this._time * 3.8) * 0.03;
    const targetWaterY = waterY + hoverClearance;

    if (this.isAirborne) {
      this.airTime += dt;
      this.velocity.y -= GRAVITY * dt;
      this.position.y += this.velocity.y * dt;

      if (this.position.y <= targetWaterY && this.velocity.y <= 0) {
        const impact = Math.min(1.4, Math.abs(this.velocity.y) / 14);
        this.position.y = targetWaterY;
        this.velocity.y = 0;
        this.isAirborne = false;
        this.airTime = 0;
        this._emitSplashBurst(impact);
        callbacks.onSplash?.(impact);
      }
    } else {
      this.position.y += (targetWaterY - this.position.y) * Math.min(1, dt * 14);
      this.velocity.y = 0;
    }

    // --- 5. Inclinación física (Pitch & Roll) y animaciones ---
    const slope = this.water.getSlopeAt(this.position.x, this.position.z);
    const wavePitch = -(slope.dHx * fwdX + slope.dHz * fwdZ) * 0.85;
    const waveRoll = (slope.dHx * rightX + slope.dHz * rightZ) * 0.85;

    let targetPitch = 0;
    if (this.isAirborne) {
      targetPitch = THREE.MathUtils.clamp(this.velocity.y * 0.024, -0.26, 0.34);
    } else {
      const accelPitch = throttle * 0.075 + (this.isTurbo ? 0.085 : 0) - brake * 0.11;
      targetPitch = accelPitch + wavePitch;
    }

    const driftRollBonus = this.isDrifting ? 0.11 : 0;
    const targetRoll = -steer * (0.16 + driftRollBonus) - (this.lateralSpeed * 0.008) + (this.isAirborne ? 0 : waveRoll);

    const smoothRate = 1 - Math.exp(-9.5 * dt);
    this._pitch += (targetPitch - this._pitch) * smoothRate;
    this._roll += (targetRoll - this._roll) * smoothRate;

    const fanRpm = 7 + throttle * 16 + this.horizontalSpeed * 0.55 + (this.isTurbo ? 18 : 0);
    this._fanAngle += fanRpm * dt;
    if (this._fanRotor) {
      this._fanRotor.rotation.z = this._fanAngle;
    }

    const targetRudder = steer * 0.48;
    this._rudderAngle += (targetRudder - this._rudderAngle) * (1 - Math.exp(-14 * dt));
    for (let i = 0; i < this._rudders.length; i++) {
      this._rudders[i].rotation.y = this._rudderAngle;
    }

    if (this._skirtMesh) {
      const breathe = 1 + Math.sin(this._time * 6.5) * 0.025 + (this.isAirborne ? 0.05 : 0);
      this._skirtMesh.scale.y = breathe;
    }

    if (this._turboExhaustMat) {
      const targetEmissive = this.isTurbo ? 0.85 : 0.0;
      this._turboExhaustMat.emissiveIntensity +=
        (targetEmissive - this._turboExhaustMat.emissiveIntensity) * Math.min(1, dt * 8);
    }

    this._syncTransform();
    this._updateSprayParticles(dt, fwdX, fwdZ, rightX, rightZ);
    this._updateSmokeParticles(dt, fwdX, fwdZ, rightX, rightZ);
  }

  /**
   * Flotación física real en estado Standby (pantalla de título):
   * responde al oleaje del agua y respira con la turbina al ralentí sin moverse de su lugar.
   */
  updateIdle(dt) {
    this._time += dt;
    const waterY = this.water.getHeightAt(this.position.x, this.position.z);
    const slope = this.water.getSlopeAt(this.position.x, this.position.z);

    const targetY = waterY + 0.25 + Math.sin(this._time * 3.2) * 0.035;
    this.position.y += (targetY - this.position.y) * Math.min(1, dt * 10);

    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const targetPitch = -(slope.dHx * fwdX + slope.dHz * fwdZ) * 0.95 + Math.sin(this._time * 1.4) * 0.015;
    const targetRoll = (slope.dHx * rightX + slope.dHz * rightZ) * 0.95 + Math.cos(this._time * 1.1) * 0.02;

    const smooth = 1 - Math.exp(-7.5 * dt);
    this._pitch += (targetPitch - this._pitch) * smooth;
    this._roll += (targetRoll - this._roll) * smooth;

    if (this._fanRotor) {
      this._fanAngle += 6.2 * dt;
      this._fanRotor.rotation.z = this._fanAngle;
    }

    if (this._skirtMesh) {
      this._skirtMesh.scale.y = 1 + Math.sin(this._time * 5.2) * 0.025;
    }

    this._syncTransform();
  }

  _syncTransform() {
    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.visualBody.rotation.x = this._pitch;
    this.visualBody.rotation.z = this._roll;
  }

  getForwardVector2D() {
    this._forward2D.x = -Math.sin(this.yaw);
    this._forward2D.z = -Math.cos(this.yaw);
    return this._forward2D;
  }

  getSpeedKmh() {
    return Math.round(this.horizontalSpeed * 3.6);
  }

  getMaxSpeedKmh() {
    return Math.round(TURBO_MAX_SPEED * 3.6);
  }

  dispose() {
    this.scene.remove(this.root);
    this.scene.remove(this.particleSystem);
    this.particleSystem.geometry.dispose();
    this.particleSystem.material.dispose();
    this._sprayTexture.dispose();

    this.scene.remove(this.smokeSystem);
    this.smokeSystem.geometry.dispose();
    this.smokeSystem.material.dispose();
    this._smokeTexture.dispose();
  }
}
