/**
 * UI Helpers: Animated entry/exit with discrete display detection,
 * accessible ARIA tabs, native <dialog> fallbacks, and toast announcer.
 */

let supportsDisplayTransition;

export function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    supportsDisplayTransition = false;
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

export function showElement(el) {
  if (!el) return;
  el.removeAttribute('data-closing');
  el.hidden = false;
}

export async function hideElement(el) {
  if (!el || el.hidden) return;
  if (canTransitionDisplay()) {
    el.hidden = true;
  } else {
    el.setAttribute('data-closing', '');
  }

  const animations = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
  if (animations.length > 0) {
    await Promise.race([
      Promise.allSettled(animations.map((a) => a.finished)),
      new Promise((r) => setTimeout(r, 450)),
    ]);
  }

  if (el.hasAttribute('data-closing')) {
    el.removeAttribute('data-closing');
    el.hidden = true;
  }
}

/** Accessible keyboard-navigable tab controller. */
export function initTabGroup(containerEl, tabSelector, getPanelForTab, onSwitch) {
  const tabs = Array.from(containerEl.querySelectorAll(tabSelector));
  if (tabs.length === 0) return;

  function activateTab(nextTab, moveFocus = false) {
    for (const tab of tabs) {
      const active = tab === nextTab;
      tab.setAttribute('aria-selected', String(active));
      if (tab.getAttribute('role') === 'tab') {
        tab.tabIndex = active ? 0 : -1;
      }
      const panel = getPanelForTab(tab);
      if (panel) {
        if (active) {
          showElement(panel);
        } else {
          panel.removeAttribute('data-closing');
          panel.hidden = true;
        }
      }
    }
    if (moveFocus) nextTab.focus();
    if (typeof onSwitch === 'function') onSwitch(nextTab);
  }

  containerEl.addEventListener('click', (e) => {
    const tab = e.target.closest(tabSelector);
    if (tab && tabs.includes(tab)) {
      activateTab(tab, false);
    }
  });

  containerEl.addEventListener('keydown', (e) => {
    const current = e.target.closest(tabSelector);
    const idx = tabs.indexOf(current);
    if (idx === -1) return;

    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      activateTab(tabs[nextIdx], true);
    }
  });
}

/** Progressive-enhancement fallbacks for <dialog closedby="any"> and close buttons. */
export function initDialogSupport() {
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-dialog]');
    if (closeBtn) {
      const dialog = document.getElementById(closeBtn.dataset.closeDialog);
      dialog?.close();
    }
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }
}

/** Show a polite toast notification and clean up after timeout. */
export function showToast(message, type = 'info', durationMs = 3400) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.type = type;
  toast.textContent = message;
  region.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.translate = '0 8px';
    setTimeout(() => toast.remove(), 260);
  }, durationMs);
}
