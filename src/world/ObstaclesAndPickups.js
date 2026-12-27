/**
 * ObstaclesAndPickups.js
 * Generación intuitiva de nivel optimizada con Object Pooling y geometrías compartidas:
 * - Cero creación/destrucción de geometrías al reciclar chunks (reutilización de pools).
 * - Frecuencia reducida y tensa de relojes coleccionables (+10s: 1 cada 4 chunks).
 * - Brillo emisivo y halos moderados para máxima legibilidad sin deslumbrar.
 * - Las ÚNICAS flechas del juego están sobre las rampas con turbo (cero flechas en agua/suelo).
 * - Breadcrumbing intuitivo hacia rampas, arcos de curva y pasillos seguros entre rocas.
 */

import * as THREE from 'three';
import { CHUNK_LENGTH } from './TrackGenerator.js';

function seededRand(seed) {
  const s = Math.sin(seed * 91.3458 + 17.13) * 47453.5453;
  return s - Math.floor(s);
}

/**
 * Texturas direccionales exclusivas de las rampas con turbo (las únicas flechas del juego).
 */
function createRampTextures() {
  const diffuseCanvas = document.createElement('canvas');
  diffuseCanvas.width = 256;
  diffuseCanvas.height = 512;
  const dCtx = diffuseCanvas.getContext('2d');

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = 256;
  emissiveCanvas.height = 512;
  const eCtx = emissiveCanvas.getContext('2d');

  dCtx.fillStyle = '#252e38';
  dCtx.fillRect(0, 0, 256, 512);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  dCtx.fillStyle = '#ff9f1c';
  dCtx.fillRect(8, 0, 14, 512);
  dCtx.fillRect(234, 0, 14, 512);

  eCtx.fillStyle = '#e07b10';
  eCtx.fillRect(8, 0, 14, 512);
  eCtx.fillRect(234, 0, 14, 512);

  const chevrons = 3;
  const step = 512 / chevrons;

  const drawChevrons = (ctx, outerColor, innerColor) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < chevrons; i++) {
      const cy = step * (i + 0.56);

      ctx.strokeStyle = outerColor;
      ctx.lineWidth = 36;
      ctx.beginPath();
      ctx.moveTo(44, cy + 44);
      ctx.lineTo(128, cy - 36);
      ctx.lineTo(212, cy + 44);
      ctx.stroke();

      ctx.strokeStyle = innerColor;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(58, cy + 36);
      ctx.lineTo(128, cy - 30);
      ctx.lineTo(198, cy + 36);
      ctx.stroke();
    }
  };

  drawChevrons(dCtx, '#ff7b14', '#ffe066');
  drawChevrons(eCtx, '#e66c10', '#f5c747');

  const map = new THREE.CanvasTexture(diffuseCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(emissiveCanvas);
  emissiveMap.wrapS = THREE.ClampToEdgeWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

function createGlowHaloTexture(innerRgba, midRgba) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 4, c, c, c);
  grad.addColorStop(0.0, innerRgba);
  grad.addColorStop(0.36, midRgba);
  grad.addColorStop(0.72, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Textura orgánica de espuma y remolinos para zonas de corriente (SIN flechas ni chevrones).
 */
function createWaterCurrentFoamTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 512);

  // Filamentos ondulados suaves de espuma marina (sin ninguna flecha)
  ctx.lineCap = 'round';
  const lanes = [46, 92, 134, 178, 212];
  for (let i = 0; i < lanes.length; i++) {
    const baseX = lanes[i];
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(240, 248, 255, 0.30)' : 'rgba(225, 244, 252, 0.22)';
    ctx.lineWidth = i % 2 === 0 ? 7 : 5;

    for (let s = 0; s < 3; s++) {
      const startY = s * 170 + (i * 31) % 70;
      const len = 85 + (i * 19) % 40;
      ctx.beginPath();
      ctx.moveTo(baseX, startY);
      ctx.bezierCurveTo(
        baseX + 8, startY + len * 0.33,
        baseX - 8, startY + len * 0.66,
        baseX, startY + len
      );
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createClockDialTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  ctx.fillStyle = '#f8fffd';
  ctx.beginPath();
  ctx.arc(c, c, c - 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#0fd69c';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(c, c, c - 14, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const isMajor = i % 3 === 0;
    const rOut = c - 26;
    const rIn = isMajor ? c - 50 : c - 40;
    ctx.strokeStyle = isMajor ? '#0c1c1e' : '#3d5a5e';
    ctx.lineWidth = isMajor ? 8 : 4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * rIn, c + Math.sin(ang) * rIn);
    ctx.lineTo(c + Math.cos(ang) * rOut, c + Math.sin(ang) * rOut);
    ctx.stroke();
  }

  ctx.fillStyle = '#047857';
  ctx.font = 'bold 36px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('+10s', c, c + 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ObstaclesAndPickups {
  constructor(scene, trackGenerator, water) {
    this.scene = scene;
    this.track = trackGenerator;
    this.water = water;

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.chunkEntries = new Map();
    this.futureReservations = new Map();
    this._idCounter = 1;

    // Object Pools por tipo de elemento (evita crear y destruir mallas al reciclar chunks)
    this._pools = {
      target: [],
      clock: [],
      ramp: [],
      aerialRing: [],
      rock: [],
      buoyRed: [],
      buoyYellow: [],
      currentZone: []
    };

    this._initAssets();
  }

  _initAssets() {
    const rampTex = createRampTextures();
    this._rampDeckTex = rampTex.map;
    this._rampEmissiveTex = rampTex.emissiveMap;
    this._currentTex = createWaterCurrentFoamTexture();
    this._clockDialTex = createClockDialTexture();

    // Halos moderados (visibles a distancia sin deslumbrar)
    this._goldHaloTex = createGlowHaloTexture('rgba(255, 232, 130, 0.58)', 'rgba(255, 184, 38, 0.22)');
    this._clockHaloTex = createGlowHaloTexture('rgba(64, 248, 210, 0.62)', 'rgba(16, 208, 158, 0.22)');

    // --- 1. Objetivos Dorados con Brillo Moderado ---
    this.matGoldCore = new THREE.MeshStandardMaterial({
      color: 0xffd542,
      emissive: 0xd99200,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.8
    });
    this.matGoldRing = new THREE.MeshStandardMaterial({
      color: 0xffea88,
      emissive: 0xe6a817,
      emissiveIntensity: 0.92,
      roughness: 0.22,
      metalness: 0.72
    });
    this.matGoldHalo = new THREE.SpriteMaterial({
      map: this._goldHaloTex,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    // --- 2. Relojes Coleccionables Verde Esmeralda / Cian (brillo equilibrado) ---
    this.matClockEmerald = new THREE.MeshStandardMaterial({
      color: 0x16e0a5,
      emissive: 0x06a87d,
      emissiveIntensity: 0.82,
      roughness: 0.24,
      metalness: 0.52
    });
    this.matClockCyanRing = new THREE.MeshStandardMaterial({
      color: 0x45f0e2,
      emissive: 0x14bdb2,
      emissiveIntensity: 0.9,
      roughness: 0.24,
      metalness: 0.45
    });
    this.matClockFace = new THREE.MeshStandardMaterial({
      map: this._clockDialTex,
      emissive: 0xb8f5e6,
      emissiveIntensity: 0.22,
      roughness: 0.32,
      metalness: 0.05
    });
    this.matClockHandDark = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.3,
      metalness: 0.4
    });
    this.matClockHandAccent = new THREE.MeshStandardMaterial({
      color: 0x059669,
      emissive: 0x047857,
      emissiveIntensity: 0.3,
      roughness: 0.3
    });
    this.matClockHalo = new THREE.SpriteMaterial({
      map: this._clockHaloTex,
      transparent: true,
      opacity: 0.54,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    // --- 3. Rampas con Turbo (único elemento con flechas luminosas) ---
    this.matRampFrame = new THREE.MeshStandardMaterial({
      color: 0x394552,
      roughness: 0.42,
      metalness: 0.64
    });
    this.matRampRail = new THREE.MeshStandardMaterial({
      color: 0xff9f1c,
      emissive: 0xd9680c,
      emissiveIntensity: 0.72,
      roughness: 0.3,
      metalness: 0.35
    });
    this.matRampBeacon = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xe69512,
      emissiveIntensity: 1.0,
      roughness: 0.24
    });
    this.matRampDeck = new THREE.MeshStandardMaterial({
      map: this._rampDeckTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this._rampEmissiveTex,
      emissiveIntensity: 1.15,
      roughness: 0.4,
      metalness: 0.28
    });

    // --- 4. Aros Aéreos Emisivos Moderados ---
    this.matRingFrame = new THREE.MeshStandardMaterial({
      color: 0xf6f8fb,
      emissive: 0xe8c98a,
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.6
    });
    this.matRingInner = new THREE.MeshStandardMaterial({
      color: 0xffc63d,
      emissive: 0xe08d10,
      emissiveIntensity: 0.95,
      roughness: 0.24,
      metalness: 0.52
    });

    // --- 5. Islotes y Boyas de Obstáculo ---
    this.matRockWarm = new THREE.MeshStandardMaterial({
      color: 0x826752,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true
    });
    this.matRockGrassCap = new THREE.MeshStandardMaterial({
      color: 0x436d3c,
      roughness: 0.88,
      metalness: 0.03,
      flatShading: true
    });
    this.matFoamRing = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    this.matHazardYellow = new THREE.MeshStandardMaterial({
      color: 0xf7c225,
      emissive: 0x5c4000,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.18
    });
    this.matHazardRed = new THREE.MeshStandardMaterial({
      color: 0xe33b2b,
      emissive: 0x5c110a,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.16
    });
    this.matHazardWhite = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xcbd8eb,
      emissiveIntensity: 0.32,
      roughness: 0.26,
      metalness: 0.18
    });
    this.matHazardBeaconYellow = new THREE.MeshStandardMaterial({
      color: 0xffe46b,
      emissive: 0xe6ad14,
      emissiveIntensity: 0.95,
      roughness: 0.24
    });
    this.matHazardBeaconRed = new THREE.MeshStandardMaterial({
      color: 0xff5a4a,
      emissive: 0xe63226,
      emissiveIntensity: 0.95,
      roughness: 0.24
    });

    this.matCurrent = new THREE.MeshBasicMaterial({
      map: this._currentTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    // --- Geometrías compartidas (creadas UNA sola vez, cero fugas al reciclar) ---
    this._geoOcta = new THREE.OctahedronGeometry(1.52, 0);
    this._geoTargetRing = new THREE.TorusGeometry(2.1, 0.19, 10, 26);

    this._geoClockBezel = new THREE.TorusGeometry(1.38, 0.24, 12, 26);
    this._geoClockOuterRing = new THREE.TorusGeometry(1.88, 0.1, 8, 28);
    this._geoClockDisc = new THREE.CylinderGeometry(1.26, 1.26, 0.24, 20);
    this._geoClockFace = new THREE.CircleGeometry(1.2, 22);
    this._geoClockCrownStem = new THREE.CylinderGeometry(0.16, 0.2, 0.44, 8);
    this._geoClockCrownCap = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 10);
    this._geoClockPusher = new THREE.CylinderGeometry(0.14, 0.16, 0.36, 8);
    this._geoClockHandLong = new THREE.BoxGeometry(0.11, 0.82, 0.07);
    this._geoClockHandShort = new THREE.BoxGeometry(0.13, 0.54, 0.07);

    // Geometrías compartidas de Rampa
    const rampW = 7.4;
    const rampL = 13.0;
    const rampH = 3.1;
    const rampShape = new THREE.Shape();
    rampShape.moveTo(-rampL / 2, -0.45);
    rampShape.lineTo(rampL / 2, -0.45);
    rampShape.lineTo(rampL / 2, rampH);
    rampShape.lineTo(-rampL / 2, 0.05);
    rampShape.closePath();

    this._geoRampBody = new THREE.ExtrudeGeometry(rampShape, { depth: rampW, bevelEnabled: false });
    this._geoRampBody.translate(0, 0, -rampW / 2);
    this._geoRampBody.rotateY(Math.PI / 2);

    const slopeLen = Math.hypot(rampL, rampH);
    this._rampSlopeAngle = Math.atan2(rampH, rampL);
    this._geoRampDeck = new THREE.PlaneGeometry(rampW - 0.5, slopeLen);
    this._geoRampRail = new THREE.BoxGeometry(0.3, 0.44, slopeLen);
    this._geoRampBeacon = new THREE.SphereGeometry(0.34, 8, 8);

    this._geoAerialRing = new THREE.TorusGeometry(4.5, 0.3, 10, 30);
    this._geoAerialInner = new THREE.TorusGeometry(4.06, 0.16, 8, 30);
    this._geoRingNode = new THREE.SphereGeometry(0.34, 8, 8);

    this._geoRockBase = new THREE.DodecahedronGeometry(1, 1);
    this._geoFoamCollar = new THREE.RingGeometry(0.95, 1.4, 18);
    this._geoFoamCollar.rotateX(-Math.PI / 2);
    this._geoHazardBase = new THREE.CylinderGeometry(0.96, 1.18, 0.92, 10);
    this._geoHazardMid = new THREE.CylinderGeometry(0.6, 0.86, 0.96, 10);
    this._geoHazardTop = new THREE.SphereGeometry(0.36, 10, 10);
    this._geoCurrentPlane = new THREE.PlaneGeometry(13.0, 28);
    this._geoCurrentPlane.rotateX(-Math.PI / 2);
  }

  _acquireMesh(poolKey, factory) {
    const pool = this._pools[poolKey];
    let mesh;
    if (pool.length > 0) {
      mesh = pool.pop();
      mesh.visible = true;
      mesh.scale.set(1, 1, 1);
      mesh.rotation.set(0, 0, 0);
    } else {
      mesh = factory();
    }
    return mesh;
  }

  _releaseMesh(poolKey, mesh) {
    if (!poolKey || !mesh) return;
    mesh.visible = false;
    this._pools[poolKey].push(mesh);
  }

  _buildRampMesh() {
    const group = new THREE.Group();
    const rampW = 7.4;
    const rampL = 13.0;
    const rampH = 3.1;

    const body = new THREE.Mesh(this._geoRampBody, this.matRampFrame);
    body.receiveShadow = true;
    group.add(body);

    const deck = new THREE.Mesh(this._geoRampDeck, this.matRampDeck);
    deck.rotation.x = -Math.PI / 2 + this._rampSlopeAngle;
    deck.position.set(0, rampH * 0.5 + 0.09, 0);
    group.add(deck);

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(this._geoRampRail, this.matRampRail);
      rail.rotation.x = this._rampSlopeAngle;
      rail.position.set(side * (rampW * 0.5 - 0.14), rampH * 0.5 + 0.25, 0);
      group.add(rail);

      const lipBeacon = new THREE.Mesh(this._geoRampBeacon, this.matRampBeacon);
      lipBeacon.position.set(side * (rampW * 0.5 - 0.14), rampH + 0.42, -rampL * 0.5 + 0.2);
      group.add(lipBeacon);
    }

    return group;
  }

  _buildTargetMesh() {
    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geoOcta, this.matGoldCore);
    const ring = new THREE.Mesh(this._geoTargetRing, this.matGoldRing);
    ring.rotation.x = Math.PI * 0.28;

    const halo = new THREE.Sprite(this.matGoldHalo);
    halo.scale.set(5.6, 5.6, 1);

    group.add(halo, core, ring);
    group.userData.ring = ring;
    group.userData.core = core;
    return group;
  }

  _buildClockMesh() {
    const group = new THREE.Group();

    const halo = new THREE.Sprite(this.matClockHalo);
    halo.scale.set(5.2, 5.2, 1);
    group.add(halo);

    const bezel = new THREE.Mesh(this._geoClockBezel, this.matClockEmerald);
    group.add(bezel);

    const disc = new THREE.Mesh(this._geoClockDisc, this.matClockEmerald);
    disc.rotation.x = Math.PI / 2;
    group.add(disc);

    const stem = new THREE.Mesh(this._geoClockCrownStem, this.matClockCyanRing);
    stem.position.y = 1.62;
    const cap = new THREE.Mesh(this._geoClockCrownCap, this.matClockEmerald);
    cap.position.y = 1.9;
    group.add(stem, cap);

    for (const side of [-1, 1]) {
      const pusher = new THREE.Mesh(this._geoClockPusher, this.matClockCyanRing);
      pusher.position.set(side * 1.06, 1.28, 0);
      pusher.rotation.z = -side * 0.65;
      group.add(pusher);
    }

    const frontFace = new THREE.Mesh(this._geoClockFace, this.matClockFace);
    frontFace.position.z = 0.14;
    const backFace = new THREE.Mesh(this._geoClockFace, this.matClockFace);
    backFace.rotation.y = Math.PI;
    backFace.position.z = -0.14;
    group.add(frontFace, backFace);

    const handsFront = new THREE.Group();
    handsFront.position.z = 0.175;
    const minuteHand = new THREE.Mesh(this._geoClockHandLong, this.matClockHandDark);
    minuteHand.position.y = 0.3;
    const hourPivot = new THREE.Group();
    hourPivot.rotation.z = -Math.PI * 0.42;
    const hourHand = new THREE.Mesh(this._geoClockHandShort, this.matClockHandAccent);
    hourHand.position.y = 0.2;
    hourPivot.add(hourHand);
    handsFront.add(minuteHand, hourPivot);

    const handsBack = handsFront.clone();
    handsBack.position.z = -0.175;
    handsBack.rotation.y = Math.PI;
    group.add(handsFront, handsBack);

    const outerRing = new THREE.Mesh(this._geoClockOuterRing, this.matClockCyanRing);
    outerRing.rotation.x = Math.PI * 0.22;
    group.add(outerRing);

    group.userData.outerRing = outerRing;
    group.userData.minuteHandF = handsFront;
    group.userData.minuteHandB = handsBack;
    return group;
  }

  _buildAerialRingMesh() {
    const group = new THREE.Group();
    const outer = new THREE.Mesh(this._geoAerialRing, this.matRingFrame);
    const inner = new THREE.Mesh(this._geoAerialInner, this.matRingInner);
    group.add(outer, inner);

    const angles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const node = new THREE.Mesh(this._geoRingNode, this.matRampBeacon);
      node.position.set(Math.cos(a) * 4.5, Math.sin(a) * 4.5, 0);
      group.add(node);
    }

    return group;
  }

  _buildRockObstacleMesh() {
    const group = new THREE.Group();

    const rock = new THREE.Mesh(this._geoRockBase, this.matRockWarm);
    rock.scale.set(1, 0.72, 0.94);
    rock.position.y = 0.34;
    rock.rotation.set(0.28, 1.4, 0.18);
    rock.receiveShadow = true;
    group.add(rock);

    const cap = new THREE.Mesh(this._geoRockBase, this.matRockGrassCap);
    cap.scale.set(0.68, 0.32, 0.64);
    cap.position.y = 0.82;
    cap.rotation.set(0.1, 2.1, 0.15);
    group.add(cap);

    const foam = new THREE.Mesh(this._geoFoamCollar, this.matFoamRing);
    foam.scale.setScalar(1.08);
    foam.position.y = 0.04;
    group.add(foam);
    return group;
  }

  _buildHazardBuoyMesh(useRed = false) {
    const group = new THREE.Group();
    const bodyMat = useRed ? this.matHazardRed : this.matHazardYellow;
    const beaconMat = useRed ? this.matHazardBeaconRed : this.matHazardBeaconYellow;

    const base = new THREE.Mesh(this._geoHazardBase, bodyMat);
    base.position.y = 0.12;
    const midReflect = new THREE.Mesh(this._geoHazardMid, this.matHazardWhite);
    midReflect.position.y = 1.02;
    const topBeacon = new THREE.Mesh(this._geoHazardTop, beaconMat);
    topBeacon.position.y = 1.78;

    group.add(base, midReflect, topBeacon);
    return group;
  }

  _buildCurrentZoneMesh() {
    return new THREE.Mesh(this._geoCurrentPlane, this.matCurrent);
  }

  _addFutureReservation(chunkIndex, type, payload) {
    if (!this.futureReservations.has(chunkIndex)) {
      this.futureReservations.set(chunkIndex, { circles: [], corridors: [] });
    }
    const bucket = this.futureReservations.get(chunkIndex);
    if (type === 'circle') bucket.circles.push(payload);
    else bucket.corridors.push(payload);
  }

  /**
   * Genera cada chunk usando mallas recicladas de los Object Pools.
   */
  populateChunk(chunkData) {
    const idx = chunkData.index;
    if (idx <= 0) return;

    const entryGroup = new THREE.Group();
    const items = [];

    const inherited = this.futureReservations.get(idx);
    const reservedCircles = inherited ? [...inherited.circles] : [];
    const reservedCorridors = inherited ? [...inherited.corridors] : [];
    this.futureReservations.delete(idx);

    const reserveCircle = (x, z, r, spillToNext = false) => {
      const c = { x, z, r };
      reservedCircles.push(c);
      if (spillToNext) this._addFutureReservation(idx + 1, 'circle', c);
    };

    const reserveCorridor = (x, z, yaw, halfWidth, halfLength, spillToNext = false) => {
      const cor = { x, z, yaw, halfWidth, halfLength };
      reservedCorridors.push(cor);
      if (spillToNext) this._addFutureReservation(idx + 1, 'corridor', cor);
    };

    const isSpaceFree = (x, z, radius) => {
      for (let i = 0; i < reservedCircles.length; i++) {
        const c = reservedCircles[i];
        const dx = x - c.x;
        const dz = z - c.z;
        const need = radius + c.r;
        if (dx * dx + dz * dz < need * need) return false;
      }
      for (let i = 0; i < reservedCorridors.length; i++) {
        const cor = reservedCorridors[i];
        const dx = x - cor.x;
        const dz = z - cor.z;
        const cos = Math.cos(cor.yaw);
        const sin = Math.sin(cor.yaw);
        const lx = dx * cos - dz * sin;
        const lz = dx * sin + dz * cos;
        if (Math.abs(lx) < cor.halfWidth + radius && Math.abs(lz) < cor.halfLength + radius) {
          return false;
        }
      }
      return true;
    };

    const addTargetAt = (x, z, phaseSeed, clearRadius = 5.6, spillToNext = false) => {
      const targetMesh = this._acquireMesh('target', () => this._buildTargetMesh());
      targetMesh.position.set(x, 2.25, z);
      entryGroup.add(targetMesh);

      items.push({
        id: this._idCounter++,
        type: 'target',
        poolKey: 'target',
        mesh: targetMesh,
        x,
        y: 2.25,
        z,
        radius: 4.4,
        phase: phaseSeed,
        collected: false
      });
      reserveCircle(x, z, clearRadius, spillToNext);
    };

    const addClockAt = (x, z, yBase, phaseSeed, isAirborne = false, spillToNext = false) => {
      const clockMesh = this._acquireMesh('clock', () => this._buildClockMesh());
      clockMesh.position.set(x, yBase, z);
      entryGroup.add(clockMesh);

      items.push({
        id: this._idCounter++,
        type: 'clock',
        poolKey: 'clock',
        mesh: clockMesh,
        x,
        y: yBase,
        baseY: yBase,
        isAirborne,
        z,
        radius: isAirborne ? 4.6 : 4.1,
        phase: phaseSeed,
        collected: false
      });
      reserveCircle(x, z, 7.6, spillToNext);
    };

    const addObstacleAt = (x, z, isRock, radius, phaseSeed) => {
      if (isRock) {
        const rockMesh = this._acquireMesh('rock', () => this._buildRockObstacleMesh());
        rockMesh.position.set(x, 0, z);
        rockMesh.scale.setScalar(radius);
        rockMesh.rotation.y = phaseSeed;
        entryGroup.add(rockMesh);
        items.push({
          id: this._idCounter++,
          type: 'obstacle',
          subtype: 'rock',
          poolKey: 'rock',
          mesh: rockMesh,
          x,
          y: 0,
          z,
          radius: radius + 0.55,
          cooldown: 0
        });
        // Margen mínimo entre obstáculos ajustado para mayor densidad manteniendo paso transitable
        reserveCircle(x, z, radius + 5.6);
      } else {
        const useRed = phaseSeed > Math.PI;
        const poolKey = useRed ? 'buoyRed' : 'buoyYellow';
        const buoyMesh = this._acquireMesh(poolKey, () => this._buildHazardBuoyMesh(useRed));
        buoyMesh.position.set(x, 0, z);
        entryGroup.add(buoyMesh);
        items.push({
          id: this._idCounter++,
          type: 'obstacle',
          subtype: 'buoy',
          poolKey,
          mesh: buoyMesh,
          x,
          y: 0,
          z,
          radius: 1.75,
          phase: phaseSeed,
          cooldown: 0
        });
        reserveCircle(x, z, 5.4);
      }
    };

    const sBase = idx * 37.17 + this.track.seed * 0.41;
    const midZ = chunkData.startZ - CHUNK_LENGTH * 0.5;
    const midInfo = this.track.getTrackInfoAtZ(midZ);

    const curveMag = Math.abs(midInfo.curvature);
    const hasSignificantCurve = curveMag > 0.0022;
    const curveSide = hasSignificantCurve
      ? Math.sign(midInfo.curvature)
      : (seededRand(sBase + 0.7) > 0.5 ? 1 : -1);

    // Frecuencia más baja y tensa de relojes: 1 cada 4 chunks (chunks 2, 6, 10, 14, 18...)
    const chunkHasClock = idx === 2 || (idx > 2 && (idx - 2) % 4 === 0);
    let clockPlaced = false;

    const hasRamp = idx === 1 || idx % 2 === 0 || (idx % 5 === 3);
    const rampSide = -curveSide;

    // =========================================================================
    // 1. CAMINO DE OBJETIVOS (4–6) HACIA RAMPA CON TURBO + CONTINUACIÓN
    // =========================================================================
    if (hasRamp) {
      const rampZ = chunkData.startZ - CHUNK_LENGTH * 0.58;
      const rampInfo = this.track.getTrackInfoAtZ(rampZ);
      const usableHalf = Math.max(11, rampInfo.halfWidth - 7.8);
      const rampOffsetNorm = idx === 1
        ? -0.24
        : rampSide * (0.24 + seededRand(sBase + 2.7) * 0.24);
      const rampX = rampInfo.centerX + rampOffsetNorm * usableHalf;
      const rampYaw = rampInfo.yaw;
      const fwdX = -Math.sin(rampYaw);
      const fwdZ = -Math.cos(rampYaw);

      if (isSpaceFree(rampX, rampZ, 8.5)) {
        const rampMesh = this._acquireMesh('ramp', () => this._buildRampMesh());
        rampMesh.position.set(rampX, 0, rampZ);
        rampMesh.rotation.y = rampYaw;
        entryGroup.add(rampMesh);

        items.push({
          id: this._idCounter++,
          type: 'ramp',
          poolKey: 'ramp',
          mesh: rampMesh,
          x: rampX,
          y: 0,
          z: rampZ,
          yaw: rampYaw,
          halfWidth: 3.9,
          halfLength: 6.7,
          cooldown: 0
        });

        // Proteger entrada y aterrizaje de la rampa (nunca bloqueados por obstáculos)
        reserveCorridor(
          rampX + fwdX * 6,
          rampZ + fwdZ * 6,
          rampYaw,
          9.0,
          56.0,
          true
        );

        // Camino de 4 a 6 objetivos dorados conduciendo directo hacia la rampa
        const approachCount = 4 + (idx % 3);
        for (let k = approachCount - 1; k >= 0; k--) {
          const distBefore = 9.8 + k * 7.2;
          const az = rampZ - fwdZ * distBefore;
          const aInfo = this.track.getTrackInfoAtZ(az);
          const blend = k / Math.max(1, approachCount - 1);
          const rawX = rampX - fwdX * distBefore + (blend * blend) * (rampSide * -1.8);
          const ax = THREE.MathUtils.clamp(
            rawX,
            aInfo.centerX - aInfo.halfWidth + 5.8,
            aInfo.centerX + aInfo.halfWidth - 5.8
          );
          if (isSpaceFree(ax, az, 3.8)) {
            addTargetAt(ax, az, (approachCount - k) * 0.45 + sBase, 4.8, false);
          }
        }

        const airDist = 25.0;
        const airZ = rampZ + fwdZ * airDist;
        const airInfo = this.track.getTrackInfoAtZ(airZ);
        const airX = THREE.MathUtils.clamp(
          rampX + fwdX * airDist,
          airInfo.centerX - airInfo.halfWidth + 6.5,
          airInfo.centerX + airInfo.halfWidth - 6.5
        );

        const placeClockOnRamp = chunkHasClock && idx % 8 === 6;

        if (placeClockOnRamp) {
          const ringMesh = this._acquireMesh('aerialRing', () => this._buildAerialRingMesh());
          ringMesh.position.set(airX, 5.2, airZ);
          ringMesh.rotation.y = airInfo.yaw;
          entryGroup.add(ringMesh);
          items.push({
            id: this._idCounter++,
            type: 'aerialRing',
            poolKey: 'aerialRing',
            mesh: ringMesh,
            x: airX,
            y: 5.2,
            z: airZ,
            radius: 4.9,
            collected: false
          });
          reserveCircle(airX, airZ, 8.0, true);

          const landDist = 42.5;
          const landZ = rampZ + fwdZ * landDist;
          const landInfo = this.track.getTrackInfoAtZ(landZ);
          const landX = THREE.MathUtils.clamp(
            rampX + fwdX * landDist,
            landInfo.centerX - landInfo.halfWidth + 6.5,
            landInfo.centerX + landInfo.halfWidth - 6.5
          );
          addClockAt(landX, landZ, 2.2, seededRand(sBase + 9.4) * Math.PI * 2, false, true);
          clockPlaced = true;
        } else {
          const ringMesh = this._acquireMesh('aerialRing', () => this._buildAerialRingMesh());
          ringMesh.position.set(airX, 5.2, airZ);
          ringMesh.rotation.y = airInfo.yaw;
          entryGroup.add(ringMesh);

          items.push({
            id: this._idCounter++,
            type: 'aerialRing',
            poolKey: 'aerialRing',
            mesh: ringMesh,
            x: airX,
            y: 5.2,
            z: airZ,
            radius: 4.9,
            collected: false
          });
          reserveCircle(airX, airZ, 8.0, true);

          for (let k = 0; k < 3; k++) {
            const d = 41 + k * 8.5;
            const lz = rampZ + fwdZ * d;
            const lInfo = this.track.getTrackInfoAtZ(lz);
            const lx = THREE.MathUtils.clamp(
              rampX + fwdX * d,
              lInfo.centerX - lInfo.halfWidth + 6.0,
              lInfo.centerX + lInfo.halfWidth - 6.0
            );
            addTargetAt(lx, lz, sBase + k * 0.55, 4.8, true);
          }
        }
      }
    }

    // =========================================================================
    // 2. ARCOS DE CURVA / DERRAPE O PASILLOS DE ESQUIVE ENTRE ROCAS
    // =========================================================================
    const useCurveDriftArc = hasSignificantCurve || idx % 2 === 1;

    if (useCurveDriftArc) {
      const arcCount = hasRamp ? 5 : 6;
      const arcSide = curveSide;
      const startFrac = 0.14;
      const spanFrac = 0.7;
      const apexTargetIndex = Math.floor(arcCount / 2);

      for (let t = 0; t < arcCount; t++) {
        const u = arcCount > 1 ? t / (arcCount - 1) : 0.5;
        const z = chunkData.startZ - (startFrac + u * spanFrac) * CHUNK_LENGTH;
        const info = this.track.getTrackInfoAtZ(z);
        const usableHalf = Math.max(11, info.halfWidth - 6.5);

        const apexBell = Math.sin(u * Math.PI);
        const laneNorm = arcSide * (0.18 + apexBell * 0.48);
        const x = info.centerX + laneNorm * usableHalf;

        if (!isSpaceFree(x, z, 4.5)) continue;

        if (chunkHasClock && !clockPlaced && t === apexTargetIndex) {
          addClockAt(x, z, 2.2, seededRand(sBase + 22.4) * Math.PI * 2, false, false);
          clockPlaced = true;
        } else {
          addTargetAt(x, z, u * 1.6 + sBase, 4.8, false);
        }
      }

      // Enmarcar la curva con rocas/boyas en el interior del ápice y salida (fuera de la trazada)
      const apexZ = chunkData.startZ - 0.5 * CHUNK_LENGTH;
      const apexInfo = this.track.getTrackInfoAtZ(apexZ);
      const innerRockX = apexInfo.centerX + arcSide * Math.min(apexInfo.halfWidth - 5.2, (apexInfo.halfWidth - 6.0) * 0.86);
      if (isSpaceFree(innerRockX, apexZ, 6.2)) {
        addObstacleAt(innerRockX, apexZ, true, 3.0, sBase + 1.2);
      }

      const outerZ = chunkData.startZ - 0.78 * CHUNK_LENGTH;
      const outerInfo = this.track.getTrackInfoAtZ(outerZ);
      const outerX = outerInfo.centerX - arcSide * (outerInfo.halfWidth - 6.2) * 0.58;
      if (isSpaceFree(outerX, outerZ, 5.8)) {
        addObstacleAt(outerX, outerZ, idx % 2 === 0, 2.6, seededRand(sBase + 27.1) * Math.PI * 2);
      }
    } else {
      const gateCount = hasRamp ? 2 : 2;
      const corridorSide = hasRamp ? curveSide : (seededRand(sBase + 31.1) > 0.5 ? 1 : -1);

      for (let g = 0; g < gateCount; g++) {
        const gateCenterFrac = 0.28 + g * 0.44;
        const gateCenterZ = chunkData.startZ - gateCenterFrac * CHUNK_LENGTH;
        const gateInfo = this.track.getTrackInfoAtZ(gateCenterZ);
        const usableHalf = Math.max(11, gateInfo.halfWidth - 7.0);
        const sideSign = g % 2 === 0 ? corridorSide : -corridorSide;
        const passX = gateInfo.centerX + sideSign * usableHalf * 0.32;

        const guideCount = 4;
        let guideCreated = 0;
        for (let k = 0; k < guideCount; k++) {
          const offsetZ = (1.5 - k) * 7.6;
          const gz = gateCenterZ + offsetZ;
          const gInfo = this.track.getTrackInfoAtZ(gz);
          const gx = THREE.MathUtils.clamp(
            gInfo.centerX + sideSign * Math.max(11, gInfo.halfWidth - 7.0) * 0.32,
            gInfo.centerX - gInfo.halfWidth + 6.5,
            gInfo.centerX + gInfo.halfWidth - 6.5
          );

          if (!isSpaceFree(gx, gz, 4.5)) continue;

          if (chunkHasClock && !clockPlaced && k === 2) {
            addClockAt(gx, gz, 2.2, seededRand(sBase + 35.2) * Math.PI * 2, false, false);
            clockPlaced = true;
          } else {
            addTargetAt(gx, gz, k * 0.5 + sBase, 5.0, false);
          }
          guideCreated++;
        }

        // Flanquear el pasillo seguro con islotes y boyas a ~12.4m (paso exigente pero siempre transitable)
        if (guideCreated >= 2) {
          const flankOffsets = [-12.4, 12.4];
          for (let f = 0; f < flankOffsets.length; f++) {
            const fx = passX + flankOffsets[f];
            if (Math.abs(fx - gateInfo.centerX) > gateInfo.halfWidth - 4.8) continue;
            if (!isSpaceFree(fx, gateCenterZ, 5.2)) continue;
            const useRock = (f + g + idx) % 2 === 0;
            const r = useRock ? (2.6 + seededRand(sBase + 40 + f + g * 3) * 1.4) : 1.75;
            addObstacleAt(fx, gateCenterZ, useRock, r, seededRand(sBase + 48 + f) * Math.PI * 2);
          }
        }
      }
    }

    if (chunkHasClock && !clockPlaced) {
      const z = chunkData.startZ - 0.72 * CHUNK_LENGTH;
      const info = this.track.getTrackInfoAtZ(z);
      const candidates = [curveSide * 0.34, -curveSide * 0.34, 0];
      for (let i = 0; i < candidates.length; i++) {
        const x = info.centerX + candidates[i] * Math.max(11, info.halfWidth - 7.0);
        if (isSpaceFree(x, z, 5.4)) {
          addClockAt(x, z, 2.2, seededRand(sBase + 58.1 + i) * Math.PI * 2, false, false);
          clockPlaced = true;
          break;
        }
      }
    }

    // =========================================================================
    // 3. ZONA DE CORRIENTE / OLEAJE (espuma orgánica sin flechas)
    // =========================================================================
    if (idx >= 1 && seededRand(sBase + 36.8) > 0.48) {
      const z = chunkData.startZ - CHUNK_LENGTH * 0.48;
      const info = this.track.getTrackInfoAtZ(z);
      const usableHalf = Math.max(11, info.halfWidth - 8.5);
      const x = info.centerX + curveSide * usableHalf * 0.3;

      const currMesh = this._acquireMesh('currentZone', () => this._buildCurrentZoneMesh());
      currMesh.position.set(x, 0.16, z);
      const flowAngle = info.yaw + (seededRand(sBase + 39.5) - 0.5) * 0.2;
      currMesh.rotation.y = flowAngle;
      entryGroup.add(currMesh);

      items.push({
        id: this._idCounter++,
        type: 'currentZone',
        poolKey: 'currentZone',
        mesh: currMesh,
        x,
        y: 0,
        z,
        yaw: flowAngle,
        halfWidth: 6.2,
        halfLength: 14.0,
        pushX: -Math.sin(flowAngle) * 10.5,
        pushZ: -Math.cos(flowAngle) * 10.5
      });
    }

    // =========================================================================
    // 4. MAYOR DENSIDAD DE OBSTÁCULOS (ROCAS, ISLOTES Y BOYAS) CON TRAZADA SEGURA
    // =========================================================================
    // Múltiples candidatos distribuidos en el canal más estrecho respetando siempre
    // corredores de rampas, líneas de objetivos, relojes y separación mínima transitable.
    const extraObstacles = idx === 1 ? 6 : (10 + Math.floor(seededRand(sBase + 70.1) * 3));
    for (let k = 0; k < extraObstacles; k++) {
      const zFrac = 0.08 + ((k + 0.35) / extraObstacles) * 0.84;
      const z = chunkData.startZ - zFrac * CHUNK_LENGTH;
      const info = this.track.getTrackInfoAtZ(z);
      const usableHalf = Math.max(11, info.halfWidth - 5.4);
      const laneRand = seededRand(sBase + 72.3 + k * 9.7) * 2 - 1;
      const x = info.centerX + laneRand * usableHalf * 0.92;

      const isRock = seededRand(sBase + 80.2 + k * 3.3) > 0.38;
      const radius = isRock ? (2.3 + seededRand(sBase + 86.1 + k) * 1.7) : 1.75;

      // Garantiza corredor libre para rampas, objetivos, relojes y paso navegable entre obstáculos
      if (!isSpaceFree(x, z, radius + 5.2)) continue;
      addObstacleAt(x, z, isRock, radius, seededRand(sBase + 92.4 + k) * Math.PI * 2);
    }

    this.group.add(entryGroup);
    this.chunkEntries.set(idx, { group: entryGroup, items });
  }

  removeChunk(chunkIndex) {
    const entry = this.chunkEntries.get(chunkIndex);
    if (!entry) return;

    // Devolver cada malla a su Object Pool antes de remover el grupo del chunk
    for (let i = 0; i < entry.items.length; i++) {
      const item = entry.items[i];
      entry.group.remove(item.mesh);
      this._releaseMesh(item.poolKey, item.mesh);
    }
    this.group.remove(entry.group);
    this.chunkEntries.delete(chunkIndex);
    this.futureReservations.delete(chunkIndex);
  }

  clear() {
    for (const [chunkIndex] of this.chunkEntries) {
      this.removeChunk(chunkIndex);
    }
    this.chunkEntries.clear();
    this.futureReservations.clear();
  }

  update(dt, elapsedTime, hovercraft, callbacks, checkCollisions = true) {
    this._rampDeckTex.offset.y -= dt * 1.25;
    this._rampEmissiveTex.offset.y -= dt * 1.25;
    this._currentTex.offset.y -= dt * 0.62;

    // Pulso moderado en materiales emisivos (sin deslumbrar)
    const clockPulse = 0.5 + 0.5 * Math.sin(elapsedTime * 4.0);
    this.matClockEmerald.emissiveIntensity = 0.68 + clockPulse * 0.34;
    this.matClockCyanRing.emissiveIntensity = 0.78 + clockPulse * 0.36;
    this.matGoldCore.emissiveIntensity = 0.78 + 0.2 * Math.sin(elapsedTime * 3.2);
    this.matGoldRing.emissiveIntensity = 0.86 + 0.2 * Math.sin(elapsedTime * 3.2 + 0.8);
    this.matRampBeacon.emissiveIntensity = 0.85 + 0.32 * Math.sin(elapsedTime * 4.8);

    const hx = hovercraft.position.x;
    const hy = hovercraft.position.y;
    const hz = hovercraft.position.z;
    const craftRadius = hovercraft.collisionRadius;

    let inCurrentZone = false;
    let currentPushX = 0;
    let currentPushZ = 0;

    for (const entry of this.chunkEntries.values()) {
      const items = entry.items;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.collected) continue;
        if (item.cooldown > 0) item.cooldown = Math.max(0, item.cooldown - dt);

        if (item.type === 'target') {
          const wh = this.water.getHeightAt(item.x, item.z);
          item.y = wh + 2.25 + Math.sin(elapsedTime * 2.7 + item.phase) * 0.28;
          item.mesh.position.y = item.y;
          item.mesh.rotation.y += dt * 1.65;
          if (item.mesh.userData.ring) {
            item.mesh.userData.ring.rotation.z += dt * 2.1;
          }
        } else if (item.type === 'clock') {
          const wh = this.water.getHeightAt(item.x, item.z);
          const baseHeight = item.isAirborne ? item.baseY : (wh + 2.2);
          item.y = baseHeight + Math.sin(elapsedTime * 2.5 + item.phase) * 0.26;
          item.mesh.position.y = item.y;
          item.mesh.rotation.y += dt * 1.45;

          const scalePulse = 1.0 + Math.sin(elapsedTime * 4.0 + item.phase) * 0.08;
          item.mesh.scale.setScalar(scalePulse);

          if (item.mesh.userData.outerRing) {
            item.mesh.userData.outerRing.rotation.z -= dt * 2.0;
          }
          if (item.mesh.userData.minuteHandF) {
            item.mesh.userData.minuteHandF.rotation.z -= dt * 2.4;
            item.mesh.userData.minuteHandB.rotation.z -= dt * 2.4;
          }
        } else if (item.type === 'ramp') {
          const wh = this.water.getHeightAt(item.x, item.z);
          item.mesh.position.y = wh - 0.08;
        } else if (item.type === 'obstacle' && item.subtype === 'buoy') {
          const wh = this.water.getHeightAt(item.x, item.z);
          item.mesh.position.y = wh - 0.06;
          item.mesh.rotation.z = Math.sin(elapsedTime * 2.1 + item.phase) * 0.14;
          item.mesh.rotation.x = Math.cos(elapsedTime * 1.7 + item.phase) * 0.1;
        } else if (item.type === 'currentZone') {
          const wh = this.water.getHeightAt(item.x, item.z);
          item.mesh.position.y = wh + 0.14;
        }

        if (!checkCollisions) continue;

        const dz = hz - item.z;
        if (Math.abs(dz) > 25) continue;
        const dx = hx - item.x;

        if (item.type === 'target') {
          const dy = hy + 0.9 - item.y;
          const hitDist = item.radius + craftRadius * 0.45;
          if (dx * dx + dz * dz + dy * dy * 0.45 < hitDist * hitDist) {
            item.collected = true;
            item.mesh.visible = false;
            callbacks.onTargetCollected?.(item);
          }
        } else if (item.type === 'clock') {
          const dy = hy + 0.9 - item.y;
          const hitDist = item.radius + craftRadius * 0.55;
          const yWeight = item.isAirborne ? 0.65 : 0.45;
          if (dx * dx + dz * dz + dy * dy * yWeight < hitDist * hitDist) {
            item.collected = true;
            item.mesh.visible = false;
            callbacks.onClockCollected?.(item);
          }
        } else if (item.type === 'aerialRing') {
          const dy = hy + 0.8 - item.y;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < item.radius * item.radius) {
            item.collected = true;
            item.mesh.visible = false;
            callbacks.onAerialRingCollected?.(item);
          }
        } else if (item.type === 'ramp' && item.cooldown <= 0) {
          const cos = Math.cos(item.yaw);
          const sin = Math.sin(item.yaw);
          const localX = dx * cos - dz * sin;
          const localZ = dx * sin + dz * cos;
          if (Math.abs(localX) < item.halfWidth && Math.abs(localZ) < item.halfLength && hy < 3.8) {
            const progress = THREE.MathUtils.clamp(
              (item.halfLength - localZ) / (item.halfLength * 2),
              0,
              1
            );
            const surfaceY = this.water.getHeightAt(hx, hz) + progress * 3.05;
            if (hy < surfaceY) {
              hovercraft.position.y = surfaceY;
            }
            if (progress > 0.6 && hovercraft.speed > 7) {
              item.cooldown = 1.25;
              callbacks.onRampLaunch?.(item);
            }
          }
        } else if (item.type === 'currentZone' && !hovercraft.isAirborne) {
          const cos = Math.cos(item.yaw);
          const sin = Math.sin(item.yaw);
          const localX = dx * cos - dz * sin;
          const localZ = dx * sin + dz * cos;
          if (Math.abs(localX) < item.halfWidth && Math.abs(localZ) < item.halfLength) {
            inCurrentZone = true;
            currentPushX += item.pushX;
            currentPushZ += item.pushZ;
          }
        } else if (item.type === 'obstacle' && item.cooldown <= 0 && hy < 2.2) {
          const minDist = item.radius + craftRadius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            item.cooldown = 0.45;
            const dist = Math.max(0.001, Math.sqrt(distSq));
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = minDist - dist;
            callbacks.onObstacleHit?.(item, nx, nz, overlap);
          }
        }
      }
    }

    return {
      inCurrentZone,
      currentPushX,
      currentPushZ
    };
  }

  dispose() {
    this.clear();
    this._rampDeckTex.dispose();
    this._rampEmissiveTex.dispose();
    this._currentTex.dispose();
    this._clockDialTex.dispose();
    this._goldHaloTex.dispose();
    this._clockHaloTex.dispose();

    this.matGoldCore.dispose();
    this.matGoldRing.dispose();
    this.matGoldHalo.dispose();
    this.matClockEmerald.dispose();
    this.matClockCyanRing.dispose();
    this.matClockFace.dispose();
    this.matClockHandDark.dispose();
    this.matClockHandAccent.dispose();
    this.matClockHalo.dispose();
    this.matRampFrame.dispose();
    this.matRampRail.dispose();
    this.matRampBeacon.dispose();
    this.matRampDeck.dispose();
    this.matRingFrame.dispose();
    this.matRingInner.dispose();
    this.matRockWarm.dispose();
    this.matRockGrassCap.dispose();
    this.matFoamRing.dispose();
    this.matHazardYellow.dispose();
    this.matHazardRed.dispose();
    this.matHazardWhite.dispose();
    this.matHazardBeaconYellow.dispose();
    this.matHazardBeaconRed.dispose();
    this.matCurrent.dispose();

    this._geoOcta.dispose();
    this._geoTargetRing.dispose();
    this._geoClockBezel.dispose();
    this._geoClockOuterRing.dispose();
    this._geoClockDisc.dispose();
    this._geoClockFace.dispose();
    this._geoClockCrownStem.dispose();
    this._geoClockCrownCap.dispose();
    this._geoClockPusher.dispose();
    this._geoClockHandLong.dispose();
    this._geoClockHandShort.dispose();
    this._geoRampBody.dispose();
    this._geoRampDeck.dispose();
    this._geoRampRail.dispose();
    this._geoRampBeacon.dispose();
    this._geoAerialRing.dispose();
    this._geoAerialInner.dispose();
    this._geoRingNode.dispose();
    this._geoRockBase.dispose();
    this._geoFoamCollar.dispose();
    this._geoHazardBase.dispose();
    this._geoHazardMid.dispose();
    this._geoHazardTop.dispose();
    this._geoCurrentPlane.dispose();
  }
}
