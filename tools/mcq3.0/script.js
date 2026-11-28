(() => {
  'use strict';

  // ==================== CONSTANTS & STORAGE KEYS ====================
  const STORAGE_KEYS = {
    SCHEME: 'mcq_color_scheme',
    PREFS: 'mcq_user_prefs',
    SESSIONS: 'mcq_saved_sessions',
    HISTORY: 'mcq_subject_history',
  };

  const RING_RADIUS = 78;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const CHUNK_SIZE = 50;

  // ==================== APPLICATION STATE ====================
  let subjectsData = {};
  let pendingSubject = '';
  let autoAdvanceTimer = null;
  let activeViewTransition = null;

  const state = {
    subject: '',
    mode: 'practice', // 'practice' | 'exam'
    timeLimitSec: 0, // 0 = untimed
    elapsedSec: 0,
    timerInterval: null,
    lastTickMs: null,
    questions: [], // { question, options, answer, origIndex }
    states: [], // { answered, selectedOption, isCorrect }
    flagged: new Set(),
    currentIndex: 0,
    reviewMode: false,
    trayFilter: 'all', // 'all' | 'unanswered' | 'answered' | 'flagged'
    traySearch: '',
    trayRange: 'all', // 'all' | '0-50' etc.
    reviewFilter: 'all', // 'all' | 'incorrect' | 'flagged' | 'unanswered'
  };

  let prefs = {
    showTimer: true,
    autoAdvance: false,
  };

  // ==================== DOM CACHE ====================
  const el = {
    liveAnnouncer: document.getElementById('live-announcer'),
    brandHomeBtn: document.getElementById('brand-home-btn'),
    navSubjectsBtn: document.getElementById('nav-subjects-btn'),
    openShortcutsBtn: document.getElementById('open-shortcuts-btn'),
    openSettingsBtn: document.getElementById('open-settings-btn'),

    subjectSection: document.getElementById('subject-section'),
    quizSection: document.getElementById('quiz-section'),
    subjectSearch: document.getElementById('subject-search'),
    subjectsContainer: document.getElementById('subjects-container'),
    subjectsError: document.getElementById('subjects-error'),
    retryLoadBtn: document.getElementById('retry-load-btn'),
    totalBankSubjects: document.getElementById('total-bank-subjects'),
    totalBankQuestions: document.getElementById('total-bank-questions'),
    totalBankMastered: document.getElementById('total-bank-mastered'),

    activeModeBadge: document.getElementById('active-mode-badge'),
    reviewModeBadge: document.getElementById('review-mode-badge'),
    subjectTitle: document.getElementById('subject-title'),
    timerPill: document.getElementById('timer-pill'),
    timerText: document.getElementById('timer'),
    openTrayBtn: document.getElementById('open-tray-btn'),
    mobileTrayCounter: document.getElementById('mobile-tray-counter'),
    finishTopBtn: document.getElementById('finish-top-btn'),

    progressLabel: document.getElementById('progress-label'),
    progressAnsweredLabel: document.getElementById('progress-answered-label'),
    progressTrack: document.getElementById('progress-track'),
    progressBar: document.getElementById('progress-bar'),

    reviewFilterBar: document.getElementById('review-filter-bar'),
    questionCard: document.getElementById('question-card'),
    questionStage: document.getElementById('question-stage'),
    currentQuestionNumber: document.getElementById('current-question-number'),
    questionStatusTag: document.getElementById('question-status-tag'),
    flagBtn: document.getElementById('flag-btn'),
    flagBtnText: document.getElementById('flag-btn-text'),
    questionText: document.getElementById('question-text'),
    optionsBox: document.getElementById('options'),
    answerFeedback: document.getElementById('answer-feedback'),
    answerFeedbackIcon: document.getElementById('answer-feedback-icon'),
    answerFeedbackText: document.getElementById('answer-feedback-text'),

    prevBtn: document.getElementById('prev-btn'),
    nextUnansweredBtn: document.getElementById('next-unanswered-btn'),
    nextBtn: document.getElementById('next-btn'),
    finishBtn: document.getElementById('finish-btn'),
    clearAnswerBtn: document.getElementById('clear-answer-btn'),
    resetBtn: document.getElementById('reset-btn'),
    quickStrip: document.getElementById('quick-strip'),

    accuracyBadge: document.getElementById('accuracy-badge'),
    attemptedCount: document.getElementById('attempted-count'),
    remainingCount: document.getElementById('remaining-count'),
    correctCount: document.getElementById('correct-count'),
    incorrectCount: document.getElementById('incorrect-count'),
    statBoxCorrect: document.getElementById('stat-box-correct'),
    statBoxIncorrect: document.getElementById('stat-box-incorrect'),

    desktopTrayHost: document.getElementById('desktop-tray-host'),
    mobileTrayHost: document.getElementById('mobile-tray-host'),
    trayContent: document.getElementById('tray-content'),
    flaggedCountBadge: document.getElementById('flagged-count-badge'),
    traySearch: document.getElementById('tray-search'),
    jumpForm: document.getElementById('jump-form'),
    jumpInput: document.getElementById('jump-input'),
    trayFilters: document.getElementById('tray-filters'),
    countAll: document.getElementById('count-all'),
    countOpen: document.getElementById('count-open'),
    countAnswered: document.getElementById('count-answered'),
    countFlagged: document.getElementById('count-flagged'),
    rangePills: document.getElementById('range-pills'),
    questionList: document.getElementById('question-list'),
    trayEmptyMsg: document.getElementById('tray-empty-msg'),

    sessionDialog: document.getElementById('session-dialog'),
    sessionDialogTitle: document.getElementById('session-dialog-title'),
    sessionForm: document.getElementById('session-form'),
    sessionCount: document.getElementById('session-count'),
    examTimerGroup: document.getElementById('exam-timer-group'),
    examMinutes: document.getElementById('exam-minutes'),
    customRangeRow: document.getElementById('custom-range-row'),
    rangeStart: document.getElementById('range-start'),
    rangeEnd: document.getElementById('range-end'),
    shuffleQuestions: document.getElementById('shuffle-questions'),
    shuffleOptions: document.getElementById('shuffle-options'),

    trayDialog: document.getElementById('tray-dialog'),

    resultsDialog: document.getElementById('results-dialog'),
    resultsModeLabel: document.getElementById('results-mode-label'),
    scoreCircle: document.getElementById('score-circle'),
    scorePercentage: document.getElementById('score-percentage'),
    resultsVerdict: document.getElementById('results-verdict'),
    totalQuestions: document.getElementById('total-questions'),
    resultAttempted: document.getElementById('result-attempted'),
    resultCorrect: document.getElementById('result-correct'),
    resultIncorrect: document.getElementById('result-incorrect'),
    resultFlagged: document.getElementById('result-flagged'),
    resultTime: document.getElementById('result-time'),
    reviewAnswersBtn: document.getElementById('review-answers'),
    retryWeakBtn: document.getElementById('retry-weak-btn'),
    exportResultsBtn: document.getElementById('export-results-btn'),
    restartQuizBtn: document.getElementById('restart-quiz'),
    backToSubjectsBtn: document.getElementById('back-to-subjects'),

    confirmDialog: document.getElementById('confirm-dialog'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmMessage: document.getElementById('confirm-message'),
    confirmCancelBtn: document.getElementById('confirm-cancel-btn'),
    confirmOkBtn: document.getElementById('confirm-ok-btn'),

    settingsDialog: document.getElementById('settings-dialog'),
    systemThemeHint: document.getElementById('system-theme-hint'),
    prefShowTimer: document.getElementById('pref-show-timer'),
    prefAutoAdvance: document.getElementById('pref-auto-advance'),
    clearAllStorageBtn: document.getElementById('clear-all-storage-btn'),

    shortcutsDialog: document.getElementById('shortcuts-dialog'),
  };

  // ==================== UTILITIES ====================
  function announce(message) {
    if (!el.liveAnnouncer) return;
    el.liveAnnouncer.textContent = '';
    requestAnimationFrame(() => {
      el.liveAnnouncer.textContent = message;
    });
  }

  function normalizeText(value) {
    return String(value ?? '').trim().toLowerCase();
  }

  function isAnswerMatch(selected, correct) {
    if (selected === correct) return true;
    return normalizeText(selected) === normalizeText(correct);
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatDuration(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const rem = sec % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function getMonogram(subject) {
    const words = subject.trim().split(/\s+/).filter((w) => w.length > 2 || wordsCount(subject) <= 2);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return subject.slice(0, 2).toUpperCase();
  }

  function wordsCount(str) {
    return str.trim().split(/\s+/).length;
  }

  function safeStorageGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // ==================== VIEW TRANSITIONS & DIALOG HELPERS ====================
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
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

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
  }

  async function closeDialogSmoothly(dialog) {
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit() && !dialog.hasAttribute('data-closing')) {
      dialog.setAttribute('data-closing', '');
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    if (dialog.open) {
      dialog.close();
    }
  }

  function openDialog(dialog) {
    if (!dialog || dialog.open) return;
    dialog.removeAttribute('data-closing');
    dialog.showModal();
  }

  function setupDialogs() {
    const allDialogs = document.querySelectorAll('dialog.app-dialog');
    const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype;

    allDialogs.forEach((dialog) => {
      // Intercept native Esc / cancel so exit animation runs cleanly across browsers
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeDialogSmoothly(dialog);
      });

      // Reset returnValue after synchronous close listeners read it
      dialog.addEventListener('close', () => {
        if (dialog === el.trayDialog && el.trayContent.parentElement !== el.desktopTrayHost) {
          el.desktopTrayHost.appendChild(el.trayContent);
        }
        queueMicrotask(() => {
          dialog.returnValue = '';
        });
      });

      // Fallback for browsers without <dialog closedby="any">
      if (!supportsClosedBy && dialog.getAttribute('closedby') === 'any') {
        const isOutside = (e) => {
          const r = dialog.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        dialog.addEventListener('pointerdown', (e) => {
          pressedOutside = isOutside(e);
        });
        dialog.addEventListener('pointerup', (e) => {
          if (pressedOutside && isOutside(e)) {
            closeDialogSmoothly(dialog);
          }
          pressedOutside = false;
        });
      }
    });

    // Close button bindings
    document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-close-dialog');
        const target = document.getElementById(targetId);
        if (target) closeDialogSmoothly(target);
      });
    });
  }

  function showConfirm({ title, message, confirmLabel = 'Confirm', confirmTone = 'red' }) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        el.confirmOkBtn.removeEventListener('click', onConfirm);
        el.confirmCancelBtn.removeEventListener('click', onCancel);
        el.confirmDialog.removeEventListener('close', onDialogClose);
        resolve(value);
      };

      const onConfirm = async () => {
        await closeDialogSmoothly(el.confirmDialog);
        finish(true);
      };

      const onCancel = async () => {
        await closeDialogSmoothly(el.confirmDialog);
        finish(false);
      };

      const onDialogClose = () => {
        finish(false);
      };

      el.confirmTitle.textContent = title;
      el.confirmMessage.textContent = message;
      el.confirmOkBtn.textContent = confirmLabel;
      el.confirmOkBtn.className = `btn ${confirmTone === 'green' ? 'btn-green' : confirmTone === 'blue' ? 'btn-blue' : 'btn-red'}`;

      el.confirmOkBtn.addEventListener('click', onConfirm);
      el.confirmCancelBtn.addEventListener('click', onCancel);
      el.confirmDialog.addEventListener('close', onDialogClose);
      openDialog(el.confirmDialog);
    });
  }

  function navigateWithTransition(updateDOM, direction = 'forward') {
    if (prefersReducedMotion() || !document.startViewTransition) {
      updateDOM();
      return;
    }
    if (activeViewTransition?.skipTransition) {
      activeViewTransition.skipTransition();
    }
    try {
      activeViewTransition = document.startViewTransition({
        update: updateDOM,
        types: [direction],
      });
      activeViewTransition.finished.finally(() => {
        activeViewTransition = null;
      });
    } catch {
      updateDOM();
    }
  }

  function animateQuestionStage(direction = 'forward') {
    if (!el.questionStage) return;
    if (prefersReducedMotion()) {
      el.questionStage.animate([{ opacity: 0.7 }, { opacity: 1 }], {
        duration: 120,
        easing: 'ease-out',
      });
      return;
    }
    const offset = direction === 'backward' ? -14 : 14;
    el.questionStage.animate(
      [
        { opacity: 0, transform: `translateX(${offset}px)` },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      {
        duration: 200,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );
  }

  // ==================== THEME & PREFERENCES ====================
  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function getStoredScheme() {
    try {
      const val = localStorage.getItem(STORAGE_KEYS.SCHEME);
      return val === 'light' || val === 'dark' ? val : 'system';
    } catch {
      return 'system';
    }
  }

  function applyColorScheme(choice) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (choice === 'light' || choice === 'dark') {
      meta.content = choice;
      try {
        localStorage.setItem(STORAGE_KEYS.SCHEME, choice);
      } catch {}
    } else {
      meta.content = 'light dark';
      try {
        localStorage.removeItem(STORAGE_KEYS.SCHEME);
      } catch {}
    }
    syncThemeUI();
  }

  function syncThemeUI() {
    const active = getStoredScheme();
    el.systemThemeHint.textContent = systemDarkQuery.matches ? 'Dark' : 'Light';
    document.querySelectorAll('.theme-opt').forEach((btn) => {
      const isSelected = btn.dataset.themeChoice === active;
      btn.setAttribute('aria-checked', String(isSelected));
    });
  }

  function loadPreferences() {
    const saved = safeStorageGet(STORAGE_KEYS.PREFS, null);
    if (saved) {
      prefs.showTimer = typeof saved.showTimer === 'boolean' ? saved.showTimer : true;
      prefs.autoAdvance = typeof saved.autoAdvance === 'boolean' ? saved.autoAdvance : false;
    }
    el.prefShowTimer.checked = prefs.showTimer;
    el.prefAutoAdvance.checked = prefs.autoAdvance;
    applyTimerVisibility();
    syncThemeUI();
  }

  function savePreferences() {
    safeStorageSet(STORAGE_KEYS.PREFS, prefs);
  }

  function applyTimerVisibility() {
    if (!el.timerPill) return;
    el.timerPill.hidden = !prefs.showTimer;
  }

  // ==================== DATA LOADING ====================
  const DATA_FILES = ['mcq.json', 'data_privacy_security_mcq.json'];

  async function loadQuizData() {
    el.subjectsError.hidden = true;
    try {
      const results = await Promise.all(
        DATA_FILES.map(async (file, idx) => {
          const response = await fetch(file);
          if (!response.ok) {
            if (idx === 0) throw new Error(`HTTP ${response.status}`);
            return {};
          }
          return response.json();
        })
      );
      subjectsData = Object.assign({}, ...results);
      renderSubjects();
    } catch (err) {
      console.error('Failed to load quiz data:', err);
      el.subjectsError.hidden = false;
    }
  }

  // ==================== SUBJECTS VIEW ====================
  function renderSubjects() {
    const query = normalizeText(el.subjectSearch.value);
    const savedSessions = safeStorageGet(STORAGE_KEYS.SESSIONS, {});
    const history = safeStorageGet(STORAGE_KEYS.HISTORY, {});

    const subjectNames = Object.keys(subjectsData);
    const totalQuestionsAll = subjectNames.reduce((sum, name) => sum + subjectsData[name].length, 0);
    const completedCount = Object.keys(history).length;

    el.totalBankSubjects.textContent = String(subjectNames.length);
    el.totalBankQuestions.textContent = String(totalQuestionsAll);
    el.totalBankMastered.textContent = String(completedCount);

    el.subjectsContainer.innerHTML = '';

    const filtered = subjectNames.filter((name) => normalizeText(name).includes(query));
    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'tray-empty';
      empty.textContent = 'No matching subjects found.';
      el.subjectsContainer.appendChild(empty);
      return;
    }

    filtered.forEach((subject) => {
      const questions = subjectsData[subject];
      const saved = savedSessions[subject];
      const lastResult = history[subject];

      const card = document.createElement('article');
      card.className = 'subject-card';

      const top = document.createElement('div');
      top.className = 'subject-card-top';

      const monogram = document.createElement('span');
      monogram.className = 'subject-monogram';
      monogram.setAttribute('aria-hidden', 'true');
      monogram.textContent = getMonogram(subject);

      const pill = document.createElement('span');
      pill.className = 'subject-count-pill mono-num';
      pill.textContent = `${questions.length} Qs`;

      top.append(monogram, pill);

      const title = document.createElement('h2');
      title.className = 'subject-name';
      title.textContent = subject;

      const meta = document.createElement('p');
      meta.className = 'subject-meta';
      if (lastResult) {
        meta.textContent = `Last score: ${lastResult.scorePct}% (${lastResult.correct}/${lastResult.total}) · ${lastResult.mode}`;
      } else {
        meta.textContent = 'Practice mode or timed exam simulation available.';
      }

      card.append(top, title, meta);

      if (saved && Array.isArray(saved.states) && saved.states.length > 0) {
        const answeredSoFar = saved.states.filter((s) => s.answered).length;
        const resumeBar = document.createElement('div');
        resumeBar.className = 'subject-resume-bar';

        const resumeInfo = document.createElement('span');
        resumeInfo.textContent = `Saved ${saved.mode} · ${answeredSoFar}/${saved.questions.length} answered`;

        const resumeBtn = document.createElement('button');
        resumeBtn.type = 'button';
        resumeBtn.className = 'btn btn-blue btn-sm';
        resumeBtn.textContent = 'Resume';
        resumeBtn.addEventListener('click', () => resumeSavedSession(subject, saved));

        resumeBar.append(resumeInfo, resumeBtn);
        card.appendChild(resumeBar);
      }

      const actions = document.createElement('div');
      actions.className = 'subject-actions';

      const quickBtn = document.createElement('button');
      quickBtn.type = 'button';
      quickBtn.className = 'btn btn-neutral';
      quickBtn.textContent = 'Quick Start';
      quickBtn.addEventListener('click', () => {
        startNewSession(subject, {
          mode: 'practice',
          count: 'all',
          shuffleQuestions: false,
          shuffleOptions: false,
          timeLimitSec: 0,
        });
      });

      const configBtn = document.createElement('button');
      configBtn.type = 'button';
      configBtn.className = 'btn btn-blue';
      configBtn.textContent = 'Configure';
      configBtn.addEventListener('click', () => openSessionConfigurator(subject));

      actions.append(quickBtn, configBtn);
      card.appendChild(actions);
      el.subjectsContainer.appendChild(card);
    });
  }

  // ==================== SESSION CONFIGURATOR ====================
  function openSessionConfigurator(subject) {
    pendingSubject = subject;
    const total = subjectsData[subject].length;
    el.sessionDialogTitle.textContent = subject;
    el.rangeStart.max = String(total);
    el.rangeEnd.max = String(total);
    el.rangeStart.value = '1';
    el.rangeEnd.value = String(Math.min(50, total));
    el.sessionCount.value = 'all';
    el.customRangeRow.hidden = true;
    el.sessionForm.querySelector('input[name="studyMode"][value="practice"]').checked = true;
    el.examTimerGroup.hidden = true;
    el.examMinutes.value = '0';
    el.shuffleQuestions.checked = false;
    el.shuffleOptions.checked = false;
    openDialog(el.sessionDialog);
  }

  function buildQuestionSet(subject, config) {
    const source = subjectsData[subject].map((q, idx) => ({
      question: q.question,
      options: q.options.slice(),
      answer: q.answer,
      origIndex: idx,
    }));

    let selected = source;
    if (config.count === 'range') {
      const start = Math.max(1, Math.min(source.length, Number(config.rangeStart) || 1));
      const end = Math.max(start, Math.min(source.length, Number(config.rangeEnd) || source.length));
      selected = source.slice(start - 1, end);
    } else if (config.count !== 'all') {
      const limit = Math.min(source.length, Number(config.count) || source.length);
      if (config.shuffleQuestions) {
        selected = shuffleArray(source).slice(0, limit);
      } else {
        selected = source.slice(0, limit);
      }
    }

    if (config.shuffleQuestions && (config.count === 'all' || config.count === 'range')) {
      selected = shuffleArray(selected);
    }

    if (config.shuffleOptions) {
      selected = selected.map((item) => ({
        ...item,
        options: shuffleArray(item.options),
      }));
    }

    return selected;
  }

  function startNewSession(subject, config, customQuestions = null) {
    stopTimer();
    clearAutoAdvance();

    const questions = customQuestions ?? buildQuestionSet(subject, config);
    if (!questions.length) return;

    state.subject = subject;
    state.mode = config.mode || 'practice';
    state.timeLimitSec = config.mode === 'exam' ? Math.max(0, Number(config.timeLimitSec) || 0) : 0;
    state.elapsedSec = 0;
    state.questions = questions;
    state.states = questions.map(() => ({
      answered: false,
      selectedOption: null,
      isCorrect: null,
    }));
    state.flagged = new Set();
    state.currentIndex = 0;
    state.reviewMode = false;
    state.trayFilter = 'all';
    state.traySearch = '';
    state.trayRange = 'all';
    state.reviewFilter = 'all';

    enterQuizView();
  }

  function resumeSavedSession(subject, saved) {
    stopTimer();
    clearAutoAdvance();

    state.subject = subject;
    state.mode = saved.mode || 'practice';
    state.timeLimitSec = Number(saved.timeLimitSec) || 0;
    state.elapsedSec = Number(saved.elapsedSec) || 0;
    state.questions = saved.questions;
    state.states = saved.states;
    state.flagged = new Set(saved.flagged || []);
    state.currentIndex = Math.min(Math.max(0, Number(saved.currentIndex) || 0), state.questions.length - 1);
    state.reviewMode = false;
    state.trayFilter = 'all';
    state.traySearch = '';
    state.trayRange = 'all';
    state.reviewFilter = 'all';

    enterQuizView();
    announce(`Resumed ${subject} at question ${state.currentIndex + 1}`);
  }

  function enterQuizView() {
    el.subjectTitle.textContent = state.subject;
    el.traySearch.value = '';
    el.jumpInput.value = '';
    el.jumpInput.max = String(state.questions.length);

    document.title = `${state.subject} — MCQ Studio`;

    navigateWithTransition(() => {
      el.subjectSection.hidden = true;
      el.quizSection.hidden = false;
      el.navSubjectsBtn.hidden = false;
    }, 'forward');

    syncModeBadges();
    buildRangePills();
    renderQuestion();
    renderTray();
    updateStats();
    startTimer();
    saveCurrentSession();
  }

  function returnToSubjects() {
    stopTimer();
    clearAutoAdvance();
    document.title = 'MCQ Studio — Minimalist Practice & Exam Platform';

    navigateWithTransition(() => {
      el.quizSection.hidden = true;
      el.subjectSection.hidden = false;
      el.navSubjectsBtn.hidden = true;
    }, 'backward');

    renderSubjects();
  }

  // ==================== TIMER ====================
  function startTimer() {
    stopTimer();
    state.lastTickMs = Date.now();
    renderTimerDisplay();

    state.timerInterval = setInterval(() => {
      const now = Date.now();
      const delta = Math.max(1, Math.floor((now - state.lastTickMs) / 1000));
      state.lastTickMs = now;
      state.elapsedSec += delta;
      renderTimerDisplay();

      if (state.elapsedSec % 5 === 0) {
        saveCurrentSession();
      }

      if (state.mode === 'exam' && state.timeLimitSec > 0 && !state.reviewMode) {
        const remaining = state.timeLimitSec - state.elapsedSec;
        if (remaining <= 0) {
          stopTimer();
          announce('Time expired. Submitting exam.');
          finishAndShowResults();
        }
      }
    }, 1000);
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function renderTimerDisplay() {
    if (state.mode === 'exam' && state.timeLimitSec > 0 && !state.reviewMode) {
      const remaining = Math.max(0, state.timeLimitSec - state.elapsedSec);
      el.timerText.textContent = formatDuration(remaining);
      el.timerPill.classList.toggle('is-warning', remaining <= 60);
    } else {
      el.timerText.textContent = formatDuration(state.elapsedSec);
      el.timerPill.classList.remove('is-warning');
    }
  }

  function clearAutoAdvance() {
    if (autoAdvanceTimer) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
  }

  // ==================== QUESTION RENDERING & INTERACTION ====================
  function syncModeBadges() {
    el.activeModeBadge.textContent = state.mode === 'exam' ? 'Exam Simulation' : 'Practice Mode';
    el.reviewModeBadge.hidden = !state.reviewMode;
    el.reviewFilterBar.hidden = !state.reviewMode;

    const hideLiveCorrectness = state.mode === 'exam' && !state.reviewMode;
    el.statBoxCorrect.classList.toggle('is-hidden-stat', hideLiveCorrectness);
    el.statBoxIncorrect.classList.toggle('is-hidden-stat', hideLiveCorrectness);
  }

  function renderQuestion(direction = null) {
    const q = state.questions[state.currentIndex];
    const qState = state.states[state.currentIndex];
    const total = state.questions.length;

    if (direction) {
      animateQuestionStage(direction);
    }

    // Header & status tag
    el.currentQuestionNumber.textContent = `Q ${state.currentIndex + 1} / ${total}`;
    el.questionText.textContent = q.question;

    el.questionStatusTag.className = 'question-status-tag';
    if (qState.answered) {
      if (state.mode === 'practice' || state.reviewMode) {
        const correct = isAnswerMatch(qState.selectedOption, q.answer);
        el.questionStatusTag.textContent = correct ? 'Correct' : 'Incorrect';
        el.questionStatusTag.classList.add(correct ? 'is-correct' : 'is-incorrect');
      } else {
        el.questionStatusTag.textContent = 'Answered';
        el.questionStatusTag.classList.add('is-answered');
      }
    } else {
      el.questionStatusTag.textContent = 'Open';
    }

    // Progress bar (compositor scaleX)
    const pct = Math.round(((state.currentIndex + 1) / total) * 100);
    const answeredTotal = state.states.filter((s) => s.answered).length;
    el.progressLabel.textContent = `Question ${state.currentIndex + 1} of ${total}`;
    el.progressAnsweredLabel.textContent = `${answeredTotal}/${total} answered`;
    el.progressBar.style.transform = `scaleX(${(state.currentIndex + 1) / total})`;
    el.progressTrack.setAttribute('aria-valuenow', String(pct));
    el.mobileTrayCounter.textContent = `${answeredTotal}/${total}`;

    // Flag button (red)
    const isFlagged = state.flagged.has(state.currentIndex);
    el.flagBtn.setAttribute('aria-pressed', String(isFlagged));
    el.flagBtnText.textContent = isFlagged ? 'Flagged' : 'Flag';

    // Options
    el.optionsBox.innerHTML = '';
    const revealSolution = state.reviewMode || (state.mode === 'practice' && qState.answered);

    q.options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';

      const letter = document.createElement('span');
      letter.className = 'option-letter';
      letter.textContent = String.fromCharCode(65 + idx);

      const text = document.createElement('span');
      text.className = 'option-text';
      text.textContent = opt;

      const icon = document.createElement('span');
      icon.className = 'option-state-icon';
      icon.setAttribute('aria-hidden', 'true');

      btn.append(letter, text, icon);

      const isSelected = qState.answered && qState.selectedOption === opt;
      const isRightOption = isAnswerMatch(opt, q.answer);

      if (revealSolution) {
        btn.disabled = true;
        if (isRightOption) {
          btn.classList.add('is-correct');
          icon.textContent = '✓';
        } else if (isSelected) {
          btn.classList.add('is-wrong');
          icon.textContent = '✗';
        }
      } else {
        if (isSelected) {
          btn.classList.add('is-selected');
          icon.textContent = '●';
        }
        btn.addEventListener('click', () => handleOptionSelect(opt));
      }

      el.optionsBox.appendChild(btn);
    });

    // Feedback banner
    if (revealSolution) {
      el.answerFeedback.hidden = false;
      el.answerFeedback.className = 'answer-feedback';
      if (!qState.answered) {
        el.answerFeedbackIcon.textContent = '•';
        el.answerFeedbackText.textContent = `Skipped. Correct answer: ${q.answer}`;
      } else if (isAnswerMatch(qState.selectedOption, q.answer)) {
        el.answerFeedback.classList.add('is-correct');
        el.answerFeedbackIcon.textContent = '✓';
        el.answerFeedbackText.textContent = 'Correct answer selected.';
      } else {
        el.answerFeedback.classList.add('is-wrong');
        el.answerFeedbackIcon.textContent = '✗';
        el.answerFeedbackText.textContent = `Incorrect. Correct answer: ${q.answer}`;
      }
    } else {
      el.answerFeedback.hidden = true;
    }

    // Clear choice button (only in Exam mode when answered and not in review mode)
    el.clearAnswerBtn.hidden = !(state.mode === 'exam' && !state.reviewMode && qState.answered);

    updateNavigationControls();
    updateTrayActiveAndStates();
    renderQuickStrip();
  }

  function handleOptionSelect(option) {
    if (state.reviewMode) return;
    const q = state.questions[state.currentIndex];
    const qState = state.states[state.currentIndex];

    if (state.mode === 'practice' && qState.answered) return;

    const correct = isAnswerMatch(option, q.answer);
    qState.answered = true;
    qState.selectedOption = option;
    qState.isCorrect = correct;

    renderQuestion();
    updateStats();
    saveCurrentSession();

    if (state.mode === 'practice') {
      announce(correct ? 'Correct answer' : `Incorrect. Correct answer is ${q.answer}`);
      if (prefs.autoAdvance && state.currentIndex < state.questions.length - 1) {
        clearAutoAdvance();
        autoAdvanceTimer = setTimeout(() => {
          if (!state.reviewMode && !el.quizSection.hidden) {
            goToQuestion(state.currentIndex + 1, 'forward');
          }
        }, 700);
      }
    } else {
      announce(`Selected ${option}`);
    }
  }

  function clearCurrentAnswer() {
    if (state.mode !== 'exam' || state.reviewMode) return;
    const qState = state.states[state.currentIndex];
    qState.answered = false;
    qState.selectedOption = null;
    qState.isCorrect = null;
    renderQuestion();
    updateStats();
    saveCurrentSession();
    announce('Choice cleared');
  }

  function toggleCurrentFlag() {
    if (state.flagged.has(state.currentIndex)) {
      state.flagged.delete(state.currentIndex);
      announce(`Question ${state.currentIndex + 1} unflagged`);
    } else {
      state.flagged.add(state.currentIndex);
      announce(`Question ${state.currentIndex + 1} flagged`);
    }
    renderQuestion();
    updateStats();
    saveCurrentSession();
  }

  function updateNavigationControls() {
    const visibleIndices = getReviewVisibleIndices();
    const posInVisible = visibleIndices.indexOf(state.currentIndex);

    if (state.reviewMode && visibleIndices.length > 0 && posInVisible !== -1) {
      el.prevBtn.disabled = posInVisible === 0;
      el.nextBtn.hidden = posInVisible === visibleIndices.length - 1;
      el.finishBtn.hidden = posInVisible !== visibleIndices.length - 1;
      el.finishBtn.textContent = 'View Results';
    } else {
      el.prevBtn.disabled = state.currentIndex === 0;
      const isLast = state.currentIndex === state.questions.length - 1;
      el.nextBtn.hidden = isLast;
      el.finishBtn.hidden = !isLast;
      el.finishBtn.textContent = state.reviewMode ? 'View Results' : 'Finish Quiz';
    }

    const hasNextOpen = findNextUnansweredIndex() !== -1;
    el.nextUnansweredBtn.disabled = !hasNextOpen || state.reviewMode;
    el.nextUnansweredBtn.hidden = state.reviewMode;
  }

  function findNextUnansweredIndex() {
    const total = state.questions.length;
    for (let offset = 1; offset <= total; offset++) {
      const idx = (state.currentIndex + offset) % total;
      if (!state.states[idx].answered) return idx;
    }
    return -1;
  }

  function goToQuestion(targetIndex, explicitDirection = null) {
    clearAutoAdvance();
    if (targetIndex < 0 || targetIndex >= state.questions.length) return;
    const dir = explicitDirection || (targetIndex >= state.currentIndex ? 'forward' : 'backward');
    state.currentIndex = targetIndex;
    renderQuestion(dir);
    saveCurrentSession();
  }

  // ==================== STATS ====================
  function updateStats() {
    const total = state.questions.length;
    let answered = 0;
    let correct = 0;
    let incorrect = 0;

    state.states.forEach((s, idx) => {
      if (s.answered) {
        answered++;
        const match = isAnswerMatch(s.selectedOption, state.questions[idx].answer);
        if (match) correct++;
        else incorrect++;
      }
    });

    const remaining = total - answered;
    const showCorrectness = state.mode === 'practice' || state.reviewMode;

    el.attemptedCount.textContent = String(answered);
    el.remainingCount.textContent = String(remaining);

    if (showCorrectness) {
      el.correctCount.textContent = String(correct);
      el.incorrectCount.textContent = String(incorrect);
      const acc = answered > 0 ? Math.round((correct / answered) * 100) : 0;
      el.accuracyBadge.textContent = `${acc}% Acc`;
    } else {
      el.correctCount.textContent = '—';
      el.incorrectCount.textContent = '—';
      const pctDone = total > 0 ? Math.round((answered / total) * 100) : 0;
      el.accuracyBadge.textContent = `${pctDone}% Done`;
    }

    const flagCount = state.flagged.size;
    el.flaggedCountBadge.textContent = `${flagCount} Flagged`;
    el.flaggedCountBadge.classList.toggle('has-flags', flagCount > 0);
  }

  // ==================== QUESTION TRAY & QUICK STRIP ====================
  function buildRangePills() {
    const total = state.questions.length;
    el.rangePills.innerHTML = '';

    if (total <= CHUNK_SIZE) {
      el.rangePills.hidden = true;
      return;
    }

    el.rangePills.hidden = false;

    const makeRangeBtn = (label, value) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pill-btn${state.trayRange === value ? ' active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.trayRange = value;
        buildRangePills();
        renderTray();
      });
      return btn;
    };

    el.rangePills.appendChild(makeRangeBtn('All', 'all'));
    for (let start = 0; start < total; start += CHUNK_SIZE) {
      const end = Math.min(total, start + CHUNK_SIZE);
      el.rangePills.appendChild(makeRangeBtn(`${start + 1}–${end}`, `${start}-${end}`));
    }
  }

  function getTrayFilterCounts() {
    let open = 0;
    let answered = 0;
    state.states.forEach((s) => {
      if (s.answered) answered++;
      else open++;
    });
    return {
      all: state.questions.length,
      open,
      answered,
      flagged: state.flagged.size,
    };
  }

  function matchesTrayFilters(idx) {
    const q = state.questions[idx];
    const qState = state.states[idx];

    if (state.trayFilter === 'unanswered' && qState.answered) return false;
    if (state.trayFilter === 'answered' && !qState.answered) return false;
    if (state.trayFilter === 'flagged' && !state.flagged.has(idx)) return false;

    if (state.trayRange !== 'all') {
      const [start, end] = state.trayRange.split('-').map(Number);
      if (idx < start || idx >= end) return false;
    }

    if (state.traySearch) {
      const needle = normalizeText(state.traySearch);
      const numMatch = String(idx + 1).includes(needle);
      const textMatch = normalizeText(q.question).includes(needle);
      if (!numMatch && !textMatch) return false;
    }

    return true;
  }

  function applyTileClasses(btn, idx) {
    const qState = state.states[idx];
    const isFlagged = state.flagged.has(idx);
    const isActive = idx === state.currentIndex;

    btn.className = 'q-num';
    const parts = [`Question ${idx + 1}`];

    if (qState.answered) {
      if (state.mode === 'practice' || state.reviewMode) {
        const correct = isAnswerMatch(qState.selectedOption, state.questions[idx].answer);
        btn.classList.add(correct ? 'q-correct' : 'q-incorrect');
        parts.push(correct ? 'Correct' : 'Incorrect');
      } else {
        btn.classList.add('q-answered');
        parts.push('Answered');
      }
    } else {
      parts.push('Open');
    }

    if (isFlagged) {
      btn.classList.add('q-flagged');
      parts.push('Flagged');
    }

    if (isActive) {
      btn.classList.add('q-active');
      btn.setAttribute('aria-current', 'step');
      parts.push('Current');
    } else {
      btn.removeAttribute('aria-current');
    }

    btn.setAttribute('aria-label', parts.join(', '));
  }

  function renderTray() {
    const counts = getTrayFilterCounts();
    el.countAll.textContent = String(counts.all);
    el.countOpen.textContent = String(counts.open);
    el.countAnswered.textContent = String(counts.answered);
    el.countFlagged.textContent = String(counts.flagged);

    el.trayFilters.querySelectorAll('.pill-btn').forEach((btn) => {
      const active = btn.dataset.filter === state.trayFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    el.questionList.innerHTML = '';
    const fragment = document.createDocumentFragment();
    let visibleCount = 0;

    state.questions.forEach((_, idx) => {
      if (!matchesTrayFilters(idx)) return;
      visibleCount++;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.qIndex = String(idx);
      btn.textContent = String(idx + 1);
      applyTileClasses(btn, idx);

      btn.addEventListener('click', () => {
        goToQuestion(idx);
        if (el.trayDialog.open) {
          closeDialogSmoothly(el.trayDialog);
        }
      });

      fragment.appendChild(btn);
    });

    el.questionList.appendChild(fragment);
    el.trayEmptyMsg.hidden = visibleCount > 0;
  }

  function updateTrayActiveAndStates() {
    const counts = getTrayFilterCounts();
    el.countAll.textContent = String(counts.all);
    el.countOpen.textContent = String(counts.open);
    el.countAnswered.textContent = String(counts.answered);
    el.countFlagged.textContent = String(counts.flagged);

    if (state.trayFilter !== 'all') {
      renderTray();
      return;
    }

    el.questionList.querySelectorAll('.q-num').forEach((btn) => {
      const idx = Number(btn.dataset.qIndex);
      applyTileClasses(btn, idx);
    });
  }

  function renderQuickStrip() {
    el.quickStrip.innerHTML = '';
    const total = state.questions.length;
    const windowSize = 7;
    let start = Math.max(0, state.currentIndex - 3);
    let end = Math.min(total, start + windowSize);
    if (end - start < windowSize) {
      start = Math.max(0, end - windowSize);
    }

    for (let idx = start; idx < end; idx++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = String(idx + 1);
      applyTileClasses(btn, idx);
      btn.addEventListener('click', () => goToQuestion(idx));
      el.quickStrip.appendChild(btn);
    }
  }

  // ==================== RESULTS & REVIEW ====================
  function getReviewVisibleIndices() {
    if (!state.reviewMode) return [];
    const indices = [];
    state.questions.forEach((q, idx) => {
      const s = state.states[idx];
      if (state.reviewFilter === 'all') indices.push(idx);
      else if (state.reviewFilter === 'incorrect' && s.answered && !isAnswerMatch(s.selectedOption, q.answer)) indices.push(idx);
      else if (state.reviewFilter === 'flagged' && state.flagged.has(idx)) indices.push(idx);
      else if (state.reviewFilter === 'unanswered' && !s.answered) indices.push(idx);
    });
    return indices;
  }

  function finishAndShowResults() {
    stopTimer();
    clearAutoAdvance();

    const total = state.questions.length;
    let answered = 0;
    let correct = 0;
    let incorrect = 0;

    state.states.forEach((s, idx) => {
      if (s.answered) {
        answered++;
        const match = isAnswerMatch(s.selectedOption, state.questions[idx].answer);
        s.isCorrect = match;
        if (match) correct++;
        else incorrect++;
      }
    });

    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
    const flaggedCount = state.flagged.size;

    // Save subject completion history
    const history = safeStorageGet(STORAGE_KEYS.HISTORY, {});
    history[state.subject] = {
      scorePct: pct,
      correct,
      total,
      mode: state.mode === 'exam' ? 'Exam' : 'Practice',
      date: Date.now(),
    };
    safeStorageSet(STORAGE_KEYS.HISTORY, history);

    // Clear in-progress saved session on finish
    removeSavedSession(state.subject);

    // Populate results UI
    el.resultsModeLabel.textContent = state.mode === 'exam' ? 'Exam Graded' : 'Practice Complete';
    el.scorePercentage.textContent = `${pct}%`;
    el.totalQuestions.textContent = String(total);
    el.resultAttempted.textContent = String(answered);
    el.resultCorrect.textContent = String(correct);
    el.resultIncorrect.textContent = String(incorrect);
    el.resultFlagged.textContent = String(flaggedCount);
    el.resultTime.textContent = formatDuration(state.elapsedSec);

    if (pct >= 85) el.resultsVerdict.textContent = 'Outstanding mastery.';
    else if (pct >= 65) el.resultsVerdict.textContent = 'Solid progress. Review any missed items below.';
    else el.resultsVerdict.textContent = 'Good practice run. Retry missed or flagged questions to reinforce.';

    // Show Retry Weak button if there are incorrect, skipped, or flagged questions
    const weakCount = state.questions.filter((q, idx) => {
      const s = state.states[idx];
      return !s.answered || !isAnswerMatch(s.selectedOption, q.answer) || state.flagged.has(idx);
    }).length;
    el.retryWeakBtn.hidden = weakCount === 0;
    el.retryWeakBtn.textContent = `Retry Missed & Flagged (${weakCount})`;

    // Reset & animate SVG ring
    el.scoreCircle.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    el.scoreCircle.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    openDialog(el.resultsDialog);

    requestAnimationFrame(() => {
      const offset = RING_CIRCUMFERENCE - (pct / 100) * RING_CIRCUMFERENCE;
      el.scoreCircle.style.strokeDashoffset = String(offset);
    });

    updateStats();
    updateTrayActiveAndStates();
  }

  function getReviewCounts() {
    let incorrect = 0;
    let flagged = 0;
    let unanswered = 0;
    state.questions.forEach((q, idx) => {
      const s = state.states[idx];
      if (!s.answered) unanswered++;
      else if (!isAnswerMatch(s.selectedOption, q.answer)) incorrect++;
      if (state.flagged.has(idx)) flagged++;
    });
    return {
      all: state.questions.length,
      incorrect,
      flagged,
      unanswered,
    };
  }

  function enterReviewMode(filter = 'all') {
    state.reviewMode = true;
    state.reviewFilter = filter;
    syncModeBadges();

    const counts = getReviewCounts();
    const labelMap = {
      all: 'All',
      incorrect: 'Incorrect',
      flagged: 'Flagged',
      unanswered: 'Unanswered',
    };

    el.reviewFilterBar.querySelectorAll('.pill-btn').forEach((btn) => {
      const key = btn.dataset.reviewFilter;
      const count = counts[key] ?? 0;
      btn.textContent = `${labelMap[key]} (${count})`;
      btn.classList.toggle('active', key === filter);
      btn.disabled = key !== 'all' && count === 0;
    });

    const visible = getReviewVisibleIndices();
    if (visible.length === 0 && filter !== 'all') {
      state.reviewFilter = 'all';
      enterReviewMode('all');
      return;
    }

    state.currentIndex = visible.length > 0 ? visible[0] : 0;
    renderQuestion();
    renderTray();
    updateStats();
  }

  function retryWeakQuestions() {
    const weakQuestions = state.questions.filter((q, idx) => {
      const s = state.states[idx];
      return !s.answered || !isAnswerMatch(s.selectedOption, q.answer) || state.flagged.has(idx);
    });
    if (weakQuestions.length === 0) return;

    closeDialogSmoothly(el.resultsDialog);
    startNewSession(
      state.subject,
      { mode: 'practice', count: 'all', timeLimitSec: 0 },
      weakQuestions.map((q) => ({ ...q, options: q.options.slice() }))
    );
    announce(`Started drill with ${weakQuestions.length} missed or flagged questions`);
  }

  async function copyResultsSummary() {
    const total = state.questions.length;
    const answered = state.states.filter((s) => s.answered).length;
    const correct = state.states.filter((s, idx) => s.answered && isAnswerMatch(s.selectedOption, state.questions[idx].answer)).length;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

    const summary = [
      `MCQ Studio — ${state.subject} (${state.mode === 'exam' ? 'Exam' : 'Practice'})`,
      `Score: ${pct}% (${correct}/${total} correct)`,
      `Answered: ${answered}/${total} | Flagged: ${state.flagged.size}`,
      `Time Taken: ${formatDuration(state.elapsedSec)}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      el.exportResultsBtn.textContent = 'Copied!';
      setTimeout(() => {
        el.exportResultsBtn.textContent = 'Copy Summary';
      }, 1800);
    } catch {
      announce('Clipboard unavailable');
    }
  }

  // ==================== LOCAL SESSION PERSISTENCE ====================
  function saveCurrentSession() {
    if (!state.subject || state.reviewMode) return;
    const all = safeStorageGet(STORAGE_KEYS.SESSIONS, {});
    all[state.subject] = {
      mode: state.mode,
      timeLimitSec: state.timeLimitSec,
      elapsedSec: state.elapsedSec,
      questions: state.questions,
      states: state.states,
      flagged: Array.from(state.flagged),
      currentIndex: state.currentIndex,
      updatedAt: Date.now(),
    };
    safeStorageSet(STORAGE_KEYS.SESSIONS, all);
  }

  function removeSavedSession(subject) {
    const all = safeStorageGet(STORAGE_KEYS.SESSIONS, {});
    if (all[subject]) {
      delete all[subject];
      safeStorageSet(STORAGE_KEYS.SESSIONS, all);
    }
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Header & Home
    el.brandHomeBtn.addEventListener('click', () => {
      if (!el.quizSection.hidden) returnToSubjects();
    });
    el.navSubjectsBtn.addEventListener('click', returnToSubjects);
    el.retryLoadBtn.addEventListener('click', loadQuizData);
    el.subjectSearch.addEventListener('input', renderSubjects);

    el.openShortcutsBtn.addEventListener('click', () => openDialog(el.shortcutsDialog));
    el.openSettingsBtn.addEventListener('click', () => {
      syncThemeUI();
      openDialog(el.settingsDialog);
    });

    // Session configurator form
    el.sessionCount.addEventListener('change', () => {
      el.customRangeRow.hidden = el.sessionCount.value !== 'range';
    });

    el.sessionForm.querySelectorAll('input[name="studyMode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        const isExam = el.sessionForm.querySelector('input[name="studyMode"]:checked').value === 'exam';
        el.examTimerGroup.hidden = !isExam;
      });
    });

    el.sessionForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const mode = el.sessionForm.querySelector('input[name="studyMode"]:checked').value;
      const count = el.sessionCount.value;
      const minutes = Math.max(0, Number(el.examMinutes.value) || 0);
      const config = {
        mode,
        count,
        rangeStart: el.rangeStart.value,
        rangeEnd: el.rangeEnd.value,
        shuffleQuestions: el.shuffleQuestions.checked,
        shuffleOptions: el.shuffleOptions.checked,
        timeLimitSec: mode === 'exam' ? minutes * 60 : 0,
      };
      closeDialogSmoothly(el.sessionDialog);
      startNewSession(pendingSubject, config);
    });

    // Quiz actions
    el.flagBtn.addEventListener('click', toggleCurrentFlag);
    el.clearAnswerBtn.addEventListener('click', clearCurrentAnswer);

    el.prevBtn.addEventListener('click', () => {
      if (state.reviewMode) {
        const visible = getReviewVisibleIndices();
        const pos = visible.indexOf(state.currentIndex);
        if (pos > 0) goToQuestion(visible[pos - 1], 'backward');
      } else if (state.currentIndex > 0) {
        goToQuestion(state.currentIndex - 1, 'backward');
      }
    });

    el.nextBtn.addEventListener('click', () => {
      if (state.reviewMode) {
        const visible = getReviewVisibleIndices();
        const pos = visible.indexOf(state.currentIndex);
        if (pos !== -1 && pos < visible.length - 1) goToQuestion(visible[pos + 1], 'forward');
      } else if (state.currentIndex < state.questions.length - 1) {
        goToQuestion(state.currentIndex + 1, 'forward');
      }
    });

    el.nextUnansweredBtn.addEventListener('click', () => {
      const nextOpen = findNextUnansweredIndex();
      if (nextOpen !== -1) goToQuestion(nextOpen);
    });

    const handleFinishClick = async () => {
      if (state.reviewMode) {
        openDialog(el.resultsDialog);
        return;
      }
      const openCount = state.states.filter((s) => !s.answered).length;
      if (openCount > 0) {
        const ok = await showConfirm({
          title: 'Finish Session?',
          message: `You still have ${openCount} unanswered question${openCount === 1 ? '' : 's'}. Finish and view results anyway?`,
          confirmLabel: 'Finish Quiz',
          confirmTone: 'green',
        });
        if (!ok) return;
      }
      finishAndShowResults();
    };

    el.finishBtn.addEventListener('click', handleFinishClick);
    el.finishTopBtn.addEventListener('click', handleFinishClick);

    el.resetBtn.addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Reset Session?',
        message: 'All selected answers, flags, and elapsed time for this session will be cleared.',
        confirmLabel: 'Reset Session',
        confirmTone: 'red',
      });
      if (!ok) return;
      startNewSession(
        state.subject,
        { mode: state.mode, timeLimitSec: state.timeLimitSec },
        state.questions.map((q) => ({ ...q, options: q.options.slice() }))
      );
      announce('Session reset');
    });

    // Mobile tray drawer (moves #tray-content cleanly with zero duplicate IDs)
    el.openTrayBtn.addEventListener('click', () => {
      el.mobileTrayHost.appendChild(el.trayContent);
      openDialog(el.trayDialog);
    });

    // Tray search, jump & filters
    el.traySearch.addEventListener('input', () => {
      state.traySearch = el.traySearch.value;
      renderTray();
    });

    el.jumpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const target = parseInt(el.jumpInput.value, 10);
      if (Number.isNaN(target) || target < 1 || target > state.questions.length) return;
      goToQuestion(target - 1);
      el.jumpInput.value = '';
      if (el.trayDialog.open) closeDialogSmoothly(el.trayDialog);
    });

    el.trayFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      state.trayFilter = btn.dataset.filter;
      renderTray();
    });

    // Review filter bar
    el.reviewFilterBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-review-filter]');
      if (!btn) return;
      enterReviewMode(btn.dataset.reviewFilter);
    });

    // Results dialog actions
    el.reviewAnswersBtn.addEventListener('click', () => {
      closeDialogSmoothly(el.resultsDialog);
      enterReviewMode('all');
    });

    el.retryWeakBtn.addEventListener('click', retryWeakQuestions);
    el.exportResultsBtn.addEventListener('click', copyResultsSummary);

    el.restartQuizBtn.addEventListener('click', () => {
      closeDialogSmoothly(el.resultsDialog);
      startNewSession(
        state.subject,
        { mode: state.mode, timeLimitSec: state.timeLimitSec },
        state.questions.map((q) => ({ ...q, options: q.options.slice() }))
      );
    });

    el.backToSubjectsBtn.addEventListener('click', () => {
      closeDialogSmoothly(el.resultsDialog);
      returnToSubjects();
    });

    // Settings dialog controls
    document.querySelectorAll('.theme-opt').forEach((btn) => {
      btn.addEventListener('click', () => applyColorScheme(btn.dataset.themeChoice));
    });

    systemDarkQuery.addEventListener('change', syncThemeUI);
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEYS.SCHEME) {
        const meta = document.querySelector('meta[name="color-scheme"]');
        meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
        syncThemeUI();
      }
    });

    el.prefShowTimer.addEventListener('change', () => {
      prefs.showTimer = el.prefShowTimer.checked;
      applyTimerVisibility();
      savePreferences();
    });

    el.prefAutoAdvance.addEventListener('change', () => {
      prefs.autoAdvance = el.prefAutoAdvance.checked;
      savePreferences();
    });

    el.clearAllStorageBtn.addEventListener('click', async () => {
      const ok = await showConfirm({
        title: 'Clear Saved Data?',
        message: 'This removes saved resume sessions and subject score history from this browser.',
        confirmLabel: 'Clear Data',
        confirmTone: 'red',
      });
      if (!ok) return;
      try {
        localStorage.removeItem(STORAGE_KEYS.SESSIONS);
        localStorage.removeItem(STORAGE_KEYS.HISTORY);
      } catch {}
      if (!el.subjectSection.hidden) renderSubjects();
      announce('Saved data cleared');
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      // Ignore when typing in inputs or when a modal dialog is open
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('dialog[open]')) {
        if (e.key === '?') {
          if (el.shortcutsDialog.open) closeDialogSmoothly(el.shortcutsDialog);
        }
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        openDialog(el.shortcutsDialog);
        return;
      }

      if (el.quizSection.hidden) return;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        el.nextBtn.click();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        el.prevBtn.click();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleCurrentFlag();
      } else if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (window.matchMedia('(max-width: 1024px)').matches) {
          el.openTrayBtn.click();
        } else {
          el.jumpInput.focus();
        }
      } else if (['1', '2', '3', '4', 'a', 'b', 'c', 'd'].includes(e.key.toLowerCase())) {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        const optIdx = keyMap[e.key.toLowerCase()];
        const optionBtns = el.optionsBox.querySelectorAll('.option-btn');
        if (optionBtns[optIdx] && !optionBtns[optIdx].disabled) {
          optionBtns[optIdx].click();
        }
      }
    });
  }

  // ==================== INITIALIZATION ====================
  function init() {
    setupDialogs();
    loadPreferences();
    bindEvents();
    loadQuizData();
  }

  init();
})();
