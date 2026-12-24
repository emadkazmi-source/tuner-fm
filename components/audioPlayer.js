/**
 * Persistent Hi-Fi Now Playing Audio Deck
 * Streams real 30-second AAC/M4A previews directly from Apple's public CDN
 * (`audio-ssl.itunes.apple.com`) with scrub bar, volume, Prev/Next, Auto-Advance,
 * Audition Top 5 mode, and synced Hit/Miss hypothesis voting.
 */

function formatSeconds(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function createAudioPlayer(callbacks) {
  const bar = document.getElementById("now-playing-bar");
  const artEl = document.getElementById("np-art");
  const artPlaceholder = document.getElementById("np-art-placeholder");
  const titleEl = document.getElementById("np-title");
  const artistEl = document.getElementById("np-artist");
  const prevBtn = document.getElementById("np-prev-btn");
  const playBtn = document.getElementById("np-play-btn");
  const nextBtn = document.getElementById("np-next-btn");
  const autoBtn = document.getElementById("np-auto-btn");
  const timeCurrEl = document.getElementById("np-time-current");
  const timeTotalEl = document.getElementById("np-time-total");
  const scrubEl = document.getElementById("np-scrub");
  const volEl = document.getElementById("np-volume");
  const hitBtn = document.getElementById("np-hit-btn");
  const missBtn = document.getElementById("np-miss-btn");

  const audio = new Audio();
  audio.preload = "none";
  audio.volume = Number(volEl.value || 0.82);

  let currentTrack = null;
  let currentScoreEntry = null;
  let queueEntries = [];
  let autoAdvance = true;
  let auditionLimit = null; // e.g. 5 when running "Audition Top 5"
  let isSeeking = false;
  let lastReportedTrackId = null;
  let lastReportedPlaying = false;

  function syncVoteButtons(verdict) {
    hitBtn.classList.toggle("is-active", verdict === "hit");
    missBtn.classList.toggle("is-active", verdict === "miss");
  }

  function updateTransportState(emitChange = true) {
    const hasTrack = Boolean(currentTrack);
    playBtn.disabled = !hasTrack;
    scrubEl.disabled = !hasTrack;
    hitBtn.disabled = !hasTrack;
    missBtn.disabled = !hasTrack;

    const idx = queueEntries.findIndex((e) => e.track.id === currentTrack?.id);
    prevBtn.disabled = !hasTrack || queueEntries.length === 0 || idx <= 0;
    nextBtn.disabled = !hasTrack || queueEntries.length === 0 || (idx >= 0 && idx >= queueEntries.length - 1);

    const playing = hasTrack && !audio.paused && !audio.ended;
    playBtn.textContent = playing ? "⏸" : "▶";
    playBtn.setAttribute("aria-label", playing ? "Pause preview" : "Play preview");
    bar.classList.toggle("is-idle", !hasTrack);

    const nextId = currentTrack?.id || null;
    if (emitChange && (nextId !== lastReportedTrackId || playing !== lastReportedPlaying)) {
      lastReportedTrackId = nextId;
      lastReportedPlaying = playing;
      callbacks.onPlaybackChange?.(nextId, playing);
    } else if (!emitChange) {
      lastReportedTrackId = nextId;
      lastReportedPlaying = playing;
    }
  }

  function playEntry(entry, { isAudition = false, maxCount = null } = {}) {
    if (!entry || !entry.track?.previewUrl) {
      callbacks.onError?.("Preview URL unavailable for this track.");
      return;
    }

    if (isAudition) {
      auditionLimit = maxCount || 5;
      autoAdvance = true;
      autoBtn.classList.add("is-active");
      autoBtn.setAttribute("aria-pressed", "true");
    } else if (maxCount === null && auditionLimit !== null) {
      // keep existing audition mode only when advancing automatically
    }

    const sameTrack = currentTrack?.id === entry.track.id;
    currentScoreEntry = entry;
    currentTrack = entry.track;

    if (!sameTrack) {
      audio.src = currentTrack.previewUrl;
      audio.currentTime = 0;
      scrubEl.value = "0";
      timeCurrEl.textContent = "0:00";
      timeTotalEl.textContent = "0:30";
    }

    if (currentTrack.artworkUrl) {
      artEl.src = currentTrack.artworkUrl;
      artEl.alt = `${currentTrack.album} cover art`;
      artEl.hidden = false;
      artPlaceholder.hidden = true;
    } else {
      artEl.hidden = true;
      artPlaceholder.hidden = false;
    }

    const suffix = auditionLimit ? ` · Audition ${Math.min(queueEntries.findIndex((q) => q.track.id === currentTrack.id) + 1, auditionLimit)}/${auditionLimit}` : "";
    titleEl.textContent = currentTrack.title;
    artistEl.textContent = `${currentTrack.artist} — ${currentTrack.album}${suffix}`;

    syncVoteButtons(callbacks.getVoteForTrack?.(currentTrack.id) || null);

    audio.play().then(() => {
      updateTransportState();
    }).catch((err) => {
      // Autoplay policies or temporary CDN errors
      console.warn("Audio play warning:", err);
      updateTransportState();
      if (err?.name !== "AbortError") {
        callbacks.onError?.("Click Play to start audio preview in this browser.");
      }
    });
    updateTransportState();
  }

  function toggleTrack(entry) {
    auditionLimit = null;
    if (currentTrack?.id === entry.track.id) {
      if (audio.paused) {
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
      updateTransportState();
      return;
    }
    playEntry(entry, { isAudition: false });
  }

  function advanceBy(delta) {
    if (!queueEntries.length || !currentTrack) return;
    const idx = queueEntries.findIndex((e) => e.track.id === currentTrack.id);
    const nextIdx = idx < 0 ? 0 : idx + delta;
    if (auditionLimit !== null && nextIdx >= Math.min(auditionLimit, queueEntries.length)) {
      auditionLimit = null;
      callbacks.onInfo?.("Finished Audition Top 5 preview run.");
      updateTransportState();
      return;
    }
    if (nextIdx >= 0 && nextIdx < queueEntries.length) {
      playEntry(queueEntries[nextIdx], { isAudition: auditionLimit !== null, maxCount: auditionLimit });
    } else {
      updateTransportState();
    }
  }

  playBtn.addEventListener("click", () => {
    if (!currentTrack) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
    updateTransportState();
  });

  prevBtn.addEventListener("click", () => {
    auditionLimit = null;
    advanceBy(-1);
  });

  nextBtn.addEventListener("click", () => {
    advanceBy(1);
  });

  autoBtn.addEventListener("click", () => {
    autoAdvance = !autoAdvance;
    if (!autoAdvance) auditionLimit = null;
    autoBtn.classList.toggle("is-active", autoAdvance);
    autoBtn.setAttribute("aria-pressed", String(autoAdvance));
  });

  scrubEl.addEventListener("input", () => {
    isSeeking = true;
    timeCurrEl.textContent = formatSeconds(Number(scrubEl.value));
  });

  scrubEl.addEventListener("change", () => {
    if (Number.isFinite(audio.duration)) {
      audio.currentTime = Number(scrubEl.value);
    }
    isSeeking = false;
  });

  volEl.addEventListener("input", () => {
    audio.volume = Number(volEl.value);
  });

  hitBtn.addEventListener("click", () => {
    if (!currentScoreEntry) return;
    callbacks.onVote?.(currentScoreEntry, "hit");
  });

  missBtn.addEventListener("click", () => {
    if (!currentScoreEntry) return;
    callbacks.onVote?.(currentScoreEntry, "miss");
  });

  audio.addEventListener("loadedmetadata", () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : 30;
    scrubEl.max = String(dur);
    timeTotalEl.textContent = formatSeconds(dur);
  });

  audio.addEventListener("timeupdate", () => {
    if (isSeeking) return;
    scrubEl.value = String(audio.currentTime);
    timeCurrEl.textContent = formatSeconds(audio.currentTime);
  });

  audio.addEventListener("play", () => updateTransportState(true));
  audio.addEventListener("pause", () => updateTransportState(true));

  audio.addEventListener("ended", () => {
    if (autoAdvance) {
      advanceBy(1);
    } else {
      updateTransportState(true);
    }
  });

  audio.addEventListener("error", () => {
    callbacks.onError?.(`Could not stream preview for ${currentTrack?.title || "track"}.`);
    updateTransportState(true);
  });

  return {
    setQueue(entries) {
      queueEntries = entries;
      if (currentTrack) {
        const refreshed = entries.find((e) => e.track.id === currentTrack.id);
        if (refreshed) currentScoreEntry = refreshed;
      }
      updateTransportState(false);
    },
    toggleTrack,
    startAuditionTop(count = 5) {
      if (!queueEntries.length) return;
      playEntry(queueEntries[0], { isAudition: true, maxCount: count });
    },
    syncVote(trackId, verdict) {
      if (currentTrack?.id === trackId) syncVoteButtons(verdict);
    },
    getState() {
      return {
        trackId: currentTrack?.id || null,
        isPlaying: Boolean(currentTrack && !audio.paused && !audio.ended),
      };
    },
  };
}
