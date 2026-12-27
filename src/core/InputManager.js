/**
 * InputManager.js
 * Gestor unificado de entrada para Teclado y Mando de Xbox (Gamepad API) en simultáneo.
 *
 * Controles:
 * - Teclado: W/↑ acelerar, A/D o ←/→ girar, S/↓ frenar (sin reversa), Espacio/Shift derrapar, V cámara, Enter confirmar, M silenciar.
 * - Xbox: RT acelerar, Stick Izq. dirección, LT frenar (sin reversa), RB derrapar, Y cámara, A confirmar.
 */

const STICK_DEADZONE = 0.15;
const TRIGGER_DEADZONE = 0.05;

const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space'
]);

function applyAxisDeadzone(value, deadzone) {
  const abs = Math.abs(value);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / (1 - deadzone);
  return Math.sign(value) * Math.min(1, scaled);
}

function applyTriggerDeadzone(value, deadzone) {
  if (value <= deadzone) return 0;
  return Math.min(1, (value - deadzone) / (1 - deadzone));
}

export class InputManager {
  constructor() {
    this.keys = new Set();

    // Estado procesado del fotograma actual
    this.state = {
      throttle: 0, // [0, 1]
      brake: 0,    // [0, 1] — solo frenado, jamás reversa
      steer: 0,    // [-1 (izq), +1 (der)]
      drift: false,
      cameraTogglePressed: false,
      confirmPressed: false,
      muteTogglePressed: false
    };

    // Estado de conexión del mando
    this.gamepadConnected = false;
    this.gamepadName = '';
    this._activeGamepadIndex = null;

    // Detección de flanco ascendente (edge-triggered)
    this._pendingKeyCamera = false;
    this._pendingKeyConfirm = false;
    this._pendingKeyMute = false;
    this._prevGpY = false;
    this._prevGpA = false;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onGamepadConnected = this._onGamepadConnected.bind(this);
    this._onGamepadDisconnected = this._onGamepadDisconnected.bind(this);

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }

  _onKeyDown(event) {
    if (PREVENT_DEFAULT_CODES.has(event.code)) {
      event.preventDefault();
    }

    if (!event.repeat) {
      if (event.code === 'KeyV') this._pendingKeyCamera = true;
      if (event.code === 'Enter') this._pendingKeyConfirm = true;
      if (event.code === 'KeyM') this._pendingKeyMute = true;
    }

    this.keys.add(event.code);
  }

  _onKeyUp(event) {
    this.keys.delete(event.code);
  }

  _onBlur() {
    this.keys.clear();
  }

  _onGamepadConnected(event) {
    const gp = event.gamepad;
    if (!gp) return;
    this._activeGamepadIndex = gp.index;
    this.gamepadConnected = true;
    this.gamepadName = gp.id || 'Mando Xbox';
  }

  _onGamepadDisconnected(event) {
    if (event.gamepad && event.gamepad.index === this._activeGamepadIndex) {
      this._activeGamepadIndex = null;
      this.gamepadConnected = false;
      this.gamepadName = '';
      this._prevGpY = false;
      this._prevGpA = false;
    }
  }

  _pollGamepad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;

    let selected = null;
    if (this._activeGamepadIndex !== null && pads[this._activeGamepadIndex]?.connected) {
      selected = pads[this._activeGamepadIndex];
    } else {
      // Busca el primer mando conectado (priorizando mapeo estándar / Xbox)
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (gp && gp.connected) {
          selected = gp;
          if (gp.mapping === 'standard' || /xbox|xinput/i.test(gp.id)) {
            break;
          }
        }
      }
      if (selected) {
        this._activeGamepadIndex = selected.index;
      }
    }

    if (selected) {
      this.gamepadConnected = true;
      this.gamepadName = selected.id || 'Mando Xbox';
      return selected;
    }

    this.gamepadConnected = false;
    this.gamepadName = '';
    this._activeGamepadIndex = null;
    return null;
  }

  /**
   * Actualiza los valores de entrada una vez por fotograma.
   */
  update() {
    // --- Entrada de Teclado ---
    const kbThrottle = (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ? 1 : 0;
    const kbBrake = (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ? 1 : 0;
    const kbLeft = (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ? 1 : 0;
    const kbRight = (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ? 1 : 0;
    const kbSteer = kbRight - kbLeft; // -1 izquierda, +1 derecha
    const kbDrift =
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight');

    // --- Entrada de Mando Xbox (Gamepad API estándar) ---
    const gp = this._pollGamepad();
    let gpThrottle = 0;
    let gpBrake = 0;
    let gpSteer = 0;
    let gpDrift = false;
    let gpCameraPressed = false;
    let gpConfirmPressed = false;

    if (gp) {
      // Gatillo derecho (RT -> buttons[7])
      const rtBtn = gp.buttons[7];
      const rtRaw = rtBtn ? (typeof rtBtn.value === 'number' ? rtBtn.value : (rtBtn.pressed ? 1 : 0)) : 0;
      gpThrottle = applyTriggerDeadzone(rtRaw, TRIGGER_DEADZONE);

      // Gatillo izquierdo (LT -> buttons[6]) — solo freno, sin reversa
      const ltBtn = gp.buttons[6];
      const ltRaw = ltBtn ? (typeof ltBtn.value === 'number' ? ltBtn.value : (ltBtn.pressed ? 1 : 0)) : 0;
      gpBrake = applyTriggerDeadzone(ltRaw, TRIGGER_DEADZONE);

      // Stick izquierdo horizontal (axes[0])
      const axisX = gp.axes.length > 0 ? gp.axes[0] : 0;
      gpSteer = applyAxisDeadzone(axisX, STICK_DEADZONE);

      // RB -> buttons[5] para derrape
      gpDrift = Boolean(gp.buttons[5]?.pressed);

      // Y -> buttons[3] para cambio de cámara (flanco ascendente)
      const gpY = Boolean(gp.buttons[3]?.pressed);
      gpCameraPressed = gpY && !this._prevGpY;
      this._prevGpY = gpY;

      // A -> buttons[0] para iniciar / reiniciar (flanco ascendente)
      const gpA = Boolean(gp.buttons[0]?.pressed);
      gpConfirmPressed = gpA && !this._prevGpA;
      this._prevGpA = gpA;
    } else {
      this._prevGpY = false;
      this._prevGpA = false;
    }

    // --- Combinación simultánea Teclado + Mando ---
    this.state.throttle = Math.max(kbThrottle, gpThrottle);
    this.state.brake = Math.max(kbBrake, gpBrake);
    this.state.steer = Math.max(-1, Math.min(1, kbSteer + gpSteer));
    this.state.drift = kbDrift || gpDrift;

    this.state.cameraTogglePressed = this._pendingKeyCamera || gpCameraPressed;
    this.state.confirmPressed = this._pendingKeyConfirm || gpConfirmPressed;
    this.state.muteTogglePressed = this._pendingKeyMute;

    // Limpiar eventos de un solo fotograma
    this._pendingKeyCamera = false;
    this._pendingKeyConfirm = false;
    this._pendingKeyMute = false;

    return this.state;
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('gamepadconnected', this._onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this._onGamepadDisconnected);
  }
}
