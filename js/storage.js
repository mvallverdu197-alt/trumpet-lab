// Local storage for progress/settings (localStorage) + PDF binaries (IndexedDB)
const STATE_KEY = 'trumpet_lab_state_v1';
const DB_NAME = 'TrumpetLabDB';
const DB_VERSION = 1;
const PDF_STORE = 'pdfs';

const DEFAULT_STATE = {
  progress: {},      // { [exId]: { targetBpm, bestBpm, streakGreen, lastPlayed, variationIdx, history: [], completedFragments: [] } }
  overrides: {},     // { [exId]: { page, rotation } }
  sessions: [],      // [{ date, exId, title, pillar, bpm, rating, key, variation, durationMin }]
  keyStats: {},      // { Do: 3, Sol: 1, ... }
  fiveWeeks: {
    currentWeek: 1,
    dose: 'reentry',
    warmupChecked: [],
    completedSteps: {}
  },
  settings: {
    transpose: 'Bb',
    freeUnlockBosses: false,
    charStartPage: 196,
    defaultRestSec: 35
  }
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      fiveWeeks: { ...DEFAULT_STATE.fiveWeeks, ...(parsed.fiveWeeks || {}) },
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state) {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

export function resetProgressState(state) {
  const fresh = structuredClone(DEFAULT_STATE);
  fresh.settings = { ...state.settings };
  fresh.overrides = { ...state.overrides };
  saveState(fresh);
  return fresh;
}

export function exportStateJSON(state) {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `trumpet-lab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- IndexedDB for PDFs ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_STORE)) {
        db.createObjectStore(PDF_STORE, { keyPath: 'bookId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePdfToDB(bookId, file) {
  const db = await openDB();
  const buffer = await file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).put({
      bookId,
      name: file.name,
      size: file.size,
      updatedAt: Date.now(),
      data: buffer
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPdfFromDB(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readonly');
    const req = tx.objectStore(PDF_STORE).get(bookId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function deletePdfFromDB(bookId) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).delete(bookId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listStoredPdfs() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readonly');
    const req = tx.objectStore(PDF_STORE).getAll();
    req.onsuccess = () => {
      const items = (req.result || []).map(({ bookId, name, size, updatedAt }) => ({
        bookId, name, size, updatedAt
      }));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export function matchBookIdForFile(filename, books) {
  const lower = filename.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Check specific books first (Arban III, Escales Arban 2, etc.)
  const ordered = [
    ...books.filter((b) => b.id !== 'arban-orti'),
    ...books.filter((b) => b.id === 'arban-orti')
  ];
  for (const book of ordered) {
    const excl = (book.excludePatterns || []).some((p) =>
      lower.includes(p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    );
    if (excl) continue;
    const hit = (book.matchPatterns || []).some((p) =>
      lower.includes(p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    );
    if (hit) return book.id;
  }
  return null;
}
