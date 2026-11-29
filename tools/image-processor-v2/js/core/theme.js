/**
 * Two-state Color Scheme Toggle synchronized with <meta name="color-scheme">
 * and system prefers-color-scheme, with cross-tab storage sync.
 */

const STORAGE_KEY = 'pixelvault-color-scheme';

export function initThemeToggle(buttonEl) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function getSystemScheme() {
    return darkQuery.matches ? 'dark' : 'light';
  }

  function getStoredScheme() {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      return val === 'light' || val === 'dark' ? val : null;
    } catch (_) {
      return null;
    }
  }

  function applyMeta() {
    const stored = getStoredScheme();
    if (meta) {
      meta.content = stored ?? 'light dark';
    }
  }

  buttonEl?.addEventListener('click', () => {
    const system = getSystemScheme();
    const currentRendered = getStoredScheme() ?? system;
    const target = currentRendered === 'dark' ? 'light' : 'dark';

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
      }
    } catch (_) {}

    if (meta) {
      meta.content = target === system ? 'light dark' : target;
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      applyMeta();
    }
  });

  darkQuery.addEventListener('change', () => {
    applyMeta();
  });

  applyMeta();
}
