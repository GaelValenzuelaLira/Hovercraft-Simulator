/**
 * I18n.js
 * Gestor de internacionalización (Español / Inglés) con detección automática del idioma del sistema.
 *
 * - Idiomas disponibles exclusivamente: 'es' y 'en'.
 * - Detecta el idioma preferido de la PC / navegador entre español e inglés al iniciar.
 * - Permite alternar en tiempo real y recuerda la selección manual en localStorage.
 */

const LANG_STORAGE_KEY = 'aero_hovercraft_lang_v1';
const SUPPORTED_LANGS = ['es', 'en'];

const TRANSLATIONS = {
  es: {
    locale: 'es-ES',
    pageTitle: 'Simulador de aerodeslizador',
    standbyTitle: 'Simulador de aerodeslizador',
    playButton: 'Play',

    scoreLabel: 'Puntos',
    recordLabel: 'Récord',
    integrityLabel: 'Integridad',

    gamepadConnected: 'Mando Xbox',
    gamepadDisconnected: 'Desconectado',
    gamepadTitle: 'Estado del mando de Xbox',

    camera3D: 'Vista 3D',
    cameraTopDown: 'Cenital',
    cameraTitle: 'Cambiar cámara (V o botón Y)',

    muteTitle: 'Silenciar / Activar audio (M)',
    muteAria: 'Silenciar o activar audio',
    langAria: 'Selector de idioma',

    badgeTurbo: 'TURBO',
    badgeDrift: 'DERRAPE',
    badgeAir: 'SALTO',
    badgeCurrent: 'CORRIENTE',

    toastTarget: '+{pts} pts',
    toastAerialRing: 'Aro aéreo +{pts}',
    toastRampLaunch: 'Salto Turbo',
    toastEngineDamaged: 'Motor averiado',
    toastCriticalDamage: 'Daño crítico',

    gameoverEyebrowTimeout: 'Sesión Finalizada',
    gameoverTitleTimeout: 'Tiempo Agotado',
    gameoverEyebrowDamage: 'Daño Crítico',
    gameoverTitleDamage: 'Aerodeslizador Dañado',
    gameoverReasonDamage: 'El aerodeslizador sufrió demasiado daño tras los impactos y quedó fuera de servicio.',
    newRecord: 'Nuevo Récord',
    finalScore: 'Puntaje Final',
    highScore: 'Récord Máximo',
    statDistance: 'Distancia',
    statTopSpeed: 'Vel. Máxima',
    statTargets: 'Objetivos',
    restartButton: 'Reiniciar Partida'
  },
  en: {
    locale: 'en-US',
    pageTitle: 'Hovercraft Simulator',
    standbyTitle: 'Hovercraft Simulator',
    playButton: 'Play',

    scoreLabel: 'Score',
    recordLabel: 'Best',
    integrityLabel: 'Integrity',

    gamepadConnected: 'Xbox Pad',
    gamepadDisconnected: 'Disconnected',
    gamepadTitle: 'Xbox controller status',

    camera3D: '3D View',
    cameraTopDown: 'Top-Down',
    cameraTitle: 'Switch camera (V or Y button)',

    muteTitle: 'Mute / Unmute audio (M)',
    muteAria: 'Mute or unmute audio',
    langAria: 'Language selector',

    badgeTurbo: 'TURBO',
    badgeDrift: 'DRIFT',
    badgeAir: 'AIR',
    badgeCurrent: 'CURRENT',

    toastTarget: '+{pts} pts',
    toastAerialRing: 'Aerial Ring +{pts}',
    toastRampLaunch: 'Turbo Jump',
    toastEngineDamaged: 'Engine Damaged',
    toastCriticalDamage: 'Critical Damage',

    gameoverEyebrowTimeout: 'Session Complete',
    gameoverTitleTimeout: "Time's Up",
    gameoverEyebrowDamage: 'Critical Damage',
    gameoverTitleDamage: 'Hovercraft Damaged',
    gameoverReasonDamage: 'The hovercraft sustained too much impact damage and is out of service.',
    newRecord: 'New Record',
    finalScore: 'Final Score',
    highScore: 'High Score',
    statDistance: 'Distance',
    statTopSpeed: 'Top Speed',
    statTargets: 'Targets',
    restartButton: 'Play Again'
  }
};

/**
 * Detecta automáticamente el idioma del sistema/navegador entre 'es' y 'en'.
 */
export function detectSystemLanguage() {
  const candidates = [];

  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) {
      candidates.push(navigator.language);
    }
  }

  try {
    const intlLocale = Intl.DateTimeFormat().resolvedOptions().locale;
    if (intlLocale) candidates.push(intlLocale);
  } catch {
    // Ignorar si Intl no está disponible
  }

  for (let i = 0; i < candidates.length; i++) {
    const code = String(candidates[i] || '').toLowerCase().trim();
    if (code.startsWith('es')) return 'es';
    if (code.startsWith('en')) return 'en';
  }

  // Respaldo internacional por defecto si el sistema está en otro idioma distinto a ES/EN
  return 'en';
}

export class I18n {
  constructor() {
    this._listeners = new Set();
    this.lang = this._loadSavedLanguage() || detectSystemLanguage();
    this._applyDocumentLang();
  }

  _loadSavedLanguage() {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved && SUPPORTED_LANGS.includes(saved)) {
        return saved;
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return null;
  }

  _saveLanguage(lang) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  _applyDocumentLang() {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.lang;
      document.title = this.t('pageTitle');
    }
  }

  getLanguage() {
    return this.lang;
  }

  getLocale() {
    return TRANSLATIONS[this.lang].locale;
  }

  setLanguage(lang) {
    if (!SUPPORTED_LANGS.includes(lang) || lang === this.lang) return;
    this.lang = lang;
    this._saveLanguage(lang);
    this._applyDocumentLang();

    for (const cb of this._listeners) {
      cb(this.lang);
    }
  }

  onChange(callback) {
    this._listeners.add(callback);
    return () => this._listeners.delete(callback);
  }

  t(key, params = null) {
    const table = TRANSLATIONS[this.lang] || TRANSLATIONS.en;
    let text = table[key] ?? TRANSLATIONS.en[key] ?? key;

    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  }

  formatNumber(value) {
    return Math.floor(value).toLocaleString(this.getLocale());
  }
}
