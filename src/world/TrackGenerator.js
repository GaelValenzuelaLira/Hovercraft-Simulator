/**
 * TrackGenerator.js
 * Generador procedural infinito de canal costero / mar abierto por segmentos (chunks) reciclables.
 *
 * Optimizado para altos FPS constantes:
 * - Ventana de chunks ajustada a la distancia de niebla y menos vértices de terreno sin perder suavidad.
 * - Vegetación densa (árboles multicapa, matorrales, pasto anime), rocas y boyas de límite agrupadas
 *   en InstancedMesh para minimizar draw calls.
 * - Viento estilo anime intenso en GPU + hojas/briznas flotantes (100% visual, cero efecto físico).
 * - Liberación estricta de recursos (dispose) al reciclar chunks y cero asignaciones por frame.
 */

import * as THREE from 'three';

export const CHUNK_LENGTH = 85;
const CHUNKS_BEHIND = 1;
const CHUNKS_AHEAD = 7;
const SEGMENTS_Z = 10;
const PROFILE_COLS = 7;

const WIND_LEAF_COUNT = 130;

// Perfil transversal de cada orilla (cobertura amplia para vista 3D y cenital)
const BANK_PROFILE = [
  { dist: -4.5,  baseY: -2.4, noiseAmp: 0.25 },
  { dist: 0.0,   baseY: 0.48, noiseAmp: 0.35 },
  { dist: 6.5,   baseY: 2.5,  noiseAmp: 1.35 },
  { dist: 17.0,  baseY: 6.0,  noiseAmp: 3.1 },
  { dist: 38.0,  baseY: 11.2, noiseAmp: 5.4 },
  { dist: 78.0,  baseY: 14.8, noiseAmp: 6.8 },
  { dist: 155.0, baseY: 12.2, noiseAmp: 4.6 }
];

function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x, z) {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    val += smoothNoise2D(x * freq, z * freq) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return val;
}

function mergeColoredGeometries(parts) {
  let totalVerts = 0;
  const prepared = parts.map(({ geometry, colorBottom, colorTop, minY, maxY }) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();

    const pos = g.attributes.position;
    const count = pos.count;
    const cols = new Float32Array(count * 3);
    const cTmp = new THREE.Color();
    const span = Math.max(0.001, maxY - minY);

    for (let i = 0; i < count; i++) {
      const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / span, 0, 1);
      cTmp.copy(colorBottom).lerp(colorTop, t);
      cols[i * 3] = cTmp.r;
      cols[i * 3 + 1] = cTmp.g;
      cols[i * 3 + 2] = cTmp.b;
    }

    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    totalVerts += count;
    return g;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const g = prepared[i];
    const pArr = g.attributes.position.array;
    const nArr = g.attributes.normal.array;
    const cArr = g.attributes.color.array;
    positions.set(pArr, offset);
    normals.set(nArr, offset);
    colors.set(cArr, offset);
    offset += pArr.length;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * Inyecta viento estético estilo anime en GPU (ráfagas viajeras desfasadas por posición).
 * Puramente visual: nunca afecta la física del aerodeslizador.
 */
function applyAnimeWindShader(material, windUniforms, { swayAmp, flutterAmp, swayMinY, swayMaxY, speedMult, cacheId }) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uWindDir = windUniforms.uWindDir;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.uniforms.uFlutterAmp = { value: flutterAmp };
    shader.uniforms.uSwayMinY = { value: swayMinY };
    shader.uniforms.uSwayMaxY = { value: swayMaxY };
    shader.uniforms.uSpeedMult = { value: speedMult };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      uniform float uWindTime;
      uniform float uWindStrength;
      uniform vec2 uWindDir;
      uniform float uSwayAmp;
      uniform float uFlutterAmp;
      uniform float uSwayMinY;
      uniform float uSwayMaxY;
      uniform float uSpeedMult;
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      /* glsl */ `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        mvPosition = batchingMatrix * mvPosition;
      #endif
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif

      vec4 windWorldPos = modelMatrix * mvPosition;
      float swayMask = clamp((position.y - uSwayMinY) / max(0.001, uSwayMaxY - uSwayMinY), 0.0, 1.0);
      float swayCurve = swayMask * swayMask;

      float t = uWindTime * uSpeedMult;
      vec2 crossDir = vec2(-uWindDir.y, uWindDir.x);

      float gustFront = sin(dot(windWorldPos.xz, uWindDir) * 0.042 - t * 1.45);
      float gustEnvelope = 0.42 + 0.58 * (0.5 + 0.5 * gustFront);
      float gustSurge = pow(max(0.0, 0.5 + 0.5 * gustFront), 2.2);

      float waveMain = sin(dot(windWorldPos.xz, uWindDir) * 0.115 - t * 3.45);
      float waveCross = sin(dot(windWorldPos.xz, crossDir) * 0.19 - t * 4.35);
      float leafFlutter = sin(dot(windWorldPos.xz, vec2(0.55, -0.83)) * 0.48 - t * 6.8 + position.y * 1.4);

      float mainDisplacement = (0.48 + gustSurge * 0.85 + waveMain * 0.65 * gustEnvelope) * uSwayAmp;
      float sideDisplacement = (waveCross * 0.34 * gustEnvelope + leafFlutter * uFlutterAmp);

      vec2 bend = (uWindDir * mainDisplacement + crossDir * sideDisplacement) * uWindStrength * swayCurve;
      windWorldPos.x += bend.x;
      windWorldPos.z += bend.y;
      windWorldPos.y -= min(1.2, length(bend) * 0.24) * swayCurve;

      mvPosition = viewMatrix * windWorldPos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  material.customProgramCacheKey = () => cacheId;
}

function createGrassTuftGeometry() {
  const positions = [];
  const normals = [];
  const colors = [];

  const rootColor = new THREE.Color(0x284f2a);
  const midColor = new THREE.Color(0x528239);
  const tipColor = new THREE.Color(0xb8ca5a);
  const tmpColor = new THREE.Color();

  const bladeCount = 7;
  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
    const dist = 0.16 + (b % 3) * 0.24;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const height = 1.45 + ((b * 37) % 10) * 0.11;
    const width = 0.25 + (b % 2) * 0.06;
    const lean = 0.36 + (b % 3) * 0.14;

    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const perpX = -dirZ;
    const perpZ = dirX;

    const y0 = 0;
    const y1 = height * 0.48;
    const y2 = height;

    const l1 = lean * 0.35;
    const l2 = lean;

    const p0L = [bx - perpX * width * 0.5, y0, bz - perpZ * width * 0.5];
    const p0R = [bx + perpX * width * 0.5, y0, bz + perpZ * width * 0.5];
    const p1L = [bx + dirX * l1 - perpX * width * 0.34, y1, bz + dirZ * l1 - perpZ * width * 0.34];
    const p1R = [bx + dirX * l1 + perpX * width * 0.34, y1, bz + dirZ * l1 + perpZ * width * 0.34];
    const p2T = [bx + dirX * l2, y2, bz + dirZ * l2];

    const pushVert = (p, t) => {
      positions.push(p[0], p[1], p[2]);
      normals.push(dirX * 0.25, 0.94, dirZ * 0.25);
      if (t < 0.5) {
        tmpColor.copy(rootColor).lerp(midColor, t * 2);
      } else {
        tmpColor.copy(midColor).lerp(tipColor, (t - 0.5) * 2);
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    };

    pushVert(p0L, 0);
    pushVert(p0R, 0);
    pushVert(p1R, 0.5);

    pushVert(p0L, 0);
    pushVert(p1R, 0.5);
    pushVert(p1L, 0.5);

    pushVert(p1L, 0.5);
    pushVert(p1R, 0.5);
    pushVert(p2T, 1.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function createDetailedTrunkGeometry() {
  const parts = [];
  const barkDark = new THREE.Color(0x4b3222);
  const barkWarm = new THREE.Color(0x754e35);

  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.38, 3.05, 6);
  mainTrunk.translate(0, 1.48, 0);
  parts.push({ geometry: mainTrunk, colorBottom: barkDark, colorTop: barkWarm, minY: 0, maxY: 3.1 });

  const flare = new THREE.CylinderGeometry(0.34, 0.54, 0.65, 6);
  flare.translate(0, 0.25, 0);
  parts.push({ geometry: flare, colorBottom: barkDark, colorTop: barkWarm, minY: 0, maxY: 0.7 });

  const branchA = new THREE.CylinderGeometry(0.08, 0.14, 1.25, 5);
  branchA.rotateZ(0.55);
  branchA.translate(-0.36, 2.55, 0.16);
  parts.push({ geometry: branchA, colorBottom: barkDark, colorTop: barkWarm, minY: 1.8, maxY: 3.2 });

  const branchB = new THREE.CylinderGeometry(0.08, 0.14, 1.15, 5);
  branchB.rotateZ(-0.5);
  branchB.rotateY(1.2);
  branchB.translate(0.32, 2.7, -0.18);
  parts.push({ geometry: branchB, colorBottom: barkDark, colorTop: barkWarm, minY: 1.9, maxY: 3.3 });

  return mergeColoredGeometries(parts);
}

function createDetailedCanopyGeometry() {
  const parts = [];
  const deepShade = new THREE.Color(0x234d31);
  const warmMid = new THREE.Color(0x3f7841);
  const sunlitGold = new THREE.Color(0x88a94a);

  const tier1 = new THREE.ConeGeometry(2.3, 2.45, 7);
  tier1.translate(0, 3.28, 0);
  parts.push({ geometry: tier1, colorBottom: deepShade, colorTop: warmMid, minY: 2.0, maxY: 4.5 });

  const clusterA = new THREE.DodecahedronGeometry(1.18, 0);
  clusterA.scale(1.18, 0.78, 1.06);
  clusterA.translate(-0.92, 3.15, 0.56);
  parts.push({ geometry: clusterA, colorBottom: deepShade, colorTop: warmMid, minY: 2.2, maxY: 4.1 });

  const clusterB = new THREE.DodecahedronGeometry(1.1, 0);
  clusterB.scale(1.12, 0.76, 1.14);
  clusterB.translate(0.88, 3.35, -0.52);
  parts.push({ geometry: clusterB, colorBottom: deepShade, colorTop: sunlitGold, minY: 2.4, maxY: 4.3 });

  const tier2 = new THREE.ConeGeometry(1.8, 2.3, 7);
  tier2.rotateY(0.38);
  tier2.translate(0.08, 4.7, -0.05);
  parts.push({ geometry: tier2, colorBottom: warmMid, colorTop: sunlitGold, minY: 3.5, maxY: 5.9 });

  const tier3 = new THREE.ConeGeometry(1.24, 2.15, 6);
  tier3.rotateY(0.75);
  tier3.translate(-0.04, 6.1, 0.04);
  parts.push({ geometry: tier3, colorBottom: warmMid, colorTop: sunlitGold, minY: 4.9, maxY: 7.2 });

  const crownCap = new THREE.DodecahedronGeometry(0.72, 0);
  crownCap.scale(1.06, 0.9, 1.06);
  crownCap.translate(0, 6.95, 0);
  parts.push({ geometry: crownCap, colorBottom: warmMid, colorTop: sunlitGold, minY: 6.2, maxY: 7.7 });

  return mergeColoredGeometries(parts);
}

function createShrubGeometry() {
  const parts = [];
  const baseGreen = new THREE.Color(0x285231);
  const topWarmGreen = new THREE.Color(0x759f47);

  const offsets = [
    { x: 0,     y: 0.68, z: 0,     r: 0.95, sy: 0.78 },
    { x: -0.68, y: 0.5,  z: 0.36,  r: 0.7,  sy: 0.72 },
    { x: 0.72,  y: 0.54, z: -0.26, r: 0.74, sy: 0.75 }
  ];

  for (let i = 0; i < offsets.length; i++) {
    const o = offsets[i];
    const lobe = new THREE.DodecahedronGeometry(o.r, 0);
    lobe.scale(1.1, o.sy, 1.05);
    lobe.translate(o.x, o.y, o.z);
    parts.push({ geometry: lobe, colorBottom: baseGreen, colorTop: topWarmGreen, minY: 0, maxY: 1.55 });
  }

  return mergeColoredGeometries(parts);
}

/**
 * Construye una geometría unificada por boya de límite para renderizar todas las boyas del chunk
 * en 2 únicos InstancedMesh (babor rojo/blanco y estribor amarillo/blanco).
 */
function createMergedLimitBuoyGeometry(primaryHex) {
  const parts = [];
  const cDark = new THREE.Color(0x262c34);
  const cPrimary = new THREE.Color(primaryHex);
  const cWhite = new THREE.Color(0xf8fafc);

  const collar = new THREE.CylinderGeometry(0.7, 0.86, 0.54, 10);
  collar.translate(0, 0.04, 0);
  parts.push({ geometry: collar, colorBottom: cDark, colorTop: cDark, minY: -0.3, maxY: 0.4 });

  const body = new THREE.CylinderGeometry(0.48, 0.6, 0.56, 10);
  body.translate(0, 0.54, 0);
  parts.push({ geometry: body, colorBottom: cPrimary, colorTop: cPrimary, minY: 0.2, maxY: 0.9 });

  const whiteBand = new THREE.CylinderGeometry(0.32, 0.46, 0.56, 10);
  whiteBand.translate(0, 1.08, 0);
  parts.push({ geometry: whiteBand, colorBottom: cWhite, colorTop: cWhite, minY: 0.7, maxY: 1.4 });

  return mergeColoredGeometries(parts);
}

function createWindLeafGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.42);
  shape.quadraticCurveTo(0.16, 0.12, 0, -0.42);
  shape.quadraticCurveTo(-0.16, 0.12, 0, 0.42);
  return new THREE.ShapeGeometry(shape, 2);
}

export class TrackGenerator {
  constructor(scene, water) {
    this.scene = scene;
    this.water = water;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.nodes = new Map();
    this.activeChunks = new Map();
    this.currentCenterChunk = 0;
    this.seed = Math.random() * 1000;

    this.onChunkCreated = null;
    this.onChunkRemoved = null;

    // Uniformes compartidos de viento puramente visual (100% estético)
    this.windUniforms = {
      uWindTime: { value: 0 },
      uWindStrength: { value: 1.35 },
      uWindDir: { value: new THREE.Vector2(0.86, 0.51).normalize() }
    };

    // --- Materiales compartidos ---
    this.bankMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true
    });

    this.rockMaterial = new THREE.MeshStandardMaterial({
      color: 0x826a56,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true
    });

    this.treeTrunkMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true
    });

    this.treeCanopyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.76,
      metalness: 0.04,
      flatShading: true
    });
    applyAnimeWindShader(this.treeCanopyMat, this.windUniforms, {
      swayAmp: 1.35,
      flutterAmp: 0.38,
      swayMinY: 1.6,
      swayMaxY: 7.5,
      speedMult: 1.15,
      cacheId: 'anime_wind_tree_strong_v2'
    });

    this.shrubMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true
    });
    applyAnimeWindShader(this.shrubMat, this.windUniforms, {
      swayAmp: 0.78,
      flutterAmp: 0.28,
      swayMinY: 0.0,
      swayMaxY: 1.5,
      speedMult: 1.25,
      cacheId: 'anime_wind_shrub_strong_v2'
    });

    this.grassMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide
    });
    applyAnimeWindShader(this.grassMat, this.windUniforms, {
      swayAmp: 1.55,
      flutterAmp: 0.45,
      swayMinY: 0.0,
      swayMaxY: 1.85,
      speedMult: 1.35,
      cacheId: 'anime_wind_grass_strong_v2'
    });

    // Materiales para boyas instanciadas y balizas luminosas moderadas
    this.buoyInstancedMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      emissive: 0x22262e,
      emissiveIntensity: 0.35,
      roughness: 0.32,
      metalness: 0.18
    });
    this.buoyBeaconRedMat = new THREE.MeshStandardMaterial({
      color: 0xff5a4a,
      emissive: 0xff3b2f,
      emissiveIntensity: 0.95,
      roughness: 0.24
    });
    this.buoyBeaconYellowMat = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xffc420,
      emissiveIntensity: 0.95,
      roughness: 0.24
    });

    // Geometrías reutilizables
    this._boulderGeo = new THREE.DodecahedronGeometry(1, 0);
    this._treeTrunkGeo = createDetailedTrunkGeometry();
    this._treeCanopyGeo = createDetailedCanopyGeometry();
    this._shrubGeo = createShrubGeometry();
    this._grassGeo = createGrassTuftGeometry();
    this._buoyPortGeo = createMergedLimitBuoyGeometry(0xe33b2b);
    this._buoyStarboardGeo = createMergedLimitBuoyGeometry(0xf7c325);
    this._buoyBeaconGeo = new THREE.SphereGeometry(0.28, 8, 8);
    this._buoyBeaconGeo.translate(0, 1.54, 0);

    this._bankIndices = this._buildBankIndices();
    this._dummyObj = new THREE.Object3D();
    this._tmpTint = new THREE.Color();

    // Colores reutilizables para _createBankMesh (cero asignaciones dentro de bucles)
    this._cWetSand = new THREE.Color(0x9e7d55);
    this._cGoldenSand = new THREE.Color(0xc8a474);
    this._cWarmRock = new THREE.Color(0x88674e);
    this._cTerraRock = new THREE.Color(0x735644);
    this._cMeadowGreen = new THREE.Color(0x3f6b3c);
    this._cOliveGrass = new THREE.Color(0x5b7c43);
    this._cScratchA = new THREE.Color();
    this._cScratchB = new THREE.Color();
    this._cScratchOut = new THREE.Color();

    this._initWindLeaves();
  }

  _initWindLeaves() {
    this._leafGeo = createWindLeafGeometry();
    this._leafMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });

    this._leafMesh = new THREE.InstancedMesh(this._leafGeo, this._leafMat, WIND_LEAF_COUNT);
    this._leafMesh.frustumCulled = false;

    const palette = [
      new THREE.Color(0x88b44c),
      new THREE.Color(0xc2c858),
      new THREE.Color(0xe39e4c),
      new THREE.Color(0x558c42)
    ];

    this._leaves = [];
    for (let i = 0; i < WIND_LEAF_COUNT; i++) {
      this._leaves.push({
        ox: (Math.random() - 0.5) * 150,
        oy: 1.4 + Math.random() * 19.0,
        oz: -Math.random() * 165 + 22,
        speed: 14.0 + Math.random() * 14.0,
        phase: Math.random() * Math.PI * 2,
        tumbleSpeed: 2.8 + Math.random() * 4.4,
        scale: 0.65 + Math.random() * 0.85
      });
      this._leafMesh.setColorAt(i, palette[i % palette.length]);
    }
    if (this._leafMesh.instanceColor) {
      this._leafMesh.instanceColor.needsUpdate = true;
    }
    this._lastWindUpdateTime = 0;
    this.scene.add(this._leafMesh);
  }

  _updateWindLeaves(elapsedTime, centerX, craftZ) {
    const dt = Math.min(0.05, Math.max(0.001, elapsedTime - this._lastWindUpdateTime));
    this._lastWindUpdateTime = elapsedTime;

    const dirX = this.windUniforms.uWindDir.value.x;
    const dirZ = this.windUniforms.uWindDir.value.y;
    const dummy = this._dummyObj;

    const spanX = 160;
    const spanZ = 185;
    const minRelZ = -160;
    const maxRelZ = 25;

    for (let i = 0; i < WIND_LEAF_COUNT; i++) {
      const lf = this._leaves[i];
      const gust = 0.72 + 0.55 * Math.sin(elapsedTime * 1.9 + lf.phase);

      lf.ox += dirX * lf.speed * gust * dt;
      lf.oz += dirZ * lf.speed * gust * dt;
      lf.oy += Math.sin(elapsedTime * 2.8 + lf.phase) * 1.65 * dt - 0.35 * dt;

      if (lf.ox > spanX * 0.5) lf.ox -= spanX;
      if (lf.ox < -spanX * 0.5) lf.ox += spanX;
      if (lf.oz > maxRelZ) lf.oz -= spanZ;
      if (lf.oz < minRelZ) lf.oz += spanZ;
      if (lf.oy < 1.2) lf.oy = 14.0 + Math.random() * 8.0;
      if (lf.oy > 23.0) lf.oy = 2.0 + Math.random() * 5.0;

      dummy.position.set(centerX + lf.ox, lf.oy, craftZ + lf.oz);
      dummy.rotation.set(
        elapsedTime * lf.tumbleSpeed + lf.phase,
        elapsedTime * lf.tumbleSpeed * 0.7 + lf.phase * 1.3,
        elapsedTime * lf.tumbleSpeed * 0.5
      );
      dummy.scale.set(lf.scale, lf.scale * 1.25, lf.scale);
      dummy.updateMatrix();
      this._leafMesh.setMatrixAt(i, dummy.matrix);
    }

    this._leafMesh.instanceMatrix.needsUpdate = true;
  }

  _buildBankIndices() {
    const indices = [];
    for (let iz = 0; iz < SEGMENTS_Z; iz++) {
      for (let ix = 0; ix < PROFILE_COLS - 1; ix++) {
        const a = iz * PROFILE_COLS + ix;
        const b = a + 1;
        const c = (iz + 1) * PROFILE_COLS + ix;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
    return indices;
  }

  reset() {
    for (const [index, chunk] of this.activeChunks.entries()) {
      this._disposeChunk(chunk);
      if (this.onChunkRemoved) this.onChunkRemoved(index);
    }
    this.activeChunks.clear();
    this.nodes.clear();
    this.currentCenterChunk = 0;
    this.seed = Math.random() * 5000 + 13.7;

    this.update(0, 0, 0);
  }

  _getNode(nodeIndex) {
    if (this.nodes.has(nodeIndex)) {
      return this.nodes.get(nodeIndex);
    }

    let centerX = 0;
    let halfWidth = 36; // ~18% más estrecho que antes (72m en salida)

    if (nodeIndex <= 1) {
      centerX = 0;
      halfWidth = 36;
    } else {
      const t = nodeIndex + this.seed * 0.13;
      const macroCurve = Math.sin(t * 0.32) * 56 + Math.cos(t * 0.16 + 1.2) * 36;
      const microCurve = Math.sin(t * 0.68 + this.seed * 0.31) * 20;
      const rampIn = Math.min(1, (nodeIndex - 1) / 2.5);
      centerX = (macroCurve + microCurve) * rampIn;

      // Canal más estrecho y desafiante (~55m a 83m totales, ~18% menos ancho)
      const wWave = Math.sin(t * 0.41 + 0.7) * 0.5 + Math.cos(t * 0.21) * 0.5;
      halfWidth = 34.5 + wWave * 6.8;
    }

    const node = { index: nodeIndex, centerX, halfWidth };
    this.nodes.set(nodeIndex, node);
    return node;
  }

  _evalSplineAtZ(z) {
    const rawChunk = -z / CHUNK_LENGTH;
    const i = Math.floor(rawChunk);
    const t = rawChunk - i;

    const nPrev = this._getNode(i - 1);
    const n0 = this._getNode(i);
    const n1 = this._getNode(i + 1);
    const nNext = this._getNode(i + 2);

    const m0 = (n1.centerX - nPrev.centerX) * 0.5;
    const m1 = (nNext.centerX - n0.centerX) * 0.5;

    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const centerX = h00 * n0.centerX + h10 * m0 + h01 * n1.centerX + h11 * m1;

    const dh00 = 6 * t2 - 6 * t;
    const dh10 = 3 * t2 - 4 * t + 1;
    const dh01 = -6 * t2 + 6 * t;
    const dh11 = 3 * t2 - 2 * t;

    const dxdt = dh00 * n0.centerX + dh10 * m0 + dh01 * n1.centerX + dh11 * m1;
    const dxdForward = dxdt / CHUNK_LENGTH;

    const smoothT = t2 * (3 - 2 * t);
    const halfWidth = n0.halfWidth + (n1.halfWidth - n0.halfWidth) * smoothT;
    const yaw = Math.atan2(-dxdForward, 1);

    return { chunkIndex: i, t, centerX, halfWidth, dxdForward, yaw };
  }

  getTrackInfoAtZ(z) {
    const info = this._evalSplineAtZ(z);
    const ahead = this._evalSplineAtZ(z - 12);
    const behind = this._evalSplineAtZ(z + 12);
    info.curvature = (ahead.dxdForward - behind.dxdForward) / 24;
    return info;
  }

  _sampleBankSurfaceY(x, z, distOut) {
    let baseY = BANK_PROFILE[BANK_PROFILE.length - 1].baseY;
    let noiseAmp = BANK_PROFILE[BANK_PROFILE.length - 1].noiseAmp;
    const isUnderwater = distOut < 0;

    for (let i = 0; i < BANK_PROFILE.length - 1; i++) {
      const a = BANK_PROFILE[i];
      const b = BANK_PROFILE[i + 1];
      if (distOut >= a.dist && distOut <= b.dist) {
        const f = (distOut - a.dist) / Math.max(0.0001, b.dist - a.dist);
        baseY = a.baseY + (b.baseY - a.baseY) * f;
        noiseAmp = a.noiseAmp + (b.noiseAmp - a.noiseAmp) * f;
        break;
      }
    }

    const nVal = fbm2D(x * 0.045 + this.seed * 0.1, z * 0.045 - this.seed * 0.07);
    const ridge = Math.abs(fbm2D(x * 0.024 - 11.2, z * 0.024 + 4.7) - 0.5) * 2.0;

    let y = baseY;
    if (!isUnderwater) {
      y += (nVal - 0.45) * noiseAmp * 2.0 + ridge * noiseAmp * 0.65;
    } else {
      y += (nVal - 0.5) * 0.35;
    }
    return { y, nVal, ridge };
  }

  _createBankMesh(chunkIndex, side) {
    const startZ = -chunkIndex * CHUNK_LENGTH;
    const vertexCount = (SEGMENTS_Z + 1) * PROFILE_COLS;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);

    const cWetSand = this._cWetSand;
    const cGoldenSand = this._cGoldenSand;
    const cWarmRock = this._cWarmRock;
    const cTerraRock = this._cTerraRock;
    const cMeadowGreen = this._cMeadowGreen;
    const cOliveGrass = this._cOliveGrass;
    const cA = this._cScratchA;
    const cB = this._cScratchB;
    const tmpColor = this._cScratchOut;

    let vIdx = 0;
    for (let iz = 0; iz <= SEGMENTS_Z; iz++) {
      const localT = iz / SEGMENTS_Z;
      const z = startZ - localT * CHUNK_LENGTH;
      const info = this._evalSplineAtZ(z);
      const bankEdgeX = info.centerX + side * info.halfWidth;

      for (let ix = 0; ix < PROFILE_COLS; ix++) {
        const prof = BANK_PROFILE[ix];
        const x = bankEdgeX + side * prof.dist;
        const { y, nVal, ridge } = this._sampleBankSurfaceY(x, z, prof.dist);

        positions[vIdx * 3] = x;
        positions[vIdx * 3 + 1] = y;
        positions[vIdx * 3 + 2] = z;

        if (y < 0.7) {
          tmpColor.copy(cWetSand);
        } else if (y < 2.2) {
          tmpColor.copy(cWetSand).lerp(cGoldenSand, (y - 0.7) / 1.5);
        } else if (y < 5.4) {
          cA.copy(cWarmRock).lerp(cTerraRock, ridge * 0.55);
          tmpColor.copy(cGoldenSand).lerp(cA, (y - 2.2) / 3.2);
        } else {
          const vegMask = THREE.MathUtils.clamp((nVal - 0.16) * 1.75, 0, 1);
          cA.copy(cMeadowGreen).lerp(cOliveGrass, nVal);
          cB.copy(cWarmRock).lerp(cTerraRock, ridge * 0.6);
          tmpColor.copy(cB).lerp(cA, vegMask * 0.9);
        }

        colors[vIdx * 3] = tmpColor.r;
        colors[vIdx * 3 + 1] = tmpColor.g;
        colors[vIdx * 3 + 2] = tmpColor.b;
        vIdx++;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    if (side === 1) {
      const flipped = [];
      for (let i = 0; i < this._bankIndices.length; i += 3) {
        flipped.push(this._bankIndices[i], this._bankIndices[i + 2], this._bankIndices[i + 1]);
      }
      geometry.setIndex(flipped);
    } else {
      geometry.setIndex(this._bankIndices);
    }

    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, this.bankMaterial);
    mesh.receiveShadow = true;
    return mesh;
  }

  _populateChunkVegetation(chunkGroup, chunkIndex, startZ) {
    const treeTransforms = [];
    const shrubTransforms = [];
    const grassTransforms = [];
    const boulderTransforms = [];

    // 1. Árboles multicapa (~40 por chunk, bosque costero frondoso optimizado)
    const treeSlotsPerSide = 22;
    for (let i = 0; i < treeSlotsPerSide; i++) {
      for (const side of [-1, 1]) {
        const h1 = hash2D(chunkIndex * 23.1 + i * 3.7, side * 19.4 + this.seed);
        const h2 = hash2D(chunkIndex * 11.7 + i * 5.3, side * 31.2 + this.seed + 7.1);
        const h3 = hash2D(chunkIndex * 41.9 + i * 2.1, side * 13.8 + this.seed + 3.4);
        if (h1 < 0.08) continue;

        const z = startZ - ((i + 0.1 + h2 * 0.8) / treeSlotsPerSide) * CHUNK_LENGTH;
        const info = this._evalSplineAtZ(z);
        const distOut = 5.5 + Math.pow(h3, 1.05) * 65.0;
        const x = info.centerX + side * (info.halfWidth + distOut);
        const { y } = this._sampleBankSurfaceY(x, z, distOut);
        if (y < 1.5) continue;

        const scale = 0.9 + h1 * 1.15;
        treeTransforms.push({ x, y: y - 0.4, z, rotY: h2 * Math.PI * 2, scale, tintSeed: h3 });
      }
    }

    // 2. Matorrales costeros (~48 por chunk)
    const shrubSlotsPerSide = 26;
    for (let i = 0; i < shrubSlotsPerSide; i++) {
      for (const side of [-1, 1]) {
        const h1 = hash2D(chunkIndex * 17.3 + i * 4.1, side * 29.1 + this.seed + 11.2);
        const h2 = hash2D(chunkIndex * 31.9 + i * 2.7, side * 14.3 + this.seed + 5.9);
        const h3 = hash2D(chunkIndex * 7.3 + i * 6.1, side * 37.7 + this.seed + 2.3);
        if (h1 < 0.1) continue;

        const z = startZ - ((i + h2) / shrubSlotsPerSide) * CHUNK_LENGTH;
        const info = this._evalSplineAtZ(z);
        const distOut = 2.4 + Math.pow(h3, 1.1) * 54.0;
        const x = info.centerX + side * (info.halfWidth + distOut);
        const { y } = this._sampleBankSurfaceY(x, z, distOut);
        if (y < 0.85) continue;

        const scale = 0.9 + h1 * 1.25;
        shrubTransforms.push({ x, y: y - 0.22, z, rotY: h2 * Math.PI * 2, scale, tintSeed: h3 });
      }
    }

    // 3. Pasto animado estilo anime (~225 matas frondosas en 1 único InstancedMesh)
    const grassCountPerSide = 115;
    for (let i = 0; i < grassCountPerSide; i++) {
      for (const side of [-1, 1]) {
        const h1 = hash2D(chunkIndex * 53.1 + i * 1.9, side * 43.7 + this.seed + 2.1);
        const h2 = hash2D(chunkIndex * 29.7 + i * 3.3, side * 17.9 + this.seed + 8.4);
        const h3 = hash2D(chunkIndex * 13.3 + i * 5.7, side * 61.3 + this.seed + 4.7);

        const z = startZ - ((i + h1) / grassCountPerSide) * CHUNK_LENGTH;
        const info = this._evalSplineAtZ(z);
        const distOut = 1.6 + Math.pow(h2, 1.15) * 58.0;
        const x = info.centerX + side * (info.halfWidth + distOut);
        const { y } = this._sampleBankSurfaceY(x, z, distOut);
        if (y < 0.72) continue;

        const scale = 1.0 + h3 * 1.3;
        grassTransforms.push({ x, y: y - 0.14, z, rotY: h1 * Math.PI * 2, scale, tintSeed: h2 });
      }
    }

    // 4. Rocas costeras cálidas
    for (let i = 0; i < 6; i++) {
      for (const side of [-1, 1]) {
        const h1 = hash2D(chunkIndex * 19.3 + i, side * 17.3 + this.seed + 3.1);
        const h2 = hash2D(chunkIndex * 7.7 + i * 2.1, side * 23.1 + this.seed + 9.4);
        if (h1 > 0.68) continue;

        const z = startZ - ((i + 0.2 + h1 * 0.6) / 6) * CHUNK_LENGTH;
        const info = this._evalSplineAtZ(z);
        const distOut = 1.6 + h2 * 10.0;
        const x = info.centerX + side * (info.halfWidth + distOut);
        const { y } = this._sampleBankSurfaceY(x, z, distOut);

        boulderTransforms.push({
          x,
          y: y - 0.15,
          z,
          sx: 1.2 + h1 * 2.1,
          sy: 0.85 + h2 * 1.35,
          sz: 1.2 + h2 * 1.9,
          rx: h1 * 3,
          ry: h2 * 3,
          rz: (h1 + h2) * 2
        });
      }
    }

    const instancedMeshes = [];
    const dummy = this._dummyObj;

    if (treeTransforms.length > 0) {
      const trunksIM = new THREE.InstancedMesh(this._treeTrunkGeo, this.treeTrunkMat, treeTransforms.length);
      const canopiesIM = new THREE.InstancedMesh(this._treeCanopyGeo, this.treeCanopyMat, treeTransforms.length);

      for (let i = 0; i < treeTransforms.length; i++) {
        const tr = treeTransforms[i];
        dummy.position.set(tr.x, tr.y, tr.z);
        dummy.rotation.set(0, tr.rotY, 0);
        dummy.scale.set(tr.scale, tr.scale * (0.9 + tr.tintSeed * 0.28), tr.scale);
        dummy.updateMatrix();
        trunksIM.setMatrixAt(i, dummy.matrix);
        canopiesIM.setMatrixAt(i, dummy.matrix);

        this._tmpTint.setRGB(
          0.86 + tr.tintSeed * 0.3,
          0.90 + tr.tintSeed * 0.18,
          0.76 + (1 - tr.tintSeed) * 0.22
        );
        canopiesIM.setColorAt(i, this._tmpTint);
      }
      trunksIM.instanceMatrix.needsUpdate = true;
      canopiesIM.instanceMatrix.needsUpdate = true;
      if (canopiesIM.instanceColor) canopiesIM.instanceColor.needsUpdate = true;

      chunkGroup.add(trunksIM, canopiesIM);
      instancedMeshes.push(trunksIM, canopiesIM);
    }

    if (shrubTransforms.length > 0) {
      const shrubsIM = new THREE.InstancedMesh(this._shrubGeo, this.shrubMat, shrubTransforms.length);
      for (let i = 0; i < shrubTransforms.length; i++) {
        const sh = shrubTransforms[i];
        dummy.position.set(sh.x, sh.y, sh.z);
        dummy.rotation.set(0, sh.rotY, 0);
        dummy.scale.set(sh.scale, sh.scale * 0.85, sh.scale);
        dummy.updateMatrix();
        shrubsIM.setMatrixAt(i, dummy.matrix);

        this._tmpTint.setRGB(
          0.88 + sh.tintSeed * 0.26,
          0.90 + sh.tintSeed * 0.18,
          0.74 + (1 - sh.tintSeed) * 0.2
        );
        shrubsIM.setColorAt(i, this._tmpTint);
      }
      shrubsIM.instanceMatrix.needsUpdate = true;
      if (shrubsIM.instanceColor) shrubsIM.instanceColor.needsUpdate = true;
      chunkGroup.add(shrubsIM);
      instancedMeshes.push(shrubsIM);
    }

    if (grassTransforms.length > 0) {
      const grassIM = new THREE.InstancedMesh(this._grassGeo, this.grassMat, grassTransforms.length);
      for (let i = 0; i < grassTransforms.length; i++) {
        const gr = grassTransforms[i];
        dummy.position.set(gr.x, gr.y, gr.z);
        dummy.rotation.set(0, gr.rotY, 0);
        dummy.scale.set(gr.scale, gr.scale * (0.9 + gr.tintSeed * 0.4), gr.scale);
        dummy.updateMatrix();
        grassIM.setMatrixAt(i, dummy.matrix);

        this._tmpTint.setRGB(
          0.90 + gr.tintSeed * 0.24,
          0.92 + gr.tintSeed * 0.16,
          0.74 + (1 - gr.tintSeed) * 0.22
        );
        grassIM.setColorAt(i, this._tmpTint);
      }
      grassIM.instanceMatrix.needsUpdate = true;
      if (grassIM.instanceColor) grassIM.instanceColor.needsUpdate = true;
      chunkGroup.add(grassIM);
      instancedMeshes.push(grassIM);
    }

    if (boulderTransforms.length > 0) {
      const bouldersIM = new THREE.InstancedMesh(this._boulderGeo, this.rockMaterial, boulderTransforms.length);
      for (let i = 0; i < boulderTransforms.length; i++) {
        const b = boulderTransforms[i];
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(b.rx, b.ry, b.rz);
        dummy.scale.set(b.sx, b.sy, b.sz);
        dummy.updateMatrix();
        bouldersIM.setMatrixAt(i, dummy.matrix);
      }
      bouldersIM.instanceMatrix.needsUpdate = true;
      chunkGroup.add(bouldersIM);
      instancedMeshes.push(bouldersIM);
    }

    return instancedMeshes;
  }

  _createChunk(chunkIndex) {
    const chunkGroup = new THREE.Group();
    const startZ = -chunkIndex * CHUNK_LENGTH;

    const leftBank = this._createBankMesh(chunkIndex, -1);
    const rightBank = this._createBankMesh(chunkIndex, 1);
    chunkGroup.add(leftBank, rightBank);

    // Boyas de límite en InstancedMesh (4 draw calls totales por chunk en lugar de 24)
    const buoyCount = 3;
    const portBuoyData = [];
    const starboardBuoyData = [];

    for (let i = 0; i < buoyCount; i++) {
      const z = startZ - ((i + 0.45) / buoyCount) * CHUNK_LENGTH;
      const info = this._evalSplineAtZ(z);
      const px = info.centerX - (info.halfWidth - 1.8);
      const sx = info.centerX + (info.halfWidth - 1.8);
      portBuoyData.push({ x: px, z, phase: hash2D(px * 0.1, z * 0.1) * Math.PI * 2 });
      starboardBuoyData.push({ x: sx, z, phase: hash2D(sx * 0.1, z * 0.1) * Math.PI * 2 });
    }

    const portBodyIM = new THREE.InstancedMesh(this._buoyPortGeo, this.buoyInstancedMat, buoyCount);
    const portBeaconIM = new THREE.InstancedMesh(this._buoyBeaconGeo, this.buoyBeaconRedMat, buoyCount);
    const starboardBodyIM = new THREE.InstancedMesh(this._buoyStarboardGeo, this.buoyInstancedMat, buoyCount);
    const starboardBeaconIM = new THREE.InstancedMesh(this._buoyBeaconGeo, this.buoyBeaconYellowMat, buoyCount);
    portBodyIM.frustumCulled = false;
    portBeaconIM.frustumCulled = false;
    starboardBodyIM.frustumCulled = false;
    starboardBeaconIM.frustumCulled = false;

    chunkGroup.add(portBodyIM, portBeaconIM, starboardBodyIM, starboardBeaconIM);

    const instancedMeshes = this._populateChunkVegetation(chunkGroup, chunkIndex, startZ);
    instancedMeshes.push(portBodyIM, portBeaconIM, starboardBodyIM, starboardBeaconIM);

    this.group.add(chunkGroup);

    const chunkData = {
      index: chunkIndex,
      startZ,
      endZ: startZ - CHUNK_LENGTH,
      group: chunkGroup,
      leftBank,
      rightBank,
      buoyBatches: [
        { data: portBuoyData, bodyIM: portBodyIM, beaconIM: portBeaconIM },
        { data: starboardBuoyData, bodyIM: starboardBodyIM, beaconIM: starboardBeaconIM }
      ],
      instancedMeshes
    };

    // Posicionar boyas inicialmente
    this._updateChunkBuoys(chunkData, 0);

    this.activeChunks.set(chunkIndex, chunkData);
    if (this.onChunkCreated) {
      this.onChunkCreated(chunkData);
    }
    return chunkData;
  }

  _updateChunkBuoys(chunk, elapsedTime) {
    const dummy = this._dummyObj;
    const batches = chunk.buoyBatches;
    for (let b = 0; b < batches.length; b++) {
      const { data, bodyIM, beaconIM } = batches[b];
      for (let i = 0; i < data.length; i++) {
        const d = data[i];
        const h = this.water ? this.water.getHeightAt(d.x, d.z) : 0;
        dummy.position.set(d.x, h - 0.08, d.z);
        dummy.rotation.set(
          Math.cos(elapsedTime * 1.5 + d.phase) * 0.09,
          0,
          Math.sin(elapsedTime * 1.9 + d.phase) * 0.11
        );
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bodyIM.setMatrixAt(i, dummy.matrix);
        beaconIM.setMatrixAt(i, dummy.matrix);
      }
      bodyIM.instanceMatrix.needsUpdate = true;
      beaconIM.instanceMatrix.needsUpdate = true;
    }
  }

  _disposeChunk(chunk) {
    this.group.remove(chunk.group);
    chunk.leftBank.geometry.dispose();
    chunk.rightBank.geometry.dispose();
    if (chunk.instancedMeshes) {
      for (let i = 0; i < chunk.instancedMeshes.length; i++) {
        chunk.instancedMeshes[i].dispose();
      }
    }
  }

  update(craftZ, elapsedTime, craftX = null) {
    this.windUniforms.uWindTime.value = elapsedTime;
    const focusX = craftX !== null ? craftX : this._evalSplineAtZ(craftZ).centerX;
    this._updateWindLeaves(elapsedTime, focusX, craftZ);

    const centerChunk = Math.max(0, Math.floor(-craftZ / CHUNK_LENGTH));
    this.currentCenterChunk = centerChunk;

    const minChunk = Math.max(-1, centerChunk - CHUNKS_BEHIND);
    const maxChunk = centerChunk + CHUNKS_AHEAD;

    for (const [idx, chunk] of this.activeChunks.entries()) {
      if (idx < minChunk || idx > maxChunk) {
        this._disposeChunk(chunk);
        this.activeChunks.delete(idx);
        if (this.onChunkRemoved) {
          this.onChunkRemoved(idx);
        }
      }
    }

    for (const nodeIdx of this.nodes.keys()) {
      if (nodeIdx < minChunk - 4) {
        this.nodes.delete(nodeIdx);
      }
    }

    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.activeChunks.has(idx)) {
        this._createChunk(idx);
      }
    }

    for (const chunk of this.activeChunks.values()) {
      this._updateChunkBuoys(chunk, elapsedTime);
    }
  }

  dispose() {
    for (const chunk of this.activeChunks.values()) {
      this._disposeChunk(chunk);
    }
    this.activeChunks.clear();
    this.scene.remove(this._leafMesh);
    this._leafMesh.dispose();
    this._leafGeo.dispose();
    this._leafMat.dispose();
    this.bankMaterial.dispose();
    this.rockMaterial.dispose();
    this.treeTrunkMat.dispose();
    this.treeCanopyMat.dispose();
    this.shrubMat.dispose();
    this.grassMat.dispose();
    this.buoyInstancedMat.dispose();
    this.buoyBeaconRedMat.dispose();
    this.buoyBeaconYellowMat.dispose();
    this._boulderGeo.dispose();
    this._treeTrunkGeo.dispose();
    this._treeCanopyGeo.dispose();
    this._shrubGeo.dispose();
    this._grassGeo.dispose();
    this._buoyPortGeo.dispose();
    this._buoyStarboardGeo.dispose();
    this._buoyBeaconGeo.dispose();
  }
}
