/**
 * TUNER.FM v1 — Main Application Controller
 * Local-first, genre-less discovery powered by verified zero-auth public data
 * behind a clean MusicSourceAdapter abstraction.
 */

import { MockYtMusicAdapter } from "./adapters/mockYtMusicAdapter.js";
import { createAudioPlayer } from "./components/audioPlayer.js";
import { createExportDrawer } from "./components/exportDrawer.js";
import { mountRotaryDials } from "./components/rotaryDial.js";
import { createSnapshotBar } from "./components/snapshotBar.js";
import { createTrackList } from "./components/trackList.js";
import {
  DEFAULT_QUEUE_LIMIT,
  DIAL_CONFIGS,
  NEUTRAL_DIALS,
  dialsEqual,
} from "./core/constants.js";
import { rankCatalog } from "./core/scoring.js";
import {
  addSnapshot,
  clearValidationLog,
  deleteSnapshot,
  exportSnapshotsJson,
  importSnapshotsJson,
  loadSnapshotState,
  loadValidationLog,
  recordValidationVote,
  restoreSnapshotObject,
  saveLastDialState,
} from "./core/storage.js";

function showToast(message, isError = false, action = null) {
  const region = document.getElementById("toast-region");
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " is-error" : ""}`;

  const msgSpan = document.createElement("span");
  msgSpan.textContent = message;
  toast.appendChild(msgSpan);

  if (action && action.label && action.onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "link-btn";
    btn.style.color = "var(--amber-bright)";
    btn.textContent = action.label;
    btn.addEventListener("click", () => {
      action.onClick();
      toast.remove();
    });
    toast.appendChild(btn);
  }

  region.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, action ? 5000 : 3000);
}

function formatDeckSummary(dials) {
  if (dialsEqual(dials, NEUTRAL_DIALS)) {
    return `Neutral center · ${dials.bpm} BPM`;
  }
  return `Vibe ${dials.genreVibe} · Texture ${dials.texture} · ${dials.bpm} BPM · Energy ${dials.energy} · Obscurity ${dials.obscurity}`;
}

async function init() {
  if (typeof window !== "undefined") window.__TUNER_BOOTED__ = true;
  const adapter = new MockYtMusicAdapter();
  const meta = adapter.getAdapterMeta();

  // Badge explicitly identifies simulated YT Music bridge
  document.getElementById("prototype-badge").textContent = meta.label;

  // Restore local-only dial state & user snapshots (neutral on first visit)
  let snapshotState = loadSnapshotState();
  let dials = { ...snapshotState.lastDialState };
  let validationLog = loadValidationLog();
  let catalogTracks = [];
  let currentMatches = [];
  let queueLimit = DEFAULT_QUEUE_LIMIT;
  let discoveryOnly = false;
  let blindMode = false;
  let playingTrackId = null;
  let isPlaying = false;
  let rankRaf = null;
  let persistTimer = null;

  const deckSummaryEl = document.getElementById("deck-readout-summary");
  const queueStatusEl = document.getElementById("queue-status-meta");
  const resetBtn = document.getElementById("reset-neutral-btn");
  const auditionBtn = document.getElementById("audition-top5-btn");
  const blindBtn = document.getElementById("blind-mode-btn");
  const discoveryBtn = document.getElementById("discovery-only-btn");
  const limitBtns = Array.from(document.querySelectorAll(".seg-btn[data-limit]"));

  function schedulePersistDials() {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      snapshotState = saveLastDialState(dials);
    }, 120);
  }

  function getActiveSnapshotName() {
    const active = snapshotState.userSnapshots.find((s) => dialsEqual(s.dials, dials));
    return active ? active.name : null;
  }

  function getVoteForTrack(trackId) {
    return validationLog.find((e) => e.trackId === trackId)?.verdict || null;
  }

  const audioPlayer = createAudioPlayer({
    getVoteForTrack,
    onPlaybackChange(nextTrackId, nextIsPlaying) {
      playingTrackId = nextTrackId;
      isPlaying = nextIsPlaying;
      renderQueue();
    },
    onVote(entry, verdict) {
      handleVote(entry, verdict);
    },
    onInfo(msg) {
      showToast(msg);
    },
    onError(msg) {
      showToast(msg, true);
    },
  });

  const exportDrawer = createExportDrawer({
    adapter,
    onToast: (msg, isErr) => showToast(msg, isErr),
  });

  const trackList = createTrackList({
    onPlayToggle(entry) {
      audioPlayer.toggleTrack(entry);
    },
    onVote(entry, verdict) {
      handleVote(entry, verdict);
    },
    onToggleExpand() {
      renderQueue();
    },
    onClearValidationLog() {
      validationLog = clearValidationLog();
      audioPlayer.syncVote(playingTrackId, null);
      renderQueue();
      showToast("Cleared local Hit/Miss validation log.");
    },
  });

  function handleVote(entry, verdict) {
    const res = recordValidationVote({
      trackId: entry.track.id,
      title: entry.track.title,
      artist: entry.track.artist,
      verdict,
      matchScore: entry.matchScore,
      dials,
    });
    validationLog = res.log;
    audioPlayer.syncVote(entry.track.id, res.verdict);
    renderQueue();
  }

  function renderQueue() {
    if (!catalogTracks.length) return;
    const result = rankCatalog(catalogTracks, dials, {
      limit: queueLimit,
      discoveryOnly,
    });
    currentMatches = result.matches;

    const topScore = currentMatches[0]?.matchScore;
    queueStatusEl.textContent = blindMode
      ? `Top ${currentMatches.length} of ${result.totalCandidates} · Blind listening active`
      : `Top ${currentMatches.length} of ${result.totalCandidates} real tracks · Best match ${topScore}%`;

    audioPlayer.setQueue(currentMatches);
    exportDrawer.updateContext(currentMatches, dials);
    trackList.render(currentMatches, {
      dials,
      playingTrackId,
      isPlaying,
      blindMode,
      validationLog,
    });
  }

  function scheduleQueueRender() {
    if (rankRaf) return;
    rankRaf = requestAnimationFrame(() => {
      rankRaf = null;
      deckSummaryEl.textContent = formatDeckSummary(dials);
      snapshotBar.render(snapshotState.userSnapshots, dials);
      renderQueue();
    });
  }

  const dialDeck = mountRotaryDials(
    document.getElementById("dials-rack"),
    DIAL_CONFIGS,
    dials,
    (dialId, nextValue) => {
      dials = { ...dials, [dialId]: nextValue };
      schedulePersistDials();
      scheduleQueueRender();
    }
  );

  const snapshotBar = createSnapshotBar({
    onSave({ name, timeContext }) {
      try {
        const res = addSnapshot({ name, timeContext, dials });
        snapshotState = res.state;
        snapshotBar.render(snapshotState.userSnapshots, dials);
        showToast(`Saved “${res.snapshot.name}” locally.`);
      } catch (err) {
        showToast(err.message, true);
      }
    },
    onRecall(snap) {
      dials = { ...snap.dials };
      dialDeck.syncAll(dials, true);
      snapshotState = saveLastDialState(dials);
      deckSummaryEl.textContent = formatDeckSummary(dials);
      snapshotBar.render(snapshotState.userSnapshots, dials);
      renderQueue();
      showToast(`Recalled “${snap.name}”.`);
    },
    onDelete(snap) {
      const res = deleteSnapshot(snap.id);
      snapshotState = res.state;
      snapshotBar.render(snapshotState.userSnapshots, dials);
      showToast(`Deleted “${snap.name}”.`, false, {
        label: "Undo",
        onClick() {
          snapshotState = restoreSnapshotObject(res.removed);
          snapshotBar.render(snapshotState.userSnapshots, dials);
        },
      });
    },
    onExport() {
      const json = exportSnapshotsJson();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tuner_local_snapshots.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast("Exported local snapshots JSON.");
    },
    onImport(rawJson) {
      try {
        const res = importSnapshotsJson(rawJson, { mode: "merge" });
        snapshotState = res.state;
        dials = { ...snapshotState.lastDialState };
        dialDeck.syncAll(dials, true);
        deckSummaryEl.textContent = formatDeckSummary(dials);
        snapshotBar.render(snapshotState.userSnapshots, dials);
        renderQueue();
        showToast(`Imported ${res.importedCount} snapshot(s) locally.`);
      } catch (err) {
        showToast(err.message, true);
      }
    },
  });

  // Top-level controls
  resetBtn.addEventListener("click", () => {
    dials = { ...NEUTRAL_DIALS };
    dialDeck.syncAll(dials, true);
    snapshotState = saveLastDialState(dials);
    deckSummaryEl.textContent = formatDeckSummary(dials);
    snapshotBar.render(snapshotState.userSnapshots, dials);
    renderQueue();
    showToast("Dials reset to neutral center (saved snapshots kept).");
  });

  auditionBtn.addEventListener("click", () => {
    if (!currentMatches.length) return;
    audioPlayer.startAuditionTop(5);
    showToast("Auditioning Top 5 matches (30s previews with auto-advance).");
  });

  blindBtn.addEventListener("click", () => {
    blindMode = !blindMode;
    blindBtn.classList.toggle("is-active", blindMode);
    blindBtn.setAttribute("aria-pressed", String(blindMode));
    if (blindMode) trackList.clearBlindReveals();
    renderQueue();
    showToast(blindMode ? "Blind Mode on — judge by ears before revealing DNA." : "Blind Mode off — showing scores & tags.");
  });

  discoveryBtn.addEventListener("click", () => {
    discoveryOnly = !discoveryOnly;
    discoveryBtn.classList.toggle("is-active", discoveryOnly);
    discoveryBtn.setAttribute("aria-pressed", String(discoveryOnly));
    renderQueue();
  });

  limitBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      queueLimit = Number(btn.dataset.limit);
      limitBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
      renderQueue();
    });
  });

  exportDrawer.openBtn.addEventListener("click", () => {
    const activeName = getActiveSnapshotName();
    exportDrawer.open(
      currentMatches,
      dials,
      activeName ? `TUNER.FM — ${activeName}` : `TUNER.FM Mix — ${dials.bpm} BPM`
    );
  });

  // Initial UI paint
  deckSummaryEl.textContent = formatDeckSummary(dials);
  snapshotBar.render(snapshotState.userSnapshots, dials);

  // Load real enriched catalog via MusicSourceAdapter
  try {
    const [tracks, summary] = await Promise.all([
      adapter.getCandidateTracks(),
      adapter.getCatalogSummary(),
    ]);
    catalogTracks = tracks;
    const footerEl = document.getElementById("catalog-attribution");
    footerEl.innerHTML =
      `Loaded <strong>${summary.trackCount} real tracks</strong> (${summary.measuredBpmCount} Deezer-measured BPM, ${summary.musicbrainzTagCount} MusicBrainz CC0 tag sets). ` +
      `Audio previews (30s AAC) stream directly from the public <strong>iTunes Search API</strong>. ` +
      `All dial states, snapshots &amp; Hit/Miss logs remain <strong>100% local</strong> in your browser.`;
    renderQueue();
  } catch (err) {
    console.error("Failed to initialize catalog:", err);
    document.getElementById("track-list").innerHTML =
      `<div class="catalog-loading">Failed to load catalog JSON. Make sure you serve this folder over HTTP (e.g. <code>python3 -m http.server</code>).</div>`;
    queueStatusEl.textContent = "Catalog load error";
    showToast("Could not load catalog data.", true);
  }
}

init();
