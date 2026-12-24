/**
 * TUNER.FM Local-First Storage
 * All dial states, saved personal snapshots, and optional self-test Hit/Miss logs
 * live 100% locally in localStorage. Zero data leaves the device.
 */

import {
  NEUTRAL_DIALS,
  STORAGE_KEY_SNAPSHOTS,
  STORAGE_KEY_VALIDATION,
  TIME_CONTEXT_OPTIONS,
  sanitizeDials,
} from "./constants.js";
import { getScoreBucket } from "./scoring.js";

const memoryFallbackStore = new Map();
const memoryFallback = {
  getItem: (k) => (memoryFallbackStore.has(k) ? memoryFallbackStore.get(k) : null),
  setItem: (k, v) => memoryFallbackStore.set(k, String(v)),
  removeItem: (k) => memoryFallbackStore.delete(k),
};

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      const store = globalThis.localStorage;
      const probeKey = "__tuner_storage_probe__";
      store.setItem(probeKey, "1");
      store.removeItem(probeKey);
      return store;
    }
  } catch {
    return memoryFallback;
  }
  return memoryFallback;
}

export function createEmptySnapshotState() {
  return {
    lastDialState: { ...NEUTRAL_DIALS },
    userSnapshots: [],
  };
}

function sanitizeSnapshot(raw, fallbackIdx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 48) : "";
  if (!name) return null;
  const timeContext = TIME_CONTEXT_OPTIONS.includes(raw.timeContext)
    ? raw.timeContext
    : "Anytime";
  const id = typeof raw.id === "string" && raw.id.trim()
    ? raw.id.trim().slice(0, 64)
    : `snap_${Date.now()}_${fallbackIdx}`;
  const createdAt = typeof raw.createdAt === "string" && raw.createdAt.trim()
    ? raw.createdAt
    : new Date().toISOString();

  return {
    id,
    name,
    timeContext,
    dials: sanitizeDials(raw.dials),
    createdAt,
  };
}

export function loadSnapshotState(customStorage) {
  const store = getStorage(customStorage);
  if (!store) return createEmptySnapshotState();

  try {
    const raw = store.getItem(STORAGE_KEY_SNAPSHOTS);
    if (!raw) return createEmptySnapshotState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return createEmptySnapshotState();

    const lastDialState = sanitizeDials(parsed.lastDialState);
    const seenIds = new Set();
    const userSnapshots = [];
    if (Array.isArray(parsed.userSnapshots)) {
      parsed.userSnapshots.forEach((entry, idx) => {
        const clean = sanitizeSnapshot(entry, idx);
        if (clean && !seenIds.has(clean.id)) {
          seenIds.add(clean.id);
          userSnapshots.push(clean);
        }
      });
    }
    return { lastDialState, userSnapshots };
  } catch {
    return createEmptySnapshotState();
  }
}

export function saveSnapshotState(state, customStorage) {
  const store = getStorage(customStorage);
  const safeState = {
    lastDialState: sanitizeDials(state?.lastDialState),
    userSnapshots: Array.isArray(state?.userSnapshots)
      ? state.userSnapshots.map((s, i) => sanitizeSnapshot(s, i)).filter(Boolean)
      : [],
  };
  if (store) {
    try {
      store.setItem(STORAGE_KEY_SNAPSHOTS, JSON.stringify(safeState));
    } catch {
      memoryFallback.setItem(STORAGE_KEY_SNAPSHOTS, JSON.stringify(safeState));
    }
  }
  return safeState;
}

export function saveLastDialState(dials, customStorage) {
  const current = loadSnapshotState(customStorage);
  current.lastDialState = sanitizeDials(dials);
  return saveSnapshotState(current, customStorage);
}

export function addSnapshot({ name, timeContext = "Anytime", dials }, customStorage) {
  const trimmed = String(name || "").trim().slice(0, 48);
  if (!trimmed) {
    throw new Error("Please enter a name for this dial snapshot.");
  }
  const current = loadSnapshotState(customStorage);
  const snapshot = {
    id: `snap_${Math.floor(Date.now() / 1000)}_${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    timeContext: TIME_CONTEXT_OPTIONS.includes(timeContext) ? timeContext : "Anytime",
    dials: sanitizeDials(dials),
    createdAt: new Date().toISOString(),
  };
  current.userSnapshots.unshift(snapshot);
  current.lastDialState = sanitizeDials(dials);
  const saved = saveSnapshotState(current, customStorage);
  return { state: saved, snapshot };
}

export function deleteSnapshot(id, customStorage) {
  const current = loadSnapshotState(customStorage);
  const removed = current.userSnapshots.find((s) => s.id === id) || null;
  current.userSnapshots = current.userSnapshots.filter((s) => s.id !== id);
  const saved = saveSnapshotState(current, customStorage);
  return { state: saved, removed };
}

export function restoreSnapshotObject(snapshot, customStorage) {
  const current = loadSnapshotState(customStorage);
  if (!snapshot) return current;
  const clean = sanitizeSnapshot(snapshot);
  if (!clean) return current;
  if (!current.userSnapshots.some((s) => s.id === clean.id)) {
    current.userSnapshots.unshift(clean);
  }
  return saveSnapshotState(current, customStorage);
}

export function exportSnapshotsJson(customStorage) {
  const current = loadSnapshotState(customStorage);
  return JSON.stringify(current, null, 2);
}

export function importSnapshotsJson(rawJson, { mode = "merge" } = {}, customStorage) {
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON file. Could not parse snapshots.");
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.userSnapshots)) {
    throw new Error("Expected a JSON object with a 'userSnapshots' array.");
  }

  const incoming = parsed.userSnapshots
    .map((entry, idx) => sanitizeSnapshot(entry, idx))
    .filter(Boolean);

  if (incoming.length === 0 && parsed.userSnapshots.length > 0) {
    throw new Error("No valid snapshot entries found in the imported file.");
  }

  const current = loadSnapshotState(customStorage);
  let nextSnapshots;
  if (mode === "replace") {
    nextSnapshots = incoming;
  } else {
    const map = new Map();
    for (const s of incoming) map.set(s.id, s);
    for (const s of current.userSnapshots) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    nextSnapshots = Array.from(map.values());
  }

  const nextState = {
    lastDialState: parsed.lastDialState ? sanitizeDials(parsed.lastDialState) : current.lastDialState,
    userSnapshots: nextSnapshots,
  };
  return {
    state: saveSnapshotState(nextState, customStorage),
    importedCount: incoming.length,
  };
}

// ---------------------------------------------------------------------------
// Local Hypothesis Validation Log (Hit / Miss self-testing, 100% on-device)
// ---------------------------------------------------------------------------

export function loadValidationLog(customStorage) {
  const store = getStorage(customStorage);
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEY_VALIDATION);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordValidationVote({ trackId, title, artist, verdict, matchScore, dials }, customStorage) {
  const store = getStorage(customStorage);
  const log = loadValidationLog(customStorage);
  const existingIdx = log.findIndex((entry) => entry.trackId === trackId);

  let nextVerdict = verdict;
  if (existingIdx >= 0 && log[existingIdx].verdict === verdict) {
    // Clicking same vote toggles it off
    log.splice(existingIdx, 1);
    nextVerdict = null;
  } else {
    const entry = {
      trackId,
      title,
      artist,
      verdict,
      matchScore,
      bucket: getScoreBucket(matchScore),
      dials: sanitizeDials(dials),
      recordedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      log[existingIdx] = entry;
    } else {
      log.unshift(entry);
    }
  }

  if (store) {
    try {
      store.setItem(STORAGE_KEY_VALIDATION, JSON.stringify(log));
    } catch {
      memoryFallback.setItem(STORAGE_KEY_VALIDATION, JSON.stringify(log));
    }
  }
  return { log, verdict: nextVerdict };
}

export function clearValidationLog(customStorage) {
  const store = getStorage(customStorage);
  if (store) {
    try {
      store.removeItem(STORAGE_KEY_VALIDATION);
    } catch {
      memoryFallback.removeItem(STORAGE_KEY_VALIDATION);
    }
  }
  return [];
}

export function summarizeValidationLog(log) {
  const buckets = {
    "90+": { hits: 0, misses: 0, total: 0, rate: null },
    "75–89": { hits: 0, misses: 0, total: 0, rate: null },
    "<75": { hits: 0, misses: 0, total: 0, rate: null },
  };

  let totalHits = 0;
  let totalMisses = 0;

  for (const entry of log || []) {
    const b = buckets[entry.bucket] || buckets[getScoreBucket(entry.matchScore || 0)];
    if (!b) continue;
    if (entry.verdict === "hit") {
      b.hits += 1;
      totalHits += 1;
    } else if (entry.verdict === "miss") {
      b.misses += 1;
      totalMisses += 1;
    }
    b.total = b.hits + b.misses;
    b.rate = b.total > 0 ? Math.round((b.hits / b.total) * 100) : null;
  }

  return {
    total: totalHits + totalMisses,
    hits: totalHits,
    misses: totalMisses,
    overallRate: totalHits + totalMisses > 0 ? Math.round((totalHits / (totalHits + totalMisses)) * 100) : null,
    buckets,
  };
}
