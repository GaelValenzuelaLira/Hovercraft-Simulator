/**
 * AudioManager.js
 * Síntesis de audio 100% procedural con Web Audio API (sin archivos externos).
 *
 * Sintetiza en tiempo real:
 * - Motor / turbina del aerodeslizador sensible a velocidad y aceleración.
 * - Deslizamiento sobre agua y roce lateral al derrapar.
 * - Impulso de turbo, salto en rampa y salpicadura al caer al agua.
 * - Efectos limpios para objetivos, relojes, colisiones, cambio de cámara y fin de partida.
 */

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.initialized = false;
    this.muted = false;

    // Nodos continuos
    this._engineOsc = null;
    this._engineSubOsc = null;
    this._turbineOsc = null;
    this._engineFilter = null;
    this._engineGain = null;
    this._turbineGain = null;

    this._waterFilter = null;
    this._waterGain = null;
    this._driftFilter = null;
    this._driftGain = null;

    this._noiseBuffer = null;
    this._activeLoopVolume = 0;
  }

  /**
   * Inicializa o reanuda el AudioContext tras una interacción del usuario.
   */
  init() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this._setupGraph();
      this.initialized = true;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _setupGraph() {
    const ctx = this.ctx;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.14;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Buffer de ruido rosado/suave de 2.5s reutilizable para agua, derrape y salpicaduras
    this._noiseBuffer = this._createNoiseBuffer(2.5);

    // --- 1. Motor / Turbina del Aerodeslizador ---
    this._engineFilter = ctx.createBiquadFilter();
    this._engineFilter.type = 'lowpass';
    this._engineFilter.frequency.value = 180;
    this._engineFilter.Q.value = 1.6;

    this._engineGain = ctx.createGain();
    this._engineGain.gain.value = 0.0001;

    this._engineOsc = ctx.createOscillator();
    this._engineOsc.type = 'sawtooth';
    this._engineOsc.frequency.value = 52;

    this._engineSubOsc = ctx.createOscillator();
    this._engineSubOsc.type = 'triangle';
    this._engineSubOsc.frequency.value = 26;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;

    this._engineOsc.connect(this._engineFilter);
    this._engineSubOsc.connect(subGain);
    subGain.connect(this._engineFilter);
    this._engineFilter.connect(this._engineGain);
    this._engineGain.connect(this.compressor);

    // Zumbido de aspas de la turbina trasera (agudo suave filtrado)
    const turbineFilter = ctx.createBiquadFilter();
    turbineFilter.type = 'bandpass';
    turbineFilter.frequency.value = 460;
    turbineFilter.Q.value = 2.4;
    this._turbineFilter = turbineFilter;

    this._turbineGain = ctx.createGain();
    this._turbineGain.gain.value = 0.0001;

    this._turbineOsc = ctx.createOscillator();
    this._turbineOsc.type = 'triangle';
    this._turbineOsc.frequency.value = 156;

    this._turbineOsc.connect(turbineFilter);
    turbineFilter.connect(this._turbineGain);
    this._turbineGain.connect(this.compressor);

    this._engineOsc.start();
    this._engineSubOsc.start();
    this._turbineOsc.start();

    // --- 2. Sonido continuo de deslizamiento sobre el agua ---
    const waterNoise = ctx.createBufferSource();
    waterNoise.buffer = this._noiseBuffer;
    waterNoise.loop = true;

    this._waterFilter = ctx.createBiquadFilter();
    this._waterFilter.type = 'bandpass';
    this._waterFilter.frequency.value = 520;
    this._waterFilter.Q.value = 0.85;

    this._waterGain = ctx.createGain();
    this._waterGain.gain.value = 0.0001;

    waterNoise.connect(this._waterFilter);
    this._waterFilter.connect(this._waterGain);
    this._waterGain.connect(this.compressor);
    waterNoise.start();

    // --- 3. Capa dedicada para derrape lateral sobre agua ---
    const driftNoise = ctx.createBufferSource();
    driftNoise.buffer = this._noiseBuffer;
    driftNoise.loop = true;

    this._driftFilter = ctx.createBiquadFilter();
    this._driftFilter.type = 'bandpass';
    this._driftFilter.frequency.value = 980;
    this._driftFilter.Q.value = 1.3;

    this._driftGain = ctx.createGain();
    this._driftGain.gain.value = 0.0001;

    driftNoise.connect(this._driftFilter);
    this._driftFilter.connect(this._driftGain);
    this._driftGain.connect(this.compressor);
    driftNoise.start();
  }

  _createNoiseBuffer(durationSeconds) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * durationSeconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Ruido rosado aproximado (más orgánico para agua que ruido blanco puro)
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buffer;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Actualiza los sintetizadores continuos según el estado físico del aerodeslizador.
   */
  updateContinuous({
    active = false,
    speedNorm = 0,
    throttle = 0,
    driftIntensity = 0,
    turboActive = false,
    isAirborne = false
  }) {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const s = Math.max(0, Math.min(1.5, speedNorm));

    if (!active) {
      this._engineGain.gain.setTargetAtTime(0.0001, now, 0.12);
      this._turbineGain.gain.setTargetAtTime(0.0001, now, 0.12);
      this._waterGain.gain.setTargetAtTime(0.0001, now, 0.1);
      this._driftGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }

    const boostFreq = turboActive ? 1.24 : 1.0;
    const baseFreq = (46 + s * 66 + throttle * 16) * boostFreq;
    this._engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this._engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    this._engineFilter.frequency.setTargetAtTime(160 + s * 390 + throttle * 180 + (turboActive ? 220 : 0), now, 0.07);
    this._engineGain.gain.setTargetAtTime(0.065 + s * 0.075 + throttle * 0.03, now, 0.08);

    // Turbina trasera
    const turbineFreq = (135 + s * 195 + throttle * 45) * boostFreq;
    this._turbineOsc.frequency.setTargetAtTime(turbineFreq, now, 0.05);
    this._turbineFilter.frequency.setTargetAtTime(turbineFreq * 2.1, now, 0.06);
    this._turbineGain.gain.setTargetAtTime(0.018 + s * 0.038 + (turboActive ? 0.02 : 0), now, 0.08);

    // Agua y deslizamiento (se atenúa casi por completo al saltar en el aire)
    const waterContact = isAirborne ? 0.05 : 1.0;
    const waterLevel = Math.min(0.2, (0.012 + s * 0.145) * waterContact);
    this._waterFilter.frequency.setTargetAtTime(380 + s * 860, now, 0.07);
    this._waterGain.gain.setTargetAtTime(waterLevel, now, 0.07);

    // Derrape lateral
    const driftLevel = Math.min(0.24, driftIntensity * 0.22 * waterContact);
    this._driftFilter.frequency.setTargetAtTime(760 + driftIntensity * 950, now, 0.05);
    this._driftGain.gain.setTargetAtTime(driftLevel, now, 0.05);
  }

  /**
   * Impulso de turbo (pad o rampa).
   */
  playTurbo() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Barrido aerodinámico de ruido
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.85);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.9);

    // Armónico ascendente sobrio
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.42);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.11, now + 0.06);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

    osc.connect(oscGain);
    oscGain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.58);
  }

  /**
   * Salto al despegar de una rampa con turbo.
   */
  playRampLaunch() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.32);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.5);

    this.playTurbo();
  }

  /**
   * Salpicadura al amerizar tras un salto.
   */
  playSplash(intensity = 1) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const power = Math.max(0.3, Math.min(1.4, intensity));

    // Impacto grave sobre la superficie
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.22);

    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.22 * power, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    thump.connect(thumpGain);
    thumpGain.connect(this.compressor);
    thump.start(now);
    thump.stop(now + 0.28);

    // Espuma / rociado de agua
    const spray = ctx.createBufferSource();
    spray.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.45);
    filter.Q.value = 0.8;

    const sprayGain = ctx.createGain();
    sprayGain.gain.setValueAtTime(0.001, now);
    sprayGain.gain.linearRampToValueAtTime(0.28 * power, now + 0.025);
    sprayGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    spray.connect(filter);
    filter.connect(sprayGain);
    sprayGain.connect(this.compressor);
    spray.start(now);
    spray.stop(now + 0.52);
  }

  /**
   * Recolección de objetivo o aro aéreo.
   */
  playTargetPickup(isAerialRing = false) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const notes = isAerialRing ? [587.33, 739.99, 880, 1174.66] : [523.25, 783.99];
    const spacing = isAerialRing ? 0.055 : 0.065;

    notes.forEach((freq, i) => {
      const start = now + i * spacing;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);

      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  }

  /**
   * Recolección de reloj (+tiempo): doble tic de cronómetro + acorde cristalino ascendente.
   */
  playClockPickup() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Doble tic sutil de cronómetro de precisión
    [0, 0.055].forEach((offset, idx) => {
      const t = now + offset;
      const tickOsc = ctx.createOscillator();
      tickOsc.type = 'sine';
      tickOsc.frequency.setValueAtTime(idx === 0 ? 1480 : 1975, t);
      const tickGain = ctx.createGain();
      tickGain.gain.setValueAtTime(0.001, t);
      tickGain.gain.linearRampToValueAtTime(0.11, t + 0.005);
      tickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      tickOsc.connect(tickGain);
      tickGain.connect(this.compressor);
      tickOsc.start(t);
      tickOsc.stop(t + 0.05);
    });

    // Arpegio armónico ascendente propio de tiempo extra
    const notes = [659.25, 830.61, 987.77, 1318.51];
    notes.forEach((freq, idx) => {
      const start = now + 0.06 + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2800;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.42);
    });
  }

  /**
   * Colisión con roca, boya u orilla.
   */
  playCollision(intensity = 1) {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const power = Math.max(0.25, Math.min(1.2, intensity));

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28 * power, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.24);

    // Golpe seco amortiguado
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.18 * power, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.compressor);
    noise.start(now);
    noise.stop(now + 0.16);
  }

  /**
   * Clic táctil sutil al alternar cámara.
   */
  playCameraSwitch() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(820, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.055);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /**
   * Alerta sobria al entrar en daño crítico (<= 30% integridad).
   */
  playDamageWarning() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    [0, 0.14].forEach((offset) => {
      const start = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.exponentialRampToValueAtTime(420, start + 0.09);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);

      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.12);
    });
  }

  /**
   * Efecto de avería total cuando el aerodeslizador llega a 0% de integridad.
   */
  playDestroyed() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Impacto mecánico grave
    const thud = ctx.createOscillator();
    thud.type = 'sawtooth';
    thud.frequency.setValueAtTime(140, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.55);

    const thudFilter = ctx.createBiquadFilter();
    thudFilter.type = 'lowpass';
    thudFilter.frequency.setValueAtTime(480, now);
    thudFilter.frequency.exponentialRampToValueAtTime(90, now + 0.55);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.28, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    thud.connect(thudFilter);
    thudFilter.connect(thudGain);
    thudGain.connect(this.compressor);
    thud.start(now);
    thud.stop(now + 0.62);

    // Apagado descendente de la turbina + escape de vapor/humo
    const spinDown = ctx.createOscillator();
    spinDown.type = 'triangle';
    spinDown.frequency.setValueAtTime(320, now + 0.04);
    spinDown.frequency.exponentialRampToValueAtTime(55, now + 0.95);

    const spinGain = ctx.createGain();
    spinGain.gain.setValueAtTime(0.001, now + 0.04);
    spinGain.gain.linearRampToValueAtTime(0.12, now + 0.08);
    spinGain.gain.exponentialRampToValueAtTime(0.001, now + 0.98);

    spinDown.connect(spinGain);
    spinGain.connect(this.compressor);
    spinDown.start(now + 0.04);
    spinDown.stop(now + 1.0);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this._noiseBuffer;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.setValueAtTime(950, now);
    hissFilter.frequency.exponentialRampToValueAtTime(260, now + 0.85);
    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(0.22, now);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);

    hiss.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(this.compressor);
    hiss.start(now);
    hiss.stop(now + 0.92);
  }

  /**
   * Señal sobria de fin de partida.
   */
  playGameOver() {
    if (!this.initialized || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const notes = [440, 349.23, 293.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.14;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);

      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.58);
    });
  }
}
