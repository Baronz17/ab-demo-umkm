(function () {
  'use strict';

  var STORAGE_KEY = 'ab_demo_theme_v1';

  var PRESETS = [
    {
      id: 'biru',
      name: 'Biru Modern',
      light: { accent: '#0052CC', hover: '#0747A6', soft: '#E9F2FF', ink: '#FFFFFF', text: '#0052CC' },
      dark:  { accent: '#60A5FA', hover: '#93C5FD', soft: '#172554', ink: '#141413', text: '#60A5FA' }
    },
    {
      id: 'terakota',
      name: 'Terakota Nusantara',
      light: { accent: '#B84323', hover: '#98351A', soft: '#FDF2EE', ink: '#FFFFFF', text: '#B84323' },
      dark:  { accent: '#EE8667', hover: '#F39D83', soft: '#351F19', ink: '#141413', text: '#EE8667' }
    },
    {
      id: 'zamrud',
      name: 'Zamrud Organik',
      light: { accent: '#166534', hover: '#115029', soft: '#ECFDF5', ink: '#FFFFFF', text: '#166534' },
      dark:  { accent: '#4ADE80', hover: '#6EE79A', soft: '#152E20', ink: '#141413', text: '#4ADE80' }
    },
    {
      id: 'espresso',
      name: 'Kopi Espresso',
      light: { accent: '#733D20', hover: '#582D16', soft: '#FBF3EC', ink: '#FFFFFF', text: '#733D20' },
      dark:  { accent: '#E0A46D', hover: '#EBB889', soft: '#302218', ink: '#141413', text: '#E0A46D' }
    },
    {
      id: 'sambal',
      name: 'Merah Sambal',
      light: { accent: '#B91C1C', hover: '#991B1B', soft: '#FEF2F2', ink: '#FFFFFF', text: '#B91C1C' },
      dark:  { accent: '#F87171', hover: '#FCA5A5', soft: '#361C1C', ink: '#141413', text: '#F87171' }
    },
    {
      id: 'teal',
      name: 'Teal Segar',
      light: { accent: '#0F6674', hover: '#0B4F5A', soft: '#ECFAFC', ink: '#FFFFFF', text: '#0F6674' },
      dark:  { accent: '#2DD4BF', hover: '#5EEAD4', soft: '#132E2D', ink: '#141413', text: '#2DD4BF' }
    }
  ];

  var LEGACY_INDIGO = {
    id: 'indigo',
    name: 'Indigo Modern',
    light: { accent: '#3B4CCA', hover: '#2E3CA8', soft: '#EEF0FD', ink: '#FFFFFF', text: '#3B4CCA' },
    dark:  { accent: '#93A0FA', hover: '#ADB7FC', soft: '#1E213C', ink: '#141413', text: '#93A0FA' }
  };

  var WARM_SURFACES = {
    light: {
      bg: '#FAF7F2',
      surface: '#FFFFFF',
      surfaceAlt: '#F2ECE2',
      text: '#1C1917',
      textMuted: '#57534E',
      border: '#E5DDD0',
      focus: '#1C1917'
    },
    dark: {
      bg: '#161514',
      surface: '#22201E',
      surfaceAlt: '#2D2A27',
      text: '#F5F4F0',
      textMuted: '#B8B2A9',
      border: '#3B3733',
      focus: '#F5F4F0'
    }
  };

  var COOL_SURFACES = {
    light: {
      bg: '#F4F5F7',
      surface: '#FFFFFF',
      surfaceAlt: '#EBECF0',
      text: '#091E42',
      textMuted: '#42526E',
      border: '#DFE1E6',
      focus: '#091E42'
    },
    dark: {
      bg: '#0F172A',
      surface: '#172033',
      surfaceAlt: '#23304A',
      text: '#F8FAFC',
      textMuted: '#CBD5E1',
      border: '#334155',
      focus: '#F8FAFC'
    }
  };

  function getActiveSurfaces() {
    var style = document.documentElement.getAttribute('data-surface-style');
    return style === 'cool' ? COOL_SURFACES : WARM_SURFACES;
  }

  function normalizeHex(val) {
    if (!val) return null;
    var clean = String(val).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return '#' + clean.toUpperCase();
  }

  function hexToRgb(hex) {
    var clean = hex.replace('#', '');
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    var clamp = function (v) { return Math.max(0, Math.min(255, Math.round(v))); };
    return '#' + [clamp(r), clamp(g), clamp(b)].map(function (v) {
      return v.toString(16).padStart(2, '0').toUpperCase();
    }).join('');
  }

  function luminance(hex) {
    var rgb = hexToRgb(hex);
    var lin = [rgb.r, rgb.g, rgb.b].map(function (c) {
      var s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function contrastRatio(hexA, hexB) {
    var la = luminance(hexA);
    var lb = luminance(hexB);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function mixHex(hexA, hexB, weightA) {
    var a = hexToRgb(hexA);
    var b = hexToRgb(hexB);
    var w = Math.max(0, Math.min(1, weightA));
    return rgbToHex(
      a.r * w + b.r * (1 - w),
      a.g * w + b.g * (1 - w),
      a.b * w + b.b * (1 - w)
    );
  }

  function ensureContrast(colorHex, bgHex, isDarkSurface) {
    if (contrastRatio(colorHex, bgHex) >= 4.6) return colorHex;
    var target = isDarkSurface ? '#FFFFFF' : '#141413';
    for (var i = 1; i <= 20; i++) {
      var mixed = mixHex(target, colorHex, i / 20);
      if (contrastRatio(mixed, bgHex) >= 4.6) {
        return mixed;
      }
    }
    return target;
  }

  function computeCustomTokens(rawHex, mode) {
    var hex = normalizeHex(rawHex) || '#0052CC';
    var isDark = mode === 'dark';
    var activeSurfaces = getActiveSurfaces();
    var surfaceBg = isDark ? activeSurfaces.dark.surface : activeSurfaces.light.surface;
    var pageBg = isDark ? activeSurfaces.dark.bg : activeSurfaces.light.bg;

    var crWhite = contrastRatio('#FFFFFF', hex);
    var crInk = contrastRatio('#141413', hex);
    var ink = crWhite >= crInk ? '#FFFFFF' : '#141413';

    var hover = isDark ? mixHex('#FFFFFF', hex, 0.16) : mixHex('#000000', hex, 0.18);
    var soft = isDark ? mixHex(hex, surfaceBg, 0.22) : mixHex(hex, '#FFFFFF', 0.12);
    var textOnSurface = ensureContrast(hex, surfaceBg, isDark);
    var textOnBg = ensureContrast(textOnSurface, pageBg, isDark);

    return {
      accent: hex,
      hover: hover,
      soft: soft,
      ink: ink,
      text: textOnBg
    };
  }

  var state = {
    defaultPreset: document.documentElement.getAttribute('data-default-theme') || 'terakota',
    preset: 'terakota',
    customHex: null,
    mode: 'light'
  };

  function getPreset(id) {
    if (id === 'indigo') return LEGACY_INDIGO;
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id === id) return PRESETS[i];
    }
    return null;
  }

  function resolveInitialState() {
    state.preset = getPreset(state.defaultPreset) ? state.defaultPreset : 'terakota';

    try {
      var savedRaw = window.sessionStorage.getItem(STORAGE_KEY);
      if (savedRaw) {
        var saved = JSON.parse(savedRaw);
        if (saved && (saved.mode === 'light' || saved.mode === 'dark')) {
          state.mode = saved.mode;
        }
        if (saved && saved.customHex && normalizeHex(saved.customHex)) {
          state.customHex = normalizeHex(saved.customHex);
          state.preset = 'custom';
        } else if (saved && saved.preset && getPreset(saved.preset)) {
          state.preset = saved.preset;
          state.customHex = null;
        }
      }
    } catch (err) {
      // Ignore storage failures safely
    }

    var params = new URLSearchParams(window.location.search);
    var temaParam = (params.get('tema') || '').trim();
    var modeParam = (params.get('mode') || '').trim().toLowerCase();

    if (modeParam === 'dark' || modeParam === 'light') {
      state.mode = modeParam;
    }

    if (temaParam) {
      var foundPreset = getPreset(temaParam.toLowerCase());
      if (foundPreset) {
        state.preset = foundPreset.id;
        state.customHex = null;
      } else {
        var hex = normalizeHex(temaParam);
        if (hex) {
          state.preset = 'custom';
          state.customHex = hex;
        }
      }
    }
  }

  function saveState() {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({
        preset: state.preset,
        customHex: state.customHex,
        mode: state.mode
      }));
    } catch (err) {
      // Ignore storage errors
    }
  }

  function applyTokens() {
    var root = document.documentElement;
    var activeSurfaces = getActiveSurfaces();
    var surface = activeSurfaces[state.mode] || activeSurfaces.light;
    var tokens;

    if (state.preset === 'custom' && state.customHex) {
      tokens = computeCustomTokens(state.customHex, state.mode);
    } else {
      var presetObj = getPreset(state.preset) || PRESETS[0];
      tokens = presetObj[state.mode] || presetObj.light;
    }

    var rgb = hexToRgb(tokens.accent);

    root.setAttribute('data-theme-mode', state.mode);
    root.setAttribute('data-theme-preset', state.preset);
    root.style.setProperty('--bg', surface.bg);
    root.style.setProperty('--surface', surface.surface);
    root.style.setProperty('--surface-alt', surface.surfaceAlt);
    root.style.setProperty('--text', surface.text);
    root.style.setProperty('--text-muted', surface.textMuted);
    root.style.setProperty('--border', surface.border);
    root.style.setProperty('--focus', surface.focus);

    root.style.setProperty('--accent', tokens.accent);
    root.style.setProperty('--accent-hover', tokens.hover);
    root.style.setProperty('--accent-soft', tokens.soft);
    root.style.setProperty('--accent-ink', tokens.ink);
    root.style.setProperty('--accent-text', tokens.text);
    root.style.setProperty('--accent-rgb', rgb.r + ', ' + rgb.g + ', ' + rgb.b);

    updateModalUI(tokens);
    updateTriggerDots(tokens);

    document.dispatchEvent(new CustomEvent('abthemechange', {
      detail: {
        preset: state.preset,
        color: tokens.accent,
        textAccent: tokens.text,
        mode: state.mode
      }
    }));
  }

  function updateTriggerDots(tokens) {
    var dots = document.querySelectorAll('[data-theme-swatch-dot]');
    dots.forEach(function (dot) {
      dot.style.backgroundColor = tokens.accent;
    });
    var labels = document.querySelectorAll('[data-theme-active-name]');
    var activeName = getActiveName();
    labels.forEach(function (el) {
      el.textContent = activeName;
    });
  }

  function getActiveName() {
    if (state.preset === 'custom' && state.customHex) {
      return 'Kustom ' + state.customHex;
    }
    var p = getPreset(state.preset);
    return p ? p.name : 'Terakota Nusantara';
  }

  // Modal UI state
  var modalEl = null;
  var lastFocused = null;

  function injectStyles() {
    if (document.getElementById('ab-theme-engine-css')) return;
    var style = document.createElement('style');
    style.id = 'ab-theme-engine-css';
    style.textContent = [
      '.ab-theme-backdrop{position:fixed;inset:0;background:rgba(20,20,19,0.58);backdrop-filter:blur(3px);z-index:1200;display:none;align-items:flex-end;justify-content:center;padding:12px;}',
      '.ab-theme-backdrop.open{display:flex;}',
      '@media(min-width:640px){.ab-theme-backdrop{align-items:center;padding:24px;}}',
      '.ab-theme-dialog{width:100%;max-width:440px;background:var(--surface,#fff);color:var(--text,#1C1917);border:1px solid var(--border,#E5DDD0);border-radius:20px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,0.28);max-height:90dvh;overflow-y:auto;font-family:inherit;}',
      '.ab-theme-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;}',
      '.ab-theme-title{margin:0;font-size:1.08rem;font-weight:700;line-height:1.3;}',
      '.ab-theme-sub{margin:3px 0 0;font-size:0.84rem;color:var(--text-muted,#57534E);}',
      '.ab-theme-close{min-width:44px;min-height:44px;border:1px solid var(--border,#E5DDD0);border-radius:10px;background:var(--surface-alt,#F2ECE2);color:var(--text,#1C1917);font-weight:700;font-size:0.9rem;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}',
      '.ab-theme-close:hover{opacity:0.88;}',
      '.ab-theme-section{margin-top:16px;}',
      '.ab-theme-label{display:block;font-size:0.8125rem;font-weight:700;margin-bottom:8px;color:var(--text,#1C1917);}',
      '.ab-theme-swatches{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
      '.ab-swatch-btn{min-height:44px;padding:8px 10px;border:1px solid var(--border,#E5DDD0);border-radius:12px;background:var(--bg,#FAF7F2);color:var(--text,#1C1917);display:flex;align-items:center;gap:9px;font-family:inherit;font-size:0.82rem;font-weight:600;text-align:left;cursor:pointer;transition:border-color 0.15s ease,transform 0.1s ease;}',
      '.ab-swatch-btn:hover{border-color:var(--accent,#B84323);}',
      '.ab-swatch-btn:active{transform:scale(0.98);}',
      '.ab-swatch-btn[aria-pressed="true"]{border-color:var(--accent,#B84323);box-shadow:0 0 0 2px var(--accent,#B84323);background:var(--accent-soft,#FDF2EE);}',
      '.ab-swatch-dot{width:20px;height:20px;border-radius:999px;flex-shrink:0;border:1px solid rgba(0,0,0,0.16);}',
      '.ab-custom-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border,#E5DDD0);border-radius:12px;background:var(--bg,#FAF7F2);}',
      '.ab-color-picker{width:46px;height:44px;padding:2px;border:1px solid var(--border,#E5DDD0);border-radius:10px;background:var(--surface,#fff);cursor:pointer;flex-shrink:0;}',
      '.ab-custom-meta{flex:1;min-width:0;}',
      '.ab-custom-hex{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:0.85rem;font-weight:700;display:block;}',
      '.ab-custom-note{font-size:0.76rem;color:var(--text-muted,#57534E);display:block;margin-top:2px;}',
      '.ab-mode-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}',
      '.ab-mode-btn{min-height:44px;padding:8px 12px;border:1px solid var(--border,#E5DDD0);border-radius:12px;background:var(--bg,#FAF7F2);color:var(--text,#1C1917);font-family:inherit;font-size:0.85rem;font-weight:600;cursor:pointer;}',
      '.ab-mode-btn[aria-pressed="true"]{background:var(--accent,#B84323);border-color:var(--accent,#B84323);color:var(--accent-ink,#fff);}',
      '.ab-theme-footer{margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:14px;border-top:1px solid var(--border,#E5DDD0);}',
      '.ab-theme-reset{min-height:44px;padding:8px 14px;border:1px solid var(--border,#E5DDD0);border-radius:10px;background:var(--surface,#fff);color:var(--text,#1C1917);font-family:inherit;font-size:0.84rem;font-weight:600;cursor:pointer;}',
      '.ab-theme-reset:hover{background:var(--surface-alt,#F2ECE2);}',
      '.ab-theme-done{min-height:44px;padding:8px 18px;border:none;border-radius:10px;background:var(--accent,#B84323);color:var(--accent-ink,#fff);font-family:inherit;font-size:0.875rem;font-weight:700;cursor:pointer;}',
      '.ab-theme-done:hover{background:var(--accent-hover,#98351A);}'
    ].join('');
    document.head.appendChild(style);
  }

  function buildModal() {
    if (modalEl) return modalEl;
    injectStyles();

    var backdrop = document.createElement('div');
    backdrop.id = 'ab-theme-modal';
    backdrop.className = 'ab-theme-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'ab-theme-modal-title');

    var swatchHtml = PRESETS.map(function (p) {
      return (
        '<button type="button" class="ab-swatch-btn" data-preset-pick="' + p.id + '" aria-pressed="false">' +
          '<span class="ab-swatch-dot" data-preset-dot="' + p.id + '" style="background:' + p.light.accent + ';"></span>' +
          '<span>' + p.name + '</span>' +
        '</button>'
      );
    }).join('');

    backdrop.innerHTML =
      '<div class="ab-theme-dialog">' +
        '<div class="ab-theme-head">' +
          '<div>' +
            '<h2 id="ab-theme-modal-title" class="ab-theme-title">Sesuaikan Warna &amp; Tema Usaha</h2>' +
            '<p class="ab-theme-sub">Coba cocokkan tampilan demo ini dengan warna identitas usaha Anda.</p>' +
          '</div>' +
          '<button type="button" class="ab-theme-close" id="ab-theme-close-x" aria-label="Tutup pengaturan tema">Tutup</button>' +
        '</div>' +

        '<div class="ab-theme-section">' +
          '<span class="ab-theme-label">Pilihan Palet Siap Pakai</span>' +
          '<div class="ab-theme-swatches">' + swatchHtml + '</div>' +
        '</div>' +

        '<div class="ab-theme-section">' +
          '<label for="ab-custom-color-input" class="ab-theme-label">Atau Pilih Warna Bebas</label>' +
          '<div class="ab-custom-row">' +
            '<input id="ab-custom-color-input" class="ab-color-picker" type="color" value="#B84323">' +
            '<div class="ab-custom-meta">' +
              '<span id="ab-custom-hex-label" class="ab-custom-hex">#B84323</span>' +
              '<span class="ab-custom-note">Kontras teks tombol dan harga disesuaikan otomatis agar tetap jelas dibaca.</span>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="ab-theme-section">' +
          '<span class="ab-theme-label">Mode Tampilan</span>' +
          '<div class="ab-mode-row">' +
            '<button type="button" class="ab-mode-btn" data-mode-pick="light" aria-pressed="true">Terang</button>' +
            '<button type="button" class="ab-mode-btn" data-mode-pick="dark" aria-pressed="false">Gelap</button>' +
          '</div>' +
        '</div>' +

        '<div class="ab-theme-footer">' +
          '<button type="button" id="ab-theme-reset-btn" class="ab-theme-reset">Reset Awal</button>' +
          '<button type="button" id="ab-theme-done-btn" class="ab-theme-done">Selesai</button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(backdrop);
    modalEl = backdrop;

    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop) closeModal();
    });

    document.getElementById('ab-theme-close-x').addEventListener('click', closeModal);
    document.getElementById('ab-theme-done-btn').addEventListener('click', closeModal);

    backdrop.querySelectorAll('[data-preset-pick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyPreset(btn.getAttribute('data-preset-pick'));
      });
    });

    var colorInput = document.getElementById('ab-custom-color-input');
    colorInput.addEventListener('input', function () {
      applyCustomColor(colorInput.value);
    });

    backdrop.querySelectorAll('[data-mode-pick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSurfaceMode(btn.getAttribute('data-mode-pick'));
      });
    });

    document.getElementById('ab-theme-reset-btn').addEventListener('click', function () {
      resetTheme();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modalEl && modalEl.classList.contains('open')) {
        closeModal();
      }
    });

    return modalEl;
  }

  function updateModalUI(tokens) {
    if (!modalEl) return;

    modalEl.querySelectorAll('[data-preset-pick]').forEach(function (btn) {
      var id = btn.getAttribute('data-preset-pick');
      var presetObj = getPreset(id);
      var dot = btn.querySelector('[data-preset-dot]');
      if (presetObj && dot) {
        dot.style.backgroundColor = (presetObj[state.mode] || presetObj.light).accent;
      }
      btn.setAttribute('aria-pressed', state.preset === id ? 'true' : 'false');
    });

    modalEl.querySelectorAll('[data-mode-pick]').forEach(function (btn) {
      var m = btn.getAttribute('data-mode-pick');
      btn.setAttribute('aria-pressed', state.mode === m ? 'true' : 'false');
    });

    var colorInput = document.getElementById('ab-custom-color-input');
    var hexLabel = document.getElementById('ab-custom-hex-label');
    if (colorInput && hexLabel && tokens) {
      colorInput.value = tokens.accent;
      hexLabel.textContent = tokens.accent + (state.preset === 'custom' ? ' (Kustom)' : ' (' + getActiveName() + ')');
    }
  }

  function openModal(triggerEl) {
    var modal = buildModal();
    lastFocused = triggerEl || document.activeElement;
    applyTokens();
    modal.classList.add('open');
    var closeBtn = document.getElementById('ab-theme-close-x');
    if (closeBtn) closeBtn.focus();
  }

  function closeModal() {
    if (!modalEl) return;
    modalEl.classList.remove('open');
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
  }

  function applyPreset(presetId) {
    var found = getPreset(presetId);
    if (!found) return;
    state.preset = found.id;
    state.customHex = null;
    saveState();
    applyTokens();
  }

  function applyCustomColor(hex) {
    var clean = normalizeHex(hex);
    if (!clean) return;
    state.preset = 'custom';
    state.customHex = clean;
    saveState();
    applyTokens();
  }

  function setSurfaceMode(mode) {
    if (mode !== 'light' && mode !== 'dark') return;
    state.mode = mode;
    saveState();
    applyTokens();
  }

  function resetTheme() {
    state.preset = getPreset(state.defaultPreset) ? state.defaultPreset : 'terakota';
    state.customHex = null;
    state.mode = 'light';
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch (err) {
      // Ignore storage error
    }
    applyTokens();
  }

  function bindTriggers() {
    document.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-open-theme]');
      if (!trigger) return;
      e.preventDefault();
      openModal(trigger);
    });
  }

  resolveInitialState();

  function init() {
    applyTokens();
    bindTriggers();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.ABTheme = {
    PRESETS: PRESETS,
    applyPreset: applyPreset,
    applyCustomColor: applyCustomColor,
    setSurfaceMode: setSurfaceMode,
    resetTheme: resetTheme,
    openModal: openModal,
    closeModal: closeModal,
    getState: function () {
      return { preset: state.preset, customHex: state.customHex, mode: state.mode, name: getActiveName() };
    }
  };
})();
