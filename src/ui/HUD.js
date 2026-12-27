/**
 * HUD.js
 * Controla toda la interfaz estilo Cupertino Dark Mode con soporte bilingüe en vivo (ES / EN):
 * - Selector de idioma segmentado (ES / EN) con detección automática del idioma de la PC.
 * - Pantalla de título viva y limpia (solo título y botón Play sobre el mundo 3D orbital).
 * - HUD flotante: velocímetro, barra de integridad, temporizador MM:SS, puntos, récord, cámara, mando Xbox y audio.
 * - Modal minimalista de Game Over (por tiempo agotado o daño crítico) con récord en localStorage.
 */

const HIGHSCORE_STORAGE_KEY = 'aero_hovercraft_highscore_v1';

function formatTimeMMSS(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export class HUD {
  constructor(i18n, callbacks = {}) {
    this.i18n = i18n;
    this.callbacks = callbacks;

    // Selector de idioma (ES / EN)
    this.elLangSwitcher = document.getElementById('lang-switcher');
    this.langButtons = Array.from(document.querySelectorAll('.lang-option[data-lang]'));

    // Referencias DOM
    this.elHud = document.getElementById('hud');
    this.elScore = document.getElementById('hud-score');
    this.elHighScore = document.getElementById('hud-highscore');

    this.elTimerPanel = document.getElementById('hud-timer-panel');
    this.elTimer = document.getElementById('hud-timer');
    this.elTimeBonus = document.getElementById('hud-time-bonus');

    this.elGamepadPill = document.getElementById('hud-gamepad-pill');
    this.elGamepadText = document.getElementById('hud-gamepad-text');

    this.btnCamera = document.getElementById('btn-camera');
    this.elCameraLabel = document.getElementById('hud-camera-label');

    this.btnMute = document.getElementById('btn-mute');
    this.iconAudioOn = document.getElementById('icon-audio-on');
    this.iconAudioOff = document.getElementById('icon-audio-off');

    this.elIntegrityPanel = document.getElementById('hud-integrity-panel');
    this.elIntegrityValue = document.getElementById('hud-integrity-value');
    this.elIntegrityBar = document.getElementById('hud-integrity-bar');

    this.elSpeed = document.getElementById('hud-speed');
    this.elSpeedBar = document.getElementById('hud-speed-bar');
    this.badgeTurbo = document.getElementById('badge-turbo');
    this.badgeDrift = document.getElementById('badge-drift');
    this.badgeAir = document.getElementById('badge-air');
    this.badgeCurrent = document.getElementById('badge-current');
    this.elFeed = document.getElementById('hud-feed');

    // Título inicial y modal de Game Over
    this.elStartOverlay = document.getElementById('start-overlay');
    this.btnStart = document.getElementById('btn-start');

    this.elGameOverOverlay = document.getElementById('gameover-overlay');
    this.elGameOverEyebrow = document.getElementById('gameover-eyebrow');
    this.elGameOverTitle = document.getElementById('gameover-title');
    this.elGameOverReason = document.getElementById('gameover-reason');
    this.elNewRecordBadge = document.getElementById('gameover-new-record');
    this.elGameOverScore = document.getElementById('gameover-score');
    this.elGameOverHighScore = document.getElementById('gameover-highscore');
    this.elStatDistance = document.getElementById('stat-distance');
    this.elStatTopSpeed = document.getElementById('stat-topspeed');
    this.elStatTargets = document.getElementById('stat-targets');
    this.btnRestart = document.getElementById('btn-restart');

    this._timeBonusTimer = null;
    this._damageFlashTimer = null;
    this._lastGamepadState = false;
    this._cameraMode = '3d';
    this._lastGameOverData = null;

    // Cache de último valor renderizado para evitar escrituras DOM innecesarias por frame
    this._lastScoreText = '';
    this._lastTimerText = '';
    this._lastSpeedText = '';
    this._lastIntegrityPct = -1;

    this.highScore = this._loadHighScore();

    this._bindEvents();
    this.i18n.onChange(() => this.applyLanguage());
    this.applyLanguage();
  }

  _bindEvents() {
    this.langButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        const targetLang = btn.dataset.lang;
        if (targetLang) {
          this.i18n.setLanguage(targetLang);
        }
      });
    });

    this.btnStart?.addEventListener('click', () => {
      this.btnStart.blur();
      this.callbacks.onStart?.();
    });

    this.btnRestart?.addEventListener('click', () => {
      this.btnRestart.blur();
      this.callbacks.onRestart?.();
    });

    this.btnCamera?.addEventListener('click', () => {
      this.btnCamera.blur();
      this.callbacks.onToggleCamera?.();
    });

    this.btnMute?.addEventListener('click', () => {
      this.btnMute.blur();
      this.callbacks.onToggleMute?.();
    });
  }

  /**
   * Traduce todos los textos visibles, tooltips y estados activos al idioma seleccionado.
   */
  applyLanguage() {
    const lang = this.i18n.getLanguage();
    const t = (key, params) => this.i18n.t(key, params);

    // Sincronizar estado activo del selector segmentado ES / EN
    this.langButtons.forEach((btn) => {
      const isActive = btn.dataset.lang === lang;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    // Traducir elementos estáticos declarativos con [data-i18n]
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });

    // Tooltips y accesibilidad
    this.elLangSwitcher?.setAttribute('aria-label', t('langAria'));
    this.elGamepadPill?.setAttribute('title', t('gamepadTitle'));
    this.btnCamera?.setAttribute('title', t('cameraTitle'));
    this.btnMute?.setAttribute('title', t('muteTitle'));
    this.btnMute?.setAttribute('aria-label', t('muteAria'));

    // Estados dinámicos dependientes del idioma
    this._renderCameraLabel();
    this._renderGamepadLabel();
    this._renderInitialHighScore();

    // Forzar re-formateo de números con el nuevo locale en el siguiente tick
    this._lastScoreText = '';

    // Si el modal de Game Over está visible, actualizar sus textos inmediatamente
    if (this._lastGameOverData && this.elGameOverOverlay && !this.elGameOverOverlay.classList.contains('hidden')) {
      this._renderGameOverContent(this._lastGameOverData);
    }
  }

  _loadHighScore() {
    try {
      const saved = localStorage.getItem(HIGHSCORE_STORAGE_KEY);
      const parsed = saved ? parseInt(saved, 10) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  _saveHighScore(value) {
    try {
      localStorage.setItem(HIGHSCORE_STORAGE_KEY, String(Math.floor(value)));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  _renderInitialHighScore() {
    const formatted = this.i18n.formatNumber(this.highScore);
    if (this.elHighScore) this.elHighScore.textContent = formatted;
  }

  _renderCameraLabel() {
    if (!this.elCameraLabel) return;
    this.elCameraLabel.textContent = this._cameraMode === 'topdown'
      ? this.i18n.t('cameraTopDown')
      : this.i18n.t('camera3D');
  }

  _renderGamepadLabel() {
    this.elGamepadPill?.classList.toggle('connected', this._lastGamepadState);
    if (this.elGamepadText) {
      this.elGamepadText.textContent = this._lastGamepadState
        ? this.i18n.t('gamepadConnected')
        : this.i18n.t('gamepadDisconnected');
    }
  }

  commitScore(finalScore) {
    const rounded = Math.floor(finalScore);
    const isNewRecord = rounded > this.highScore;
    if (isNewRecord) {
      this.highScore = rounded;
      this._saveHighScore(rounded);
      this._renderInitialHighScore();
    }
    return isNewRecord;
  }

  showStartScreen() {
    this.elStartOverlay?.classList.remove('hidden');
    this.elGameOverOverlay?.classList.add('hidden');
    this.elHud?.classList.add('hidden');
    this._renderInitialHighScore();
  }

  showPlayingHUD() {
    this.elStartOverlay?.classList.add('hidden');
    this.elGameOverOverlay?.classList.add('hidden');
    this.elHud?.classList.remove('hidden');
    if (this.elFeed) this.elFeed.innerHTML = '';
    this.elIntegrityPanel?.classList.remove('is-damaged-flash', 'is-warning', 'is-critical');
    this.elIntegrityBar?.classList.remove('is-warning', 'is-critical');
    this._lastScoreText = '';
    this._lastTimerText = '';
    this._lastSpeedText = '';
    this._lastIntegrityPct = -1;
  }

  _renderGameOverContent({ score, distanceMeters, topSpeedKmh, targetsCollected, isNewRecord, reason = 'timeout' }) {
    const isDamage = reason === 'damage';
    if (this.elGameOverEyebrow) {
      this.elGameOverEyebrow.textContent = isDamage
        ? this.i18n.t('gameoverEyebrowDamage')
        : this.i18n.t('gameoverEyebrowTimeout');
      this.elGameOverEyebrow.classList.toggle('is-damage', isDamage);
    }
    if (this.elGameOverTitle) {
      this.elGameOverTitle.textContent = isDamage
        ? this.i18n.t('gameoverTitleDamage')
        : this.i18n.t('gameoverTitleTimeout');
    }
    if (this.elGameOverReason) {
      if (isDamage) {
        this.elGameOverReason.textContent = this.i18n.t('gameoverReasonDamage');
        this.elGameOverReason.classList.remove('hidden');
      } else {
        this.elGameOverReason.textContent = '';
        this.elGameOverReason.classList.add('hidden');
      }
    }

    if (this.elGameOverScore) {
      this.elGameOverScore.textContent = this.i18n.formatNumber(score);
    }
    if (this.elGameOverHighScore) {
      this.elGameOverHighScore.textContent = this.i18n.formatNumber(this.highScore);
    }
    if (this.elStatDistance) {
      this.elStatDistance.textContent = `${this.i18n.formatNumber(distanceMeters)} m`;
    }
    if (this.elStatTopSpeed) {
      this.elStatTopSpeed.textContent = `${Math.round(topSpeedKmh)} km/h`;
    }
    if (this.elStatTargets) {
      this.elStatTargets.textContent = String(targetsCollected);
    }
    if (this.elNewRecordBadge) {
      this.elNewRecordBadge.classList.toggle('hidden', !isNewRecord);
    }
  }

  showGameOver(data) {
    this._lastGameOverData = data;
    this.elGameOverOverlay?.classList.remove('hidden');
    this.elStartOverlay?.classList.add('hidden');
    this._renderGameOverContent(data);
  }

  setCameraMode(mode) {
    this._cameraMode = mode;
    this._renderCameraLabel();
  }

  setMuted(muted) {
    this.btnMute?.classList.toggle('is-muted', muted);
    this.iconAudioOn?.classList.toggle('hidden', muted);
    this.iconAudioOff?.classList.toggle('hidden', !muted);
  }

  setGamepadConnected(connected) {
    if (this._lastGamepadState === connected) return;
    this._lastGamepadState = connected;
    this._renderGamepadLabel();
  }

  showTimeBonus(seconds = 10) {
    if (!this.elTimeBonus || !this.elTimerPanel) return;

    this.elTimeBonus.textContent = `+${seconds}s`;
    this.elTimeBonus.classList.add('visible');
    this.elTimerPanel.classList.add('is-bonus');

    if (this._timeBonusTimer) clearTimeout(this._timeBonusTimer);
    this._timeBonusTimer = setTimeout(() => {
      this.elTimeBonus.classList.remove('visible');
      this.elTimerPanel.classList.remove('is-bonus');
    }, 1500);
  }

  flashDamage() {
    if (!this.elIntegrityPanel) return;
    this.elIntegrityPanel.classList.add('is-damaged-flash');
    if (this._damageFlashTimer) clearTimeout(this._damageFlashTimer);
    this._damageFlashTimer = setTimeout(() => {
      this.elIntegrityPanel.classList.remove('is-damaged-flash');
    }, 320);
  }

  showToast(text, accent = '') {
    if (!this.elFeed) return;

    while (this.elFeed.children.length >= 3) {
      this.elFeed.removeChild(this.elFeed.firstChild);
    }

    const item = document.createElement('div');
    item.className = `feed-item${accent ? ` accent-${accent}` : ''}`;
    item.textContent = text;
    this.elFeed.appendChild(item);

    setTimeout(() => {
      item.remove();
    }, 1300);
  }

  update({
    score,
    timeRemaining,
    speedKmh,
    maxSpeedKmh,
    integrity = 100,
    isTurbo,
    isDrifting,
    isAirborne,
    inCurrent
  }) {
    const intScore = Math.floor(score);
    const scoreText = this.i18n.formatNumber(intScore);
    if (scoreText !== this._lastScoreText) {
      this._lastScoreText = scoreText;
      if (this.elScore) this.elScore.textContent = scoreText;
      if (intScore > this.highScore && this.elHighScore) {
        this.elHighScore.textContent = scoreText;
      }
    }

    const timerText = formatTimeMMSS(timeRemaining);
    if (timerText !== this._lastTimerText) {
      this._lastTimerText = timerText;
      if (this.elTimer) this.elTimer.textContent = timerText;
    }

    if (this.elTimerPanel) {
      const warn = timeRemaining > 0 && timeRemaining <= 15;
      this.elTimerPanel.classList.toggle('is-warning', warn);
    }

    const clampedIntegrity = Math.max(0, Math.min(100, Math.round(integrity)));
    if (clampedIntegrity !== this._lastIntegrityPct) {
      this._lastIntegrityPct = clampedIntegrity;
      if (this.elIntegrityValue) {
        this.elIntegrityValue.textContent = `${clampedIntegrity}%`;
      }
      if (this.elIntegrityBar) {
        this.elIntegrityBar.style.width = `${clampedIntegrity}%`;
        const isCritical = clampedIntegrity <= 25;
        const isWarning = !isCritical && clampedIntegrity <= 50;
        this.elIntegrityBar.classList.toggle('is-warning', isWarning);
        this.elIntegrityBar.classList.toggle('is-critical', isCritical);
        this.elIntegrityPanel?.classList.toggle('is-warning', isWarning);
        this.elIntegrityPanel?.classList.toggle('is-critical', isCritical);
      }
    }

    const speedInt = Math.max(0, Math.round(speedKmh));
    const speedText = String(speedInt);
    if (speedText !== this._lastSpeedText) {
      this._lastSpeedText = speedText;
      if (this.elSpeed) this.elSpeed.textContent = speedText;
    }

    if (this.elSpeedBar) {
      const pct = Math.max(0, Math.min(100, (speedKmh / Math.max(1, maxSpeedKmh)) * 100));
      this.elSpeedBar.style.width = `${pct.toFixed(1)}%`;
      this.elSpeedBar.classList.toggle('turbo', Boolean(isTurbo));
    }

    this.badgeTurbo?.classList.toggle('active', Boolean(isTurbo));
    this.badgeDrift?.classList.toggle('active', Boolean(isDrifting));
    this.badgeAir?.classList.toggle('active', Boolean(isAirborne));
    this.badgeCurrent?.classList.toggle('active', Boolean(inCurrent));
  }
}
