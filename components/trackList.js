/**
 * Live Matches Queue Component
 * Renders ranked tracks with animated score badges, Blind Mode support,
 * local Hit/Miss hypothesis bucket tracker, and expandable Track DNA panels
 * with amber dial-target needle markers and source provenance.
 */

import { summarizeValidationLog } from "../core/storage.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function scoreToneClass(score) {
  if (score >= 90) return "score-high";
  if (score >= 75) return "score-mid";
  return "";
}

function pctForBar(val, min = 0, max = 100) {
  return Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
}

function formatProvenance(provenance) {
  const bpmLbl = provenance?.bpmSource === "deezer_measured" ? "Deezer measured BPM" : "Curated fallback BPM";
  const energyLbl = provenance?.energySource === "deezer_gain_blend" ? "Deezer dB gain blend" : "Editorial energy";
  const obsLbl = provenance?.obscuritySource === "deezer_rank" ? "Deezer inverse rank" : "Estimated rarity";
  const tagsLbl = provenance?.tagsSource === "musicbrainz_cc0" ? "MusicBrainz CC0 tags" : "Editorial tags";
  return `Sources: ${bpmLbl} · ${energyLbl} · ${obsLbl} · ${tagsLbl}`;
}

export function createTrackList(callbacks) {
  const listEl = document.getElementById("track-list");
  const sessionCheckEl = document.getElementById("session-check-bar");
  const expandedIds = new Set();
  const revealedInBlindIds = new Set();
  const lastScores = new Map();

  function renderSessionCheck(validationLog) {
    const summary = summarizeValidationLog(validationLog);
    sessionCheckEl.innerHTML = "";

    if (summary.total === 0) {
      sessionCheckEl.innerHTML = `
        <span><strong>Self-Test Log:</strong> Listen &amp; tap <code>Hit</code> or <code>Miss</code> on tracks to check if higher match scores actually fit your ears (stored locally only).</span>
      `;
      return;
    }

    const bucketHtml = ["90+", "75–89", "<75"]
      .map((key) => {
        const b = summary.buckets[key];
        const cls = key === "90+" ? "is-sage" : key === "75–89" ? "is-amber" : "";
        const val = b.total > 0 ? `${b.rate}% (${b.hits}/${b.total})` : "—";
        return `<span class="bucket-pill ${cls}">${key}: <strong>${val}</strong></span>`;
      })
      .join("");

    sessionCheckEl.innerHTML = `
      <div class="session-check-buckets">
        <span class="silkscreen-label-sm" style="margin:0;">Hit Rate</span>
        ${bucketHtml}
        <span class="bucket-pill">Overall: <strong>${summary.overallRate}% (${summary.hits}/${summary.total})</strong></span>
      </div>
      <button type="button" class="link-btn" id="clear-validation-btn">Clear Log</button>
    `;

    sessionCheckEl.querySelector("#clear-validation-btn")?.addEventListener("click", () => {
      callbacks.onClearValidationLog?.();
    });
  }

  function render(matches, state) {
    const {
      dials,
      playingTrackId,
      isPlaying,
      blindMode,
      validationLog,
    } = state;

    renderSessionCheck(validationLog);

    const voteMap = new Map();
    for (const entry of validationLog || []) {
      voteMap.set(entry.trackId, entry.verdict);
    }

    if (!matches.length) {
      listEl.innerHTML = `<div class="catalog-loading">No matching tracks found with the current filter.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();

    matches.forEach((entry, idx) => {
      const { track, matchScore, absDiffs, reason } = entry;
      const rank = String(idx + 1).padStart(2, "0");
      const isThisPlaying = playingTrackId === track.id && isPlaying;
      const isThisCurrent = playingTrackId === track.id;
      const isExpanded = expandedIds.has(track.id);
      const verdict = voteMap.get(track.id) || null;
      const isMasked = blindMode && !verdict && !revealedInBlindIds.has(track.id) && !isExpanded;

      const prevScore = lastScores.get(track.id);
      const scoreChanged = prevScore !== undefined && prevScore !== matchScore;
      lastScores.set(track.id, matchScore);

      const card = document.createElement("article");
      card.className = `track-card${isThisPlaying ? " is-playing" : ""}${isExpanded ? " is-expanded" : ""}`;
      card.setAttribute("role", "listitem");
      card.dataset.trackId = track.id;

      const row = document.createElement("div");
      row.className = "track-row";

      const artSrc = track.artworkUrl || "";
      const bpmLabel = track.rawBpm ? `${track.dna.bpm} BPM` : `~${track.dna.bpm} BPM`;

      row.innerHTML = `
        <span class="track-rank">${rank}</span>
        <div class="track-art-wrap">
          ${artSrc ? `<img class="track-art" src="${escapeHtml(artSrc)}" alt="" loading="lazy" />` : ""}
          ${isThisPlaying ? `<div class="eq-overlay" aria-hidden="true"><span class="eq-bar"></span><span class="eq-bar"></span><span class="eq-bar"></span></div>` : ""}
        </div>
        <button
          type="button"
          class="row-play-btn"
          aria-label="${isThisPlaying ? `Pause ${escapeHtml(track.title)}` : `Play 30-second preview of ${escapeHtml(track.title)}`}"
          title="${isThisPlaying ? "Pause preview" : "Play 30s preview"}"
        >${isThisPlaying ? "⏸" : "▶"}</button>
        <div class="track-main">
          <div class="track-title-line">
            <h3 class="track-title">${escapeHtml(track.title)}</h3>
            ${track.inUserLibrary && !isMasked ? `<span class="lib-tag" title="Present in seed_library.json">Library</span>` : ""}
          </div>
          <div class="track-artist">${escapeHtml(track.artist)}${track.releaseYear ? ` · ${escapeHtml(track.releaseYear)}` : ""} · ${escapeHtml(track.duration)}</div>
        </div>
        <div class="track-reason-col">
          ${
            isMasked
              ? `<div class="blind-mask">Blind mode — listen &amp; vote first</div>`
              : `<div class="track-spec">${escapeHtml(bpmLabel)} · ${escapeHtml(track.tags?.textureLabel || "")}</div>
                 <div class="track-reason">${escapeHtml(reason)}</div>`
          }
        </div>
        <div class="vote-inline" role="group" aria-label="Rate ${escapeHtml(track.title)}">
          <button type="button" class="vote-btn vote-hit${verdict === "hit" ? " is-active" : ""}" data-vote="hit" title="Sounds right for this dial">Hit</button>
          <button type="button" class="vote-btn vote-miss${verdict === "miss" ? " is-active" : ""}" data-vote="miss" title="Feels off for this dial">Miss</button>
        </div>
        <div class="score-badge ${isMasked ? "score-blind" : scoreToneClass(matchScore)}${scoreChanged && !isMasked ? " is-pulse" : ""}" title="${isMasked ? "Hidden in Blind Mode" : `Match score: ${matchScore}%`}">
          ${isMasked ? "••%" : `${matchScore}%`}
        </div>
        <button
          type="button"
          class="expand-btn"
          aria-expanded="${String(isExpanded)}"
          aria-label="${isExpanded ? "Collapse" : "Expand"} Track DNA for ${escapeHtml(track.title)}"
          title="${isExpanded ? "Hide Track DNA" : "Inspect Track DNA"}"
        >▾</button>
      `;

      // Bind row interactions
      row.querySelector(".row-play-btn").addEventListener("click", () => {
        callbacks.onPlayToggle?.(entry);
      });

      row.querySelectorAll("[data-vote]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const v = btn.dataset.vote;
          revealedInBlindIds.add(track.id);
          callbacks.onVote?.(entry, v);
        });
      });

      row.querySelector(".expand-btn").addEventListener("click", () => {
        if (expandedIds.has(track.id)) {
          expandedIds.delete(track.id);
        } else {
          expandedIds.add(track.id);
          revealedInBlindIds.add(track.id);
        }
        callbacks.onToggleExpand?.();
      });

      card.appendChild(row);

      if (isExpanded) {
        const panel = document.createElement("div");
        panel.className = "track-dna-panel";

        const dnaRows = [
          {
            label: "Vibe Spectrum",
            value: track.dna.genreVibe,
            target: dials.genreVibe,
            min: 0,
            max: 100,
            display: `${track.dna.genreVibe}`,
            delta: `Δ${Math.round(absDiffs.genreVibe)}`,
            close: absDiffs.genreVibe <= 15,
          },
          {
            label: "Texture Blend",
            value: track.dna.texture,
            target: dials.texture,
            min: 0,
            max: 100,
            display: `${track.dna.texture}`,
            delta: `Δ${Math.round(absDiffs.texture)}`,
            close: absDiffs.texture <= 15,
          },
          {
            label: "BPM / Tempo",
            value: track.dna.bpm,
            target: dials.bpm,
            min: 70,
            max: 160,
            display: `${track.dna.bpm}`,
            delta: `Δ${Math.round(absDiffs.bpm)}`,
            close: absDiffs.bpm <= 10,
          },
          {
            label: "Energy / Mood",
            value: track.dna.energy,
            target: dials.energy,
            min: 0,
            max: 100,
            display: `${track.dna.energy}`,
            delta: `Δ${Math.round(absDiffs.energy)}`,
            close: absDiffs.energy <= 15,
          },
          {
            label: "Obscurity Index",
            value: track.dna.obscurity,
            target: dials.obscurity,
            min: 0,
            max: 100,
            display: `${track.dna.obscurity}`,
            delta: `Δ${Math.round(absDiffs.obscurity)}`,
            close: absDiffs.obscurity <= 15,
          },
          {
            label: "Acousticness",
            value: track.dna.acousticness,
            target: null,
            min: 0,
            max: 100,
            display: `${track.dna.acousticness}`,
            delta: "ref",
            close: false,
            accent: true,
          },
        ];

        const barsHtml = dnaRows
          .map((b) => {
            const fillPct = pctForBar(b.value, b.min, b.max).toFixed(1);
            const needleHtml =
              b.target !== null
                ? `<span class="dna-target-needle" style="left:${pctForBar(b.target, b.min, b.max).toFixed(1)}%" title="Your dial target: ${b.target}"></span>`
                : "";
            const fillClass = b.close ? "is-close" : b.accent ? "is-accent" : "";
            return `
              <div class="dna-bar-row">
                <span class="dna-bar-label">${b.label}</span>
                <div class="dna-bar-track">
                  <div class="dna-bar-fill ${fillClass}" style="width:${fillPct}%"></div>
                  ${needleHtml}
                </div>
                <span class="dna-bar-val">${b.display}<span class="dna-bar-delta">${b.delta}</span></span>
              </div>
            `;
          })
          .join("");

        const editorialHtml = (track.tags?.editorial || [])
          .map((t) => `<span class="dna-tag is-editorial">${escapeHtml(t)}</span>`)
          .join("");

        const communityHtml = (track.tags?.lastfm || [])
          .map((t) => `<span class="dna-tag">${escapeHtml(t)}</span>`)
          .join("");

        const measuredNote = track.rawBpm
          ? `Raw measured BPM: ${track.rawBpm}${track.rawGainDb !== null ? ` · Gain: ${track.rawGainDb} dB` : ""}${track.rawDeezerRank ? ` · Deezer rank: ${track.rawDeezerRank.toLocaleString()}` : ""}`
          : "Raw BPM unavailable from Deezer; using curated fallback tempo.";

        const ytLabel = track.videoId ? "▶ Open in YT Music" : "▶ Search on YT Music";

        panel.innerHTML = `
          <div class="dna-bars">
            ${barsHtml}
            <div class="dna-legend">
              <span class="needle-swatch" aria-hidden="true"></span>
              <span>Amber needle = your current dial target · ${escapeHtml(measuredNote)}</span>
            </div>
          </div>

          <div class="dna-details">
            <div>
              <div class="tag-group">
                <span class="silkscreen-label-sm">Editorial Taxonomy</span>
                <div class="tag-list">${editorialHtml}</div>
              </div>
              <div class="tag-group">
                <span class="silkscreen-label-sm">Community Folksonomy Tags</span>
                <div class="tag-list">${communityHtml}</div>
              </div>
              <div class="provenance-line">${escapeHtml(formatProvenance(track.provenance))}</div>
            </div>

            <div class="dna-actions">
              <a
                class="btn btn-primary btn-sm"
                href="${escapeHtml(track.ytMusicUrl)}"
                target="_blank"
                rel="noopener noreferrer"
              >${ytLabel}</a>
              ${
                track.appleMusicUrl
                  ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(track.appleMusicUrl)}" target="_blank" rel="noopener noreferrer">Apple Music Preview Source</a>`
                  : ""
              }
              <button type="button" class="btn btn-ghost btn-sm" data-dna-play>
                ${isThisCurrent && isPlaying ? "⏸ Pause Preview" : "▶ Play 30s Preview"}
              </button>
            </div>
          </div>
        `;

        panel.querySelector("[data-dna-play]").addEventListener("click", () => {
          callbacks.onPlayToggle?.(entry);
        });

        card.appendChild(panel);
      }

      frag.appendChild(card);
    });

    listEl.innerHTML = "";
    listEl.appendChild(frag);
  }

  return {
    render,
    clearBlindReveals() {
      revealedInBlindIds.clear();
    },
  };
}
