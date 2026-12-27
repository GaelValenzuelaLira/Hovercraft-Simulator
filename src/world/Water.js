/**
 * Water.js
 * Superficie acuática animada con reflejos cálidos de atardecer sobre azul marino profundo.
 *
 * - Vertex shader con 4 ondas direccionales suaves sincronizadas con CPU (getWaterHeight).
 * - Fragment shader con normales dinámicas multicapa, Fresnel físico, reflejo activo de los
 *   tonos cálidos del atardecer (naranja, dorado y violeta suave hacia azul oscuro), destello
 *   especular del sol bajo y espuma blanca en crestas y estela en V.
 */

import * as THREE from 'three';

const WATER_WIDTH = 680;
const WATER_LENGTH = 760;
const SEGMENTS_X = 84;
const SEGMENTS_Z = 104;
const CELL_X = WATER_WIDTH / SEGMENTS_X;
const CELL_Z = WATER_LENGTH / SEGMENTS_Z;

// Parámetros compartidos entre CPU y GPU para sincronizar flotación y malla
const WAVES = [
  { dirX: 0.34, dirZ: 0.94, freq: 0.092, speed: 1.38, amp: 0.26 },
  { dirX: -0.78, dirZ: 0.62, freq: 0.145, speed: 1.68, amp: 0.15 },
  { dirX: 0.88, dirZ: -0.47, freq: 0.215, speed: 2.08, amp: 0.085 },
  { dirX: -0.25, dirZ: -0.97, freq: 0.315, speed: 2.4, amp: 0.05 }
];

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;

  varying vec3 vWorldPos;
  varying vec3 vBaseNormal;
  varying float vWaveHeight;

  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vec2 p = worldPosition.xz;

    float h = 0.0;
    float dHx = 0.0;
    float dHz = 0.0;

    // Onda 1
    {
      vec2 d = vec2(0.34, 0.94);
      float ph = dot(p, d) * 0.092 + uTime * 1.38;
      h += sin(ph) * 0.26;
      float c = cos(ph) * 0.26 * 0.092;
      dHx += c * d.x;
      dHz += c * d.y;
    }
    // Onda 2
    {
      vec2 d = vec2(-0.78, 0.62);
      float ph = dot(p, d) * 0.145 + uTime * 1.68;
      h += sin(ph) * 0.15;
      float c = cos(ph) * 0.15 * 0.145;
      dHx += c * d.x;
      dHz += c * d.y;
    }
    // Onda 3
    {
      vec2 d = vec2(0.88, -0.47);
      float ph = dot(p, d) * 0.215 + uTime * 2.08;
      h += sin(ph) * 0.085;
      float c = cos(ph) * 0.085 * 0.215;
      dHx += c * d.x;
      dHz += c * d.y;
    }
    // Onda 4
    {
      vec2 d = vec2(-0.25, -0.97);
      float ph = dot(p, d) * 0.315 + uTime * 2.4;
      h += sin(ph) * 0.05;
      float c = cos(ph) * 0.05 * 0.315;
      dHx += c * d.x;
      dHz += c * d.y;
    }

    worldPosition.y += h;
    vWorldPos = worldPosition.xyz;
    vBaseNormal = normalize(vec3(-dHx, 1.0, -dHz));
    vWaveHeight = h;

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSunHorizonTint;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyZenith;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  uniform vec3 uCraftPos;
  uniform vec2 uCraftForward;
  uniform float uCraftSpeed;

  varying vec3 vWorldPos;
  varying vec3 vBaseNormal;
  varying float vWaveHeight;

  // Perturbación procedural multicapa para oleaje fino realista
  vec2 rippleGradient(vec2 p, float t, float detailFade) {
    vec2 g = vec2(0.0);

    vec2 d1 = vec2(0.82, 0.57);
    float a1 = dot(p, d1) * 0.56 + t * 1.95;
    g += d1 * cos(a1) * 0.125;

    vec2 d2 = vec2(-0.46, 0.89);
    float a2 = dot(p, d2) * 0.90 - t * 2.35;
    g += d2 * cos(a2) * 0.095;

    vec2 d3 = vec2(0.31, -0.95);
    float a3 = dot(p, d3) * 1.48 + t * 2.95;
    g += d3 * cos(a3) * 0.068 * detailFade;

    vec2 d4 = vec2(-0.92, -0.39);
    float a4 = dot(p, d4) * 2.38 - t * 3.5;
    g += d4 * cos(a4) * 0.048 * detailFade;

    vec2 d5 = vec2(0.64, -0.77);
    float a5 = dot(p, d5) * 3.85 + t * 4.2;
    g += d5 * cos(a5) * 0.03 * detailFade * detailFade;

    return g;
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float viewDist = length(viewVec);
    vec3 V = viewVec / max(viewDist, 0.0001);

    float detailFade = clamp(1.0 - viewDist / 290.0, 0.18, 1.0);
    vec2 microGrad = rippleGradient(vWorldPos.xz, uTime, detailFade);

    // Estela en V y anillo de espuma del colchón neumático
    float wakeFoam = 0.0;
    vec2 rel = vWorldPos.xz - uCraftPos.xz;
    float craftHeightFade = clamp(1.0 - max(0.0, uCraftPos.y - 0.6) * 0.45, 0.0, 1.0);
    float speedFactor = clamp(uCraftSpeed / 22.0, 0.0, 1.3);

    float behind = -dot(rel, uCraftForward);
    vec2 rightDir = vec2(-uCraftForward.y, uCraftForward.x);
    float lateral = dot(rel, rightDir);

    float radialDist = length(rel);
    float cushionRing = exp(-pow((radialDist - 1.95) * 2.1, 2.0)) * 0.2 * craftHeightFade;
    wakeFoam += cushionRing;

    if (behind > 0.65 && behind < 40.0 && speedFactor > 0.08) {
      float wakeHalfSpan = 1.3 + behind * 0.26;
      float edgeDist = abs(abs(lateral) - wakeHalfSpan);
      float vEdge = exp(-edgeDist * edgeDist * 1.25);
      float centerTrail = exp(-(lateral * lateral) / (1.55 + behind * 0.25)) * 0.52;
      float lengthFade = smoothstep(0.65, 2.6, behind) * (1.0 - smoothstep(11.0, 40.0, behind));
      float breakup = 0.6 + 0.4 * sin(behind * 2.1 - uTime * 10.2 + lateral * 2.0);
      wakeFoam += (vEdge * 0.85 + centerTrail) * lengthFade * speedFactor * craftHeightFade * breakup;

      microGrad += rightDir * sign(lateral) * vEdge * lengthFade * speedFactor * 0.15 * craftHeightFade;
    }

    vec3 N = normalize(vec3(
      vBaseNormal.x - microGrad.x,
      vBaseNormal.y,
      vBaseNormal.z - microGrad.y
    ));

    // Fresnel físico (Schlick) para reflejos ricos del atardecer en ángulos rasantes
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.06 + 0.94 * pow(1.0 - NdotV, 3.6);

    // Azul marino / turquesa más claro y luminoso para máximo contraste con los elementos 3D
    float crestFactor = smoothstep(-0.28, 0.44, vWaveHeight + length(microGrad) * 0.32);
    vec3 waterBody = mix(uDeepColor, uShallowColor, crestFactor * 0.82);

    vec3 L = normalize(uSunDir);
    float backScatter = pow(clamp(dot(V, -L), 0.0, 1.0), 2.5) * crestFactor * 0.34;
    waterBody += vec3(0.14, 0.44, 0.54) * backScatter;

    // Reflejo activo del cielo de atardecer (naranja cálido -> violeta suave -> azul marino luminoso)
    vec3 R = reflect(-V, N);
    float skyElev = clamp(R.y, 0.0, 1.0);
    vec3 skyReflect = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.24, skyElev));
    skyReflect = mix(skyReflect, uSkyZenith, smoothstep(0.20, 0.75, skyElev));

    // Banda dorada/anaranjada cálida reflejada en la dirección del sol en el horizonte
    float sunAlign = clamp(dot(normalize(vec3(R.x, max(0.0, R.y * 0.7), R.z)), L), 0.0, 1.0);
    skyReflect += uSunHorizonTint * pow(sunAlign, 4.5) * 0.48;
    skyReflect += uSunColor * pow(sunAlign, 18.0) * 0.38;

    // Mezcla Fresnel equilibrada para que siempre se perciba el azul marino/turquesa claro
    vec3 color = mix(waterBody, skyReflect, clamp(fresnel * 0.74 + 0.12, 0.0, 0.86));

    // Sendero de brillo dorado del sol sobre el oleaje
    vec3 H = normalize(L + V);
    float NdotH = clamp(dot(N, H), 0.0, 1.0);
    float specWide = pow(NdotH, 24.0) * 0.42;
    float specMedium = pow(NdotH, 95.0) * 0.75;
    float specGlint = pow(NdotH, 280.0) * 1.45 * detailFade;
    color += uSunHorizonTint * specWide + uSunColor * (specMedium + specGlint);

    // Espuma blanca limpia en crestas y estela del aerodeslizador
    float crestFoam = smoothstep(0.36, 0.64, vWaveHeight + length(microGrad) * 0.52) * 0.18;
    float totalFoam = clamp(crestFoam + wakeFoam * 0.72, 0.0, 0.85);
    vec3 foamColor = vec3(0.95, 0.94, 0.93);
    color = mix(color, foamColor, totalFoam);

    // Niebla atmosférica cálida de atardecer sincronizada con Three.js FogExp2
    float fogFactor = 1.0 - exp(-pow(viewDist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

export class Water {
  constructor(scene, options = {}) {
    this.time = 0;

    const sunDir = options.sunDir || new THREE.Vector3(-0.34, 0.16, -0.92).normalize();
    const fogColor = options.fogColor || new THREE.Color(0x6e4e56);
    const fogDensity = options.fogDensity ?? 0.0014;

    const geometry = new THREE.PlaneGeometry(WATER_WIDTH, WATER_LENGTH, SEGMENTS_X, SEGMENTS_Z);
    geometry.rotateX(-Math.PI / 2);

    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uSunColor: { value: new THREE.Color(0xffe1a8) },
      uSunHorizonTint: { value: new THREE.Color(0xf58a42) },
      uSkyHorizon: { value: new THREE.Color(0xee965c) },
      uSkyMid: { value: new THREE.Color(0x7c6086) },
      uSkyZenith: { value: new THREE.Color(0x2c4f80) },
      uDeepColor: { value: new THREE.Color(0x195b85) },
      uShallowColor: { value: new THREE.Color(0x2e98ad) },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uCraftPos: { value: new THREE.Vector3(0, 0, 0) },
      uCraftForward: { value: new THREE.Vector2(0, -1) },
      uCraftSpeed: { value: 0 }
    };

    this.material = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      uniforms: this.uniforms,
      depthWrite: true
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.position.y = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /**
   * Calcula la altura exacta del oleaje en (x, z) en CPU (sincronizado con el vertex shader).
   */
  getHeightAt(x, z, extraChop = 0) {
    let h = 0;
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i];
      const ph = (x * w.dirX + z * w.dirZ) * w.freq + this.time * w.speed;
      h += Math.sin(ph) * w.amp;
    }
    if (extraChop > 0) {
      h += Math.sin(x * 0.52 + z * 0.68 + this.time * 5.2) * 0.14 * extraChop;
    }
    return h;
  }

  /**
   * Calcula la pendiente local del oleaje para balancear el aerodeslizador.
   */
  getSlopeAt(x, z) {
    let dHx = 0;
    let dHz = 0;
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i];
      const ph = (x * w.dirX + z * w.dirZ) * w.freq + this.time * w.speed;
      const c = Math.cos(ph) * w.amp * w.freq;
      dHx += c * w.dirX;
      dHz += c * w.dirZ;
    }
    return { dHx, dHz };
  }

  /**
   * Actualiza el oleaje y desplaza la malla siguiendo al aerodeslizador en múltiplos de celda.
   */
  update(dt, craftPosition, craftForwardX, craftForwardZ, craftSpeed) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;

    const snappedX = Math.round(craftPosition.x / CELL_X) * CELL_X;
    const snappedZ = Math.round((craftPosition.z - 160) / CELL_Z) * CELL_Z;
    this.mesh.position.x = snappedX;
    this.mesh.position.z = snappedZ;

    this.uniforms.uCraftPos.value.copy(craftPosition);
    this.uniforms.uCraftForward.value.set(craftForwardX, craftForwardZ);
    this.uniforms.uCraftSpeed.value = craftSpeed;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
