/**
 * Slide-Over Export Drawer ("Send Mix to YT Music")
 * Displays the generated ordered queue payload ready for `create_playlist()`
 * and `add_playlist_items()` in Stage 2 ytmusicapi integration.
 * Strictly zero outbound network calls in v1 prototype mode.
 */

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function createExportDrawer({ adapter, onToast }) {
  const openBtn = document.getElementById("open-export-btn");
  const closeBtn = document.getElementById("close-export-btn");
  const backdrop = document.getElementById("export-backdrop");
  const drawer = document.getElementById("export-drawer");
  const titleInput = document.getElementById("export-mix-title");
  const summaryStrip = document.getElementById("export-summary-strip");
  const previewList = document.getElementById("export-preview-list");
  const jsonOutput = document.getElementById("export-json-output");
  const simulateBtn = document.getElementById("simulate-sync-btn");
  const simulateResult = document.getElementById("simulate-result");
  const copyBtn = document.getElementById("copy-export-json-btn");
  const downloadBtn = document.getElementById("download-export-json-btn");

  let latestMatches = [];
  let latestDials = null;
  let latestPayloadString = "";

  function refreshPayload() {
    if (!latestDials) return;
    const mixTitle = titleInput.value.trim() || `TUNER.FM Mix — ${latestDials.bpm} BPM`;
    const payload = adapter.buildPlaylistPayload(mixTitle, latestMatches, latestDials);
    latestPayloadString = JSON.stringify(payload, null, 2);

    summaryStrip.textContent = `${latestMatches.length} tracks · ${latestDials.bpm} BPM · Vibe ${latestDials.genreVibe} · Texture ${latestDials.texture} · Energy ${latestDials.energy} · Obscurity ${latestDials.obscurity}`;

    previewList.innerHTML = latestMatches
      .map(
        (entry, i) => `
        <div class="export-preview-item">
          <span><strong class="mono">${String(i + 1).padStart(2, "0")}</strong> ${escapeHtml(entry.track.artist)} — ${escapeHtml(entry.track.title)}</span>
          <span class="mono" style="color:var(--amber-bright)">${entry.matchScore}%</span>
        </div>
      `
      )
      .join("");

    jsonOutput.textContent = latestPayloadString;
  }

  function open(matches, dials, suggestedTitle) {
    latestMatches = matches;
    latestDials = dials;
    titleInput.value = suggestedTitle || `TUNER.FM Mix — ${dials.bpm} BPM`;
    simulateResult.hidden = true;
    refreshPayload();
    backdrop.hidden = false;
    drawer.hidden = false;
    titleInput.focus();
  }

  function close() {
    backdrop.hidden = true;
    drawer.hidden = true;
  }

  titleInput.addEventListener("input", () => {
    simulateResult.hidden = true;
    refreshPayload();
  });

  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", close);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.hidden) close();
  });

  simulateBtn.addEventListener("click", () => {
    const fakeId = `SIM_PL_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    simulateResult.hidden = false;
    simulateResult.innerHTML = `Simulated sync complete (no API call sent). Mock playlist ID: <code class="mono">${fakeId}</code> with <strong>${latestMatches.length}</strong> queued tracks ready for Stage 2 <code>ytmusicapi</code>.`;
    onToast?.("Simulated YT Music playlist sync complete.");
  });

  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(latestPayloadString);
      onToast?.("Playlist JSON copied to clipboard.");
    } catch {
      onToast?.("Clipboard blocked — copy directly from the JSON box.", true);
    }
  });

  downloadBtn.addEventListener("click", () => {
    const blob = new Blob([latestPayloadString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tuner-fm-mix-${latestDials?.bpm || 115}bpm.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast?.("Downloaded mix payload JSON.");
  });

  return {
    openBtn,
    open,
    close,
    updateContext(matches, dials) {
      latestMatches = matches;
      latestDials = dials;
      if (!drawer.hidden) refreshPayload();
    },
  };
}
