import {
  getTrackedUrlCount,
  wipeSessionMemory,
} from './core/memory-manager.js';
import { initThemeToggle } from './core/theme.js';
import { initDialogSupport, initTabGroup, showToast } from './core/ui.js';
import { initEditorTool } from './tools/editor.js';
import { initUniversalConverter } from './tools/converter.js';
import { initPassportStudio } from './tools/passport.js';
import { initBatchTool } from './tools/batch.js';
import { initCollageTool } from './tools/collage.js';
import { initPdfTools } from './tools/pdf-tools.js';

document.addEventListener('DOMContentLoaded', () => {
  initThemeToggle(document.getElementById('theme-toggle-btn'));
  initDialogSupport();

  const mainTablist = document.querySelector('.tool-nav .tablist');
  initTabGroup(
    mainTablist,
    '.tab-btn',
    (tab) => document.getElementById(tab.getAttribute('aria-controls'))
  );

  initEditorTool();
  initUniversalConverter();
  initPassportStudio();
  initBatchTool();
  initCollageTool();
  initPdfTools();

  const privacyBtn = document.getElementById('privacy-info-btn');
  const privacyDialog = document.getElementById('privacy-dialog');
  const trackedCountEl = document.getElementById('tracked-urls-count');
  const dialogWipeBtn = document.getElementById('dialog-wipe-btn');
  const endSessionBtn = document.getElementById('end-session-btn');

  privacyBtn?.addEventListener('click', () => {
    if (trackedCountEl) {
      trackedCountEl.textContent = String(getTrackedUrlCount());
    }
    privacyDialog?.showModal();
  });

  function performSessionWipe() {
    wipeSessionMemory();
    if (trackedCountEl) trackedCountEl.textContent = '0';
    showToast('Session ended: all uploaded files & temporary buffers wiped from memory.', 'success', 4000);
  }

  endSessionBtn?.addEventListener('click', performSessionWipe);
  dialogWipeBtn?.addEventListener('click', () => {
    performSessionWipe();
    privacyDialog?.close();
  });

  // Automatically purge all temporary blob URLs & buffers when leaving or closing tab
  window.addEventListener('pagehide', wipeSessionMemory);
  window.addEventListener('beforeunload', wipeSessionMemory);
});
