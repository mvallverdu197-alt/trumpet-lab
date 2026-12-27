import {
  loadState, saveState, resetProgressState, exportStateJSON,
  savePdfToDB, deletePdfFromDB, listStoredPdfs, matchBookIdForFile
} from './storage.js';
import { AudioTools } from './audioTools.js';
import {
  getExerciseProgress, isOxidized, isBossUnlocked, getPillarScores,
  generateLabRoutine, buildFiveWeeksRoutine, recordPracticeResult
} from './routineEngine.js';
import { PdfViewer } from './pdfViewer.js';
import { renderRadarChart, renderBpmChart, renderKeysHeatmap } from './charts.js';

const KEY_TO_DRONE = {
  Do: 'C', Sol: 'G', Re: 'D', La: 'A', Mi: 'E', Si: 'B',
  'Fa#': 'F#', Reb: 'C#', Lab: 'Ab', Mib: 'Eb', Sib: 'Bb', Fa: 'F'
};

let catalog = null;
let state = loadState();
let storedBooksMap = new Map(); // bookId -> metadata
let labParams = { durationMin: 35, focus: 'equilibrat', lipState: 'reentry' };
let currentLabRoutine = null;
let currentFwRoutine = null;
let activePlaylist = [];
let activeIdx = 0;
let treeFilter = 'all';

const $ = (id) => document.getElementById(id);

const audio = new AudioTools({
  onBeat: (beatIdx, totalBeats, isMutedBar) => renderBeatDots(totalBeats, beatIdx, isMutedBar),
  onBpmChange: (bpm) => { $('metro-bpm').value = bpm; },
  onRestTick: (sec, running) => {
    $('rest-display').textContent = formatMMSS(sec);
    $('btn-rest-toggle').classList.toggle('btn-active-tool', running);
  },
  onRestDone: () => showToast('⏱ Descans completat! Tornem-hi amb el llavi fresc.')
});

const viewer = new PdfViewer($('pdf-canvas'), $('stand-viewer-wrap'), {
  onPageChange: (page, total, rot) => {
    const rotTxt = rot ? ` · ${rot}°` : '';
    $('pdf-page-label').textContent = `Pàg. ${page}/${total}${rotTxt}`;
    $('pdf-empty-state').classList.add('hidden');
    $('pdf-canvas-container').classList.remove('hidden');
  },
  onMissingBook: (bookId) => {
    const book = catalog.books.find((b) => b.id === bookId);
    $('pdf-missing-title').textContent = `Falta carregar: ${book ? book.shortTitle : bookId}`;
    $('pdf-missing-desc').textContent = `Arrossega o selecciona el PDF "${book ? book.title : bookId}". Es guardarà en local al teu dispositiu (100% offline).`;
    $('pdf-empty-state').classList.remove('hidden');
    $('pdf-canvas-container').classList.add('hidden');
    $('pdf-page-label').textContent = 'Sense PDF';
  }
});

// ==================== INIT ====================
async function init() {
  try {
    const res = await fetch('./data/catalog.json');
    catalog = await res.json();
    applyCharStartOffset(state.settings.charStartPage || 196, false);
  } catch (err) {
    showToast('Error carregant el catàleg: ' + err.message);
    return;
  }

  registerServiceWorker();
  await refreshStoredPdfs();
  bindNavigation();
  bindTodayEvents();
  bindStandEvents();
  bindTreeEvents();
  bindLibraryEvents();
  bindKeyboardShortcuts();

  // Initial renders
  currentLabRoutine = generateLabRoutine(catalog, state, labParams);
  renderLabRoutine();
  renderFiveWeeksUI();
  renderTree();
  renderStats();
  renderLibrary();
  syncSettingsUI();
  renderBeatDots(4, -1, false);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function refreshStoredPdfs() {
  try {
    const items = await listStoredPdfs();
    storedBooksMap = new Map(items.map((it) => [it.bookId, it]));
  } catch {
    storedBooksMap = new Map();
  }
  const pill = $('nav-pdf-status');
  const count = storedBooksMap.size;
  pill.textContent = `${count}/${catalog.books.length} PDFs carregats`;
  pill.classList.toggle('ready', count === catalog.books.length);
}

function applyCharStartOffset(startPage, persist = true) {
  const base = Math.max(1, Math.min(270, Number(startPage) || 196));
  const delta = base - 196;
  catalog.exercises.forEach((ex) => {
    if (ex.bossGroup === 'caracteristics' && ex.charNumber) {
      if (ex._origPage === undefined) {
        ex._origPage = ex.page;
        ex._origEndPage = ex.endPage;
      }
      ex.page = ex._origPage + delta;
      ex.endPage = ex._origEndPage + delta;
    }
  });
  if (persist) {
    state.settings.charStartPage = base;
    saveState(state);
  }
}

// ==================== NAVIGATION ====================
function switchView(viewId) {
  document.querySelectorAll('.nav-btn').forEach((b) =>
    b.classList.toggle('active', b.dataset.view === viewId)
  );
  document.querySelectorAll('.view').forEach((v) =>
    v.classList.toggle('active', v.id === `view-${viewId}`)
  );
  if (viewId !== 'stand') {
    document.body.classList.remove('stand-fullscreen');
  }
  if (viewId === 'stats') renderStats();
  if (viewId === 'tree') renderTree();
  if (viewId === 'library') renderLibrary();
  if (viewId === 'stand' && activePlaylist.length && viewer.currentDoc) {
    setTimeout(() => viewer.resetFit(), 80);
  }
}

function bindNavigation() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('btn-jump-pentafons').addEventListener('click', () => {
    const ex = catalog.exercises.find((e) => e.id === 'arban2-pentafons');
    if (ex) launchPlaylist([ex], 0);
  });
}

// ==================== VIEW 1: TODAY ====================
function bindTodayEvents() {
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.mode-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const mode = tab.dataset.mode;
      $('panel-lab').classList.toggle('hidden', mode !== 'lab');
      $('panel-fiveweeks').classList.toggle('hidden', mode !== 'fiveweeks');
    });
  });

  bindChipGroup('duration-chips', (val) => {
    labParams.durationMin = Number(val);
    currentLabRoutine = generateLabRoutine(catalog, state, labParams);
    renderLabRoutine();
  });

  bindChipGroup('focus-chips', (val) => {
    labParams.focus = val;
    currentLabRoutine = generateLabRoutine(catalog, state, labParams);
    renderLabRoutine();
  });

  bindChipGroup('lip-chips', (val) => {
    labParams.lipState = val;
    currentLabRoutine = generateLabRoutine(catalog, state, labParams);
    renderLabRoutine();
  });

  $('btn-regenerate').addEventListener('click', () => {
    currentLabRoutine = generateLabRoutine(catalog, state, labParams);
    renderLabRoutine();
    showToast('🎲 Nova rutina generada!');
  });

  $('btn-start-lab').addEventListener('click', () => {
    if (!currentLabRoutine?.items.length) return;
    launchPlaylist(currentLabRoutine.items, 0);
  });

  // 5 Semanes chips
  $('fw-week-chips').querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.fiveWeeks.currentWeek = Number(chip.dataset.week);
      saveState(state);
      renderFiveWeeksUI();
    });
  });

  $('fw-dose-chips').querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.fiveWeeks.dose = chip.dataset.dose;
      saveState(state);
      renderFiveWeeksUI();
    });
  });

  $('btn-reset-warmup').addEventListener('click', () => {
    state.fiveWeeks.warmupChecked = [];
    saveState(state);
    renderFiveWeeksUI();
  });

  $('btn-start-fw').addEventListener('click', () => {
    if (!currentFwRoutine?.items.length) return;
    launchPlaylist(currentFwRoutine.items, 0);
  });
}

function bindChipGroup(containerId, onSelect) {
  const el = $(containerId);
  el.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      el.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      onSelect(chip.dataset.val);
    });
  });
}

function renderLabRoutine() {
  const r = currentLabRoutine;
  const lipLabels = { reentry: 'Tornant de zero', peak: 'A tope', recovery: 'Recuperació' };
  $('lab-routine-summary').innerHTML = `
    <span class="badge badge-accent">⏱ ~${r.estimatedMin} min estimats</span>
    <span class="badge badge-muted">${r.items.length} blocs fisiològics</span>
    <span class="badge badge-blue">Fase: ${lipLabels[r.params.lipState]}</span>
  `;

  $('lab-routine-list').innerHTML = r.items.map((item, idx) => {
    const pillar = catalog.pillars.find((p) => p.id === item.pillar);
    const book = catalog.books.find((b) => b.id === item.bookId);
    const hasPdf = storedBooksMap.has(item.bookId);
    const varName = (item.variations || [])[item.variationIdx] || '';
    return `
      <div class="routine-item" style="border-left-color:${pillar?.color || '#f0b429'}">
        <div class="routine-item-main">
          <div class="routine-item-top">
            <span class="badge badge-accent">${item.slotLabel}</span>
            <span class="badge badge-muted">Nivell ${item.level}</span>
            <span class="badge badge-muted">♩ ${item.targetBpm} BPM</span>
            <span class="badge badge-muted">~${item.durationMin} min</span>
            ${item.suggestedKey ? `<span class="badge badge-purple">Tonalitat: ${item.suggestedKey}</span>` : ''}
            ${item.oxidized ? `<span class="badge badge-red">⏳ Oxidat</span>` : ''}
            ${hasPdf ? `<span class="badge badge-green">📄 PDF llest</span>` : `<span class="badge badge-muted">📄 Falta PDF</span>`}
          </div>
          <div class="routine-item-title">${item.title}</div>
          <div class="routine-item-note">
            <strong>${book?.shortTitle || item.bookId} (p. ${item.page})</strong>
            ${varName ? ` · Variació: <em>${varName}</em>` : ''} — ${item.note}
          </div>
        </div>
        <div class="routine-item-actions">
          <button class="btn btn-ghost btn-sm" data-swap="${idx}" title="Canviar per un altre del mateix pilar">🔄</button>
          <button class="btn btn-secondary btn-sm" data-open-lab="${idx}">Obrir →</button>
        </div>
      </div>
    `;
  }).join('');

  $('lab-routine-list').querySelectorAll('[data-open-lab]').forEach((btn) => {
    btn.addEventListener('click', () => launchPlaylist(currentLabRoutine.items, Number(btn.dataset.openLab)));
  });

  $('lab-routine-list').querySelectorAll('[data-swap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.swap);
      const oldItem = currentLabRoutine.items[idx];
      const used = new Set(currentLabRoutine.items.map((x) => x.id));
      const alts = catalog.exercises.filter((e) =>
        e.pillar === oldItem.pillar && !used.has(e.id) && isBossUnlocked(catalog, state, e)
      );
      if (!alts.length) {
        showToast('No hi ha més alternatives disponibles en aquest pilar.');
        return;
      }
      const next = alts[Math.floor(Math.random() * alts.length)];
      const prog = getExerciseProgress(state, next);
      currentLabRoutine.items[idx] = {
        ...next,
        slotLabel: oldItem.slotLabel,
        targetBpm: prog.targetBpm,
        variationIdx: Math.min(prog.variationIdx, (next.variations || []).length - 1),
        suggestedKey: next.keysSupported ? oldItem.suggestedKey : null,
        oxidized: isOxidized(state, next)
      };
      renderLabRoutine();
    });
  });
}

function renderFiveWeeksUI() {
  const wk = state.fiveWeeks.currentWeek || 1;
  const dose = state.fiveWeeks.dose || 'reentry';

  $('fw-week-chips').querySelectorAll('.chip').forEach((c) =>
    c.classList.toggle('active', Number(c.dataset.week) === wk)
  );
  $('fw-dose-chips').querySelectorAll('.chip').forEach((c) =>
    c.classList.toggle('active', c.dataset.dose === dose)
  );

  currentFwRoutine = buildFiveWeeksRoutine(catalog, state, wk, dose);
  const wObj = currentFwRoutine.week;

  $('fw-week-info').innerHTML = `
    <h3>${wObj.title}</h3>
    <p class="muted-sm">${wObj.focus} · <strong>Durada estimada: ~${currentFwRoutine.estimatedMin} min</strong> (Auto-ordenat i auto-girat a partir del teu PDF de 5 Semanes).</p>
  `;

  // Warmup checklist
  const checked = new Set(state.fiveWeeks.warmupChecked || []);
  $('warmup-count').textContent = `${checked.size}/${catalog.fiveWeeks.warmupChecklist.length}`;
  $('fw-warmup-list').innerHTML = catalog.fiveWeeks.warmupChecklist.map((txt, i) => `
    <label class="warmup-item ${checked.has(i) ? 'done' : ''}">
      <input type="checkbox" data-warmup="${i}" ${checked.has(i) ? 'checked' : ''} />
      <span>${txt}</span>
    </label>
  `).join('');

  $('fw-warmup-list').querySelectorAll('input[data-warmup]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.warmup);
      const set = new Set(state.fiveWeeks.warmupChecked || []);
      if (inp.checked) set.add(idx); else set.delete(idx);
      state.fiveWeeks.warmupChecked = [...set];
      saveState(state);
      renderFiveWeeksUI();
    });
  });

  // Steps
  $('fw-step-list').innerHTML = currentFwRoutine.items.map((item, idx) => {
    const book = catalog.books.find((b) => b.id === item.bookId);
    const prog = state.progress[item.id];
    const doneToday = prog?.lastPlayed && prog.lastPlayed.slice(0, 10) === new Date().toISOString().slice(0, 10);
    return `
      <div class="routine-item">
        <div class="routine-item-main">
          <div class="routine-item-top">
            <span class="badge badge-accent">${item.slotLabel}</span>
            <span class="badge badge-muted">♩ ${item.targetBpm} BPM</span>
            <span class="badge badge-muted">~${item.durationMin} min</span>
            ${doneToday ? `<span class="badge badge-green">✓ Fet avui</span>` : ''}
          </div>
          <div class="routine-item-title">${item.title}</div>
          <div class="routine-item-note"><strong>${book?.shortTitle} (p. ${item.page})</strong> — ${item.note}</div>
        </div>
        <div class="routine-item-actions">
          <button class="btn btn-secondary btn-sm" data-open-fw="${idx}">Al Faristol →</button>
        </div>
      </div>
    `;
  }).join('');

  $('fw-step-list').querySelectorAll('[data-open-fw]').forEach((btn) => {
    btn.addEventListener('click', () => launchPlaylist(currentFwRoutine.items, Number(btn.dataset.openFw)));
  });
}

// ==================== VIEW 2: STAND (FARISTOL) ====================
async function launchPlaylist(items, startIdx = 0) {
  activePlaylist = items;
  activeIdx = Math.max(0, Math.min(items.length - 1, startIdx));
  switchView('stand');
  await loadActiveExercise();
}

async function loadActiveExercise() {
  const ex = activePlaylist[activeIdx];
  if (!ex) return;

  const prog = getExerciseProgress(state, ex);
  const pillar = catalog.pillars.find((p) => p.id === ex.pillar);
  const book = catalog.books.find((b) => b.id === ex.bookId);
  const override = state.overrides[ex.id] || null;

  $('stand-step-counter').textContent = `${activeIdx + 1} / ${activePlaylist.length}`;
  $('stand-pillar-badge').textContent = pillar ? pillar.short : 'Tècnica';
  $('stand-book-badge').textContent = book ? book.shortTitle : ex.bookId;
  $('stand-ex-title').textContent = ex.title;
  $('stand-ex-note').textContent = ex.note || '';

  // Variations dropdown
  const vars = ex.variations?.length ? ex.variations : ['Estàndard'];
  $('stand-variation-select').innerHTML = vars.map((v, i) => `<option value="${i}">${v}</option>`).join('');
  $('stand-variation-select').value = String(Math.min(prog.variationIdx, vars.length - 1));

  // Keys dropdown
  const keyGroup = $('stand-key-group');
  if (ex.keysSupported) {
    keyGroup.classList.remove('hidden');
    $('stand-key-select').innerHTML = catalog.keys.map((k) => `<option value="${k}">${k}</option>`).join('');
    const chosenKey = ex.suggestedKey || 'Do';
    $('stand-key-select').value = chosenKey;
    const droneKey = KEY_TO_DRONE[chosenKey] || 'C';
    $('drone-note').value = droneKey;
    audio.updateDronePitch(droneKey, state.settings.transpose);
  } else {
    keyGroup.classList.add('hidden');
  }

  // Fragments dropdown (for Boss studies)
  const fragGroup = $('stand-fragment-group');
  if (ex.fragments?.length) {
    fragGroup.classList.remove('hidden');
    $('stand-fragment-select').innerHTML = ex.fragments.map((f) => {
      const done = prog.completedFragments.includes(f);
      return `<option value="${f}">${done ? '✓ ' : ''}${f}</option>`;
    }).join('');
  } else {
    fragGroup.classList.add('hidden');
  }

  // Configure Audio Tools automatically
  const bpm = ex.targetBpm || prog.targetBpm || ex.defaultBpm || 80;
  audio.setBpm(bpm);
  audio.setTimeSig(ex.timeSig || '4/4');
  $('metro-timesig').value = ex.timeSig || '4/4';
  renderBeatDots(audio.beatsPerBar, -1, false);

  audio.stopRest();
  const restSec = ex.restSec || state.settings.defaultRestSec || 35;
  $('rest-display').textContent = formatMMSS(restSec);

  // Open PDF at exact page & rotation
  await viewer.openExercise(ex, override);
}

function bindStandEvents() {
  $('btn-prev-ex').addEventListener('click', () => {
    if (activeIdx > 0) { activeIdx--; loadActiveExercise(); }
  });
  $('btn-next-ex').addEventListener('click', () => {
    if (activeIdx < activePlaylist.length - 1) { activeIdx++; loadActiveExercise(); }
    else showToast('🎉 Has arribat al final de la sessió!');
  });

  $('btn-fullscreen').addEventListener('click', () => {
    document.body.classList.toggle('stand-fullscreen');
    setTimeout(() => viewer.resetFit(), 80);
  });

  // PDF Controls
  $('pdf-prev').addEventListener('click', () => viewer.stepPage(-1));
  $('pdf-next').addEventListener('click', () => viewer.stepPage(1));
  $('pdf-zoom-in').addEventListener('click', () => viewer.zoomBy(1.18));
  $('pdf-zoom-out').addEventListener('click', () => viewer.zoomBy(0.85));
  $('pdf-fit').addEventListener('click', () => viewer.resetFit());
  $('pdf-rotate').addEventListener('click', () => viewer.rotate90());

  $('pdf-save-override').addEventListener('click', () => {
    const ex = activePlaylist[activeIdx];
    if (!ex || !viewer.currentDoc) return;
    state.overrides[ex.id] = { page: viewer.currentPage, rotation: viewer.rotation };
    saveState(state);
    showToast(`📌 Fixat: pàg. ${viewer.currentPage} (${viewer.rotation}°) per "${ex.title}".`);
  });

  // Quick upload inside Stand if PDF missing
  $('stand-quick-upload').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const ex = activePlaylist[activeIdx];
    if (!file || !ex) return;
    await savePdfToDB(ex.bookId, file);
    viewer.invalidateBook(ex.bookId);
    await refreshStoredPdfs();
    await loadActiveExercise();
    showToast(`✅ PDF carregat i guardat offline!`);
    e.target.value = '';
  });

  // Sync key selection with drone note
  $('stand-key-select').addEventListener('change', (e) => {
    const dn = KEY_TO_DRONE[e.target.value] || 'C';
    $('drone-note').value = dn;
    audio.updateDronePitch(dn, state.settings.transpose);
  });

  // Metronome
  $('btn-metro-toggle').addEventListener('click', () => {
    const playing = audio.toggleMetronome();
    $('btn-metro-toggle').textContent = playing ? '⏹' : '▶';
    if (!playing) renderBeatDots(audio.beatsPerBar, -1, false);
  });

  $('metro-bpm').addEventListener('change', (e) => audio.setBpm(e.target.value));
  $('btn-bpm-m5').addEventListener('click', () => audio.setBpm(audio.bpm - 5));
  $('btn-bpm-m1').addEventListener('click', () => audio.setBpm(audio.bpm - 1));
  $('btn-bpm-p1').addEventListener('click', () => audio.setBpm(audio.bpm + 1));
  $('btn-bpm-p5').addEventListener('click', () => audio.setBpm(audio.bpm + 5));
  $('btn-tap-tempo').addEventListener('click', () => audio.tapTempo());
  $('metro-timesig').addEventListener('change', (e) => {
    audio.setTimeSig(e.target.value);
    renderBeatDots(audio.beatsPerBar, -1, false);
  });
  $('chk-metro-prog').addEventListener('change', (e) => { audio.progressive = e.target.checked; });
  $('chk-metro-silent').addEventListener('change', (e) => { audio.silentMode = e.target.checked; });

  // Drone
  $('btn-drone-toggle').addEventListener('click', () => {
    const active = audio.toggleDrone($('drone-note').value, state.settings.transpose);
    $('btn-drone-toggle').classList.toggle('btn-active-tool', active);
  });
  $('drone-note').addEventListener('change', (e) => {
    audio.updateDronePitch(e.target.value, state.settings.transpose);
  });

  // Rest Timer
  $('btn-rest-toggle').addEventListener('click', () => {
    if (audio.restRunning) {
      audio.stopRest();
      $('btn-rest-toggle').classList.remove('btn-active-tool');
    } else {
      const ex = activePlaylist[activeIdx];
      audio.startRest(ex?.restSec || state.settings.defaultRestSec || 35);
    }
  });
  $('btn-rest-5s').addEventListener('click', () => audio.startRest(5));

  // 2-Second Traffic Light Logger
  document.querySelectorAll('.btn-rate').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ex = activePlaylist[activeIdx];
      if (!ex) {
        showToast('Selecciona primer un exercici.');
        return;
      }
      const rating = btn.dataset.rating;
      const varIdx = Number($('stand-variation-select').value || 0);
      const variation = (ex.variations || [])[varIdx] || null;
      const key = ex.keysSupported ? $('stand-key-select').value : null;
      const fragment = ex.fragments?.length ? $('stand-fragment-select').value : null;

      const msg = recordPracticeResult(catalog, state, {
        ex, bpm: audio.bpm, rating, key, variation, fragment
      });
      saveState(state);
      showToast(msg);

      // Refresh views & start brief rest automatically
      renderFiveWeeksUI();
      if (ex.restSec) audio.startRest(ex.restSec);
    });
  });

  window.addEventListener('resize', () => {
    if ($('view-stand').classList.contains('active') && viewer.currentDoc && viewer.fitWidth) {
      viewer.render();
    }
  });
}

function renderBeatDots(total, activeIdx, isMutedBar) {
  let html = '';
  for (let i = 0; i < total; i++) {
    const cls = [
      'beat-dot',
      i === 0 ? 'accent-beat' : '',
      isMutedBar ? 'muted-bar' : '',
      i === activeIdx ? 'active' : ''
    ].join(' ');
    html += `<span class="${cls}"></span>`;
  }
  $('beat-dots').innerHTML = html;
}

// ==================== VIEW 3: TREE & BOSSES ====================
function bindTreeEvents() {
  $('chk-free-unlock').checked = !!state.settings.freeUnlockBosses;
  $('chk-free-unlock').addEventListener('change', (e) => {
    state.settings.freeUnlockBosses = e.target.checked;
    saveState(state);
    renderTree();
  });

  $('tree-filter-tabs').querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('tree-filter-tabs').querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      treeFilter = chip.dataset.filter;
      renderTree();
    });
  });
}

function renderTree() {
  const pillarsToShow = treeFilter === 'all'
    ? catalog.pillars
    : catalog.pillars.filter((p) => p.id === treeFilter);

  $('tree-container').innerHTML = pillarsToShow.map((pillar) => {
    const exs = catalog.exercises.filter((e) => e.pillar === pillar.id);
    const cardsHtml = exs.map((ex) => {
      const prog = getExerciseProgress(state, ex);
      const unlocked = isBossUnlocked(catalog, state, ex);
      const oxidized = isOxidized(state, ex);
      const pct = ex.maxBpm > ex.minBpm && prog.bestBpm
        ? Math.min(100, Math.max(12, Math.round(((prog.bestBpm - ex.minBpm) / (ex.maxBpm - ex.minBpm)) * 100)))
        : (prog.history.length ? 20 : 0);

      const prereqNames = (ex.prereqs || []).map((pid) => {
        const pe = catalog.exercises.find((x) => x.id === pid);
        return pe ? pe.title.split('—')[0].trim() : pid;
      });

      const book = catalog.books.find((b) => b.id === ex.bookId);

      return `
        <div class="ex-card ${unlocked ? '' : 'locked'}">
          <div>
            <div class="ex-card-head">
              <div class="ex-card-title">${unlocked ? '' : '🔒 '}${ex.title}</div>
              <span class="badge badge-muted">Niv. ${ex.level}</span>
            </div>
            <p class="muted-sm" style="margin:6px 0 8px">${book?.shortTitle} (p. ${ex.page}) · ${ex.note}</p>
            <div class="ex-card-meta">
              <span class="badge badge-accent">Objectiu: ${prog.targetBpm} BPM</span>
              ${prog.bestBpm ? `<span class="badge badge-green">Rècord: ${prog.bestBpm} BPM</span>` : ''}
              ${oxidized ? `<span class="badge badge-red">⏳ Oxidat</span>` : ''}
              ${!unlocked && prereqNames.length ? `<span class="badge badge-muted">Requisit: ${prereqNames.join(' + ')}</span>` : ''}
            </div>
          </div>
          <div>
            <div class="progress-bar-wrap" style="margin-bottom:8px">
              <div class="progress-bar-fill" style="width:${pct}%; background:${pillar.color}"></div>
            </div>
            <div class="ex-card-foot">
              <span class="muted-sm">${prog.history.length} registres · ${prog.streakGreen}/2 🟢</span>
              <button class="btn btn-sm ${unlocked ? 'btn-secondary' : 'btn-ghost'}" data-launch-ex="${ex.id}" ${unlocked ? '' : 'disabled'}>
                ${unlocked ? 'Practicar →' : 'Bloquejat'}
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="tree-section">
        <div class="tree-section-title">
          <span style="width:12px;height:12px;border-radius:50%;background:${pillar.color};display:inline-block"></span>
          <span>${pillar.name}</span>
          <span class="badge badge-muted">${exs.length}</span>
        </div>
        <div class="tree-grid">${cardsHtml}</div>
      </div>
    `;
  }).join('');

  $('tree-container').querySelectorAll('[data-launch-ex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ex = catalog.exercises.find((e) => e.id === btn.dataset.launchEx);
      if (ex) {
        const prog = getExerciseProgress(state, ex);
        launchPlaylist([{ ...ex, targetBpm: prog.targetBpm, variationIdx: prog.variationIdx }], 0);
      }
    });
  });
}

// ==================== VIEW 4: STATS ====================
function renderStats() {
  const totalSessions = state.sessions.length;
  const totalMinutes = state.sessions.reduce((acc, s) => acc + (s.durationMin || 8), 0);
  const bossesUnlocked = catalog.exercises.filter((e) => e.role === 'boss' && isBossUnlocked(catalog, state, e)).length;
  const totalBosses = catalog.exercises.filter((e) => e.role === 'boss').length;

  // Unique practice days streak
  const daysSet = new Set(state.sessions.map((s) => s.date.slice(0, 10)));
  let streak = 0;
  const d = new Date();
  for (let i = 0; i < 365; i++) {
    const iso = d.toISOString().slice(0, 10);
    if (daysSet.has(iso)) { streak++; d.setDate(d.getDate() - 1); }
    else if (i === 0) { d.setDate(d.getDate() - 1); }
    else break;
  }

  $('stats-kpis').innerHTML = `
    <div class="kpi-card"><div class="kpi-lbl">Blocs Registrats</div><div class="kpi-val">${totalSessions}</div></div>
    <div class="kpi-card"><div class="kpi-lbl">Temps Tècnica</div><div class="kpi-val">${totalMinutes} min</div></div>
    <div class="kpi-card"><div class="kpi-lbl">Ratxa Activa</div><div class="kpi-val">${streak} dies</div></div>
    <div class="kpi-card"><div class="kpi-lbl">Bosses Desbloquejats</div><div class="kpi-val">${bossesUnlocked}/${totalBosses}</div></div>
  `;

  const scores = getPillarScores(catalog, state);
  renderRadarChart($('chart-radar'), catalog.pillars, scores);

  // BPM Chart selector
  const practicedExs = catalog.exercises.filter((e) => (state.progress[e.id]?.history || []).length > 0);
  const sel = $('bpm-chart-select');
  const prevVal = sel.value;
  if (practicedExs.length) {
    sel.innerHTML = practicedExs.map((e) => `<option value="${e.id}">${e.title}</option>`).join('');
    if (prevVal && practicedExs.some((e) => e.id === prevVal)) sel.value = prevVal;
    const chosenId = sel.value;
    renderBpmChart($('chart-bpm'), state.progress[chosenId]?.history || []);
    sel.onchange = () => renderBpmChart($('chart-bpm'), state.progress[sel.value]?.history || []);
  } else {
    sel.innerHTML = '<option value="">Cap exercici registrat</option>';
    renderBpmChart($('chart-bpm'), []);
  }

  renderKeysHeatmap($('chart-keys'), catalog.keys, state.keyStats);

  // Recent history
  const recent = state.sessions.slice(0, 15);
  const rEmoji = { green: '🟢', yellow: '🟡', red: '🔴' };
  $('history-list').innerHTML = recent.length
    ? recent.map((s) => `
      <div class="history-row">
        <div>
          <strong>${rEmoji[s.rating] || '•'} ${s.title}</strong>
          ${s.variation ? `<span class="muted-sm"> · ${s.variation}</span>` : ''}
          ${s.key ? `<span class="badge badge-purple" style="margin-left:6px">${s.key}</span>` : ''}
        </div>
        <div class="muted-sm"><strong>${s.bpm} BPM</strong> · ${s.date.slice(0, 10)}</div>
      </div>
    `).join('')
    : '<p class="muted-sm">Encara no has registrat cap sessió. Comença una rutina a "Avui" i marca 🟢/🟡/🔴 al Faristol!</p>';
}

// ==================== VIEW 5: LIBRARY & SETTINGS ====================
function bindLibraryEvents() {
  const dz = $('bulk-dropzone');
  const handleFiles = async (fileList) => {
    let matched = 0;
    for (const file of fileList) {
      if (!file.name.toLowerCase().endsWith('.pdf')) continue;
      const bookId = matchBookIdForFile(file.name, catalog.books);
      if (bookId) {
        await savePdfToDB(bookId, file);
        viewer.invalidateBook(bookId);
        matched++;
      } else {
        showToast(`⚠️ No s'ha reconegut automàticament "${file.name}". Assigna'l manualment a la seva targeta.`);
      }
    }
    if (matched > 0) {
      await refreshStoredPdfs();
      renderLibrary();
      renderLabRoutine();
      showToast(`✅ ${matched} PDF(s) guardats en local per a ús offline!`);
    }
  };

  $('bulk-pdf-input').addEventListener('change', (e) => {
    handleFiles(e.target.files);
    e.target.value = '';
  });

  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });

  // Settings
  $('setting-transpose').addEventListener('change', (e) => {
    state.settings.transpose = e.target.value;
    saveState(state);
    syncSettingsUI();
    audio.updateDronePitch($('drone-note').value, state.settings.transpose);
    showToast(`🎺 Drone configurat en ${state.settings.transpose === 'Bb' ? 'Trompeta Sib' : 'So Real (Do)'}.`);
  });

  $('btn-apply-char-offset').addEventListener('click', () => {
    const p = Number($('setting-char-start').value);
    if (!p || p < 1 || p > 286) return;
    applyCharStartOffset(p, true);
    renderTree();
    showToast(`📌 Estudis Característics recalibrats des de la pàgina ${p}.`);
  });

  $('btn-export-json').addEventListener('click', () => {
    exportStateJSON(state);
    showToast('⬇ Còpia de seguretat exportada.');
  });

  $('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      state = { ...loadState(), ...parsed };
      saveState(state);
      applyCharStartOffset(state.settings.charStartPage || 196, false);
      syncSettingsUI();
      renderLabRoutine();
      renderFiveWeeksUI();
      renderTree();
      renderStats();
      showToast('⬆ Progrés importat correctament!');
    } catch {
      showToast('❌ Fitxer JSON no vàlid.');
    }
    e.target.value = '';
  });

  $('btn-reset-data').addEventListener('click', () => {
    if (!confirm('Segur que vols esborrar el progrés i historial? Els PDFs carregats es mantindran intactes.')) return;
    state = resetProgressState(state);
    renderLabRoutine();
    renderFiveWeeksUI();
    renderTree();
    renderStats();
    showToast('Progrés reiniciat.');
  });
}

function syncSettingsUI() {
  $('setting-transpose').value = state.settings.transpose || 'Bb';
  $('drone-transp-lbl').textContent = state.settings.transpose === 'Bb' ? 'Sib' : 'Do';
  $('setting-char-start').value = state.settings.charStartPage || 196;
  $('chk-free-unlock').checked = !!state.settings.freeUnlockBosses;
}

function renderLibrary() {
  $('books-grid').innerHTML = catalog.books.map((book) => {
    const stored = storedBooksMap.get(book.id);
    const sizeMb = stored ? (stored.size / (1024 * 1024)).toFixed(1) + ' MB' : '';
    return `
      <div class="book-card ${stored ? 'loaded' : ''}">
        <div>
          <div class="ex-card-head">
            <div class="ex-card-title">${book.title}</div>
            <span class="badge ${stored ? 'badge-green' : 'badge-muted'}">${stored ? '✓ Carregat' : 'Pendent'}</span>
          </div>
          <p class="muted-sm" style="margin-top:6px">${book.description}</p>
          ${stored ? `<p class="muted-sm" style="margin-top:6px;color:var(--green)">Fitxer: ${stored.name} (${sizeMb})</p>` : ''}
        </div>
        <div class="btn-row">
          <label class="btn btn-secondary btn-sm">
            ${stored ? 'Substituir PDF' : 'Carregar PDF'}
            <input type="file" data-book-upload="${book.id}" accept="application/pdf" hidden />
          </label>
          ${stored ? `<button class="btn btn-ghost btn-sm" data-book-del="${book.id}">Esborrar</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  $('books-grid').querySelectorAll('[data-book-upload]').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const bid = inp.dataset.bookUpload;
      await savePdfToDB(bid, file);
      viewer.invalidateBook(bid);
      await refreshStoredPdfs();
      renderLibrary();
      renderLabRoutine();
      showToast(`✅ "${file.name}" assignat i guardat offline.`);
      e.target.value = '';
    });
  });

  $('books-grid').querySelectorAll('[data-book-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const bid = btn.dataset.bookDel;
      await deletePdfFromDB(bid);
      viewer.invalidateBook(bid);
      await refreshStoredPdfs();
      renderLibrary();
      showToast('PDF eliminat de la memòria local.');
    });
  });
}

// ==================== KEYBOARD / PEDAL SHORTCUTS ====================
function bindKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    if (!$('view-stand').classList.contains('active')) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

    if (e.code === 'Space') {
      e.preventDefault();
      $('btn-metro-toggle').click();
    } else if (e.key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault();
      $('btn-next-ex').click();
    } else if (e.key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault();
      $('btn-prev-ex').click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      viewer.stepPage(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      viewer.stepPage(-1);
    } else if (e.key.toLowerCase() === 'd') {
      $('btn-drone-toggle').click();
    } else if (e.key.toLowerCase() === 'r') {
      $('btn-rest-toggle').click();
    }
  });
}

// ==================== HELPERS ====================
function formatMMSS(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function showToast(msg) {
  const box = $('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

init();
