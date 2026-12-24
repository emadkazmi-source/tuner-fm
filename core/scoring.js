/**
 * TUNER.FM Real-Time Local Scoring Engine
 * Exact client-side weighted distance formula from the prototype spec.
 */

import { sanitizeDials } from "./constants.js";

/**
 * Compute match score, raw penalty, per-axis normalized deltas, and absolute differences.
 *
 * penalty =
 *   0.24 * (|track.dna.genreVibe - dial.genreVibe| / 100) +
 *   0.20 * (|track.dna.texture    - dial.texture|    / 100) +
 *   0.24 * (|track.dna.bpm        - dial.bpm|        / 90)  +
 *   0.18 * (|track.dna.energy     - dial.energy|     / 100) +
 *   0.14 * (|track.dna.obscurity  - dial.obscurity|  / 100)
 *
 * matchScore = clamp(42, 99, round((1 - penalty) * 104))
 */
export function computeTrackMatch(track, rawDials) {
  const dials = sanitizeDials(rawDials);
  const dna = track.dna;

  const absDiffs = {
    genreVibe: Math.abs(dna.genreVibe - dials.genreVibe),
    texture: Math.abs(dna.texture - dials.texture),
    bpm: Math.abs(dna.bpm - dials.bpm),
    energy: Math.abs(dna.energy - dials.energy),
    obscurity: Math.abs(dna.obscurity - dials.obscurity),
  };

  const deltas = {
    genreVibe: absDiffs.genreVibe / 100,
    texture: absDiffs.texture / 100,
    bpm: absDiffs.bpm / 90,
    energy: absDiffs.energy / 100,
    obscurity: absDiffs.obscurity / 100,
  };

  const penalty =
    0.24 * deltas.genreVibe +
    0.20 * deltas.texture +
    0.24 * deltas.bpm +
    0.18 * deltas.energy +
    0.14 * deltas.obscurity;

  const matchScore = Math.max(42, Math.min(99, Math.round((1 - penalty) * 104)));

  return {
    matchScore,
    penalty,
    deltas,
    absDiffs,
    reason: buildMatchReason(track, dials, deltas, absDiffs),
  };
}

function describeAxisMatch(axisId, track, deltas, absDiffs) {
  const dna = track.dna;
  switch (axisId) {
    case "bpm": {
      const measured = track.provenance?.bpmSource === "deezer_measured";
      if (absDiffs.bpm <= 6) {
        return measured ? `Locks ${dna.bpm} BPM` : `Near ${dna.bpm} BPM`;
      }
      return `${dna.bpm} BPM`;
    }
    case "genreVibe":
      if (dna.genreVibe <= 30) return "Organic / Guitar";
      if (dna.genreVibe >= 70) return "Electronic / Synth";
      return "Genre-Bridge Blend";
    case "texture":
      if (dna.texture <= 32) return "Beat-Driven";
      if (dna.texture >= 68) return "Atmospheric Drift";
      return "Balanced Texture";
    case "energy":
      if (dna.energy <= 35) return "Chill / Intimate";
      if (dna.energy >= 70) return "Driving Energy";
      return "Warm Mid-Energy";
    case "obscurity":
      if (dna.obscurity >= 68) return "Deep Cut";
      if (dna.obscurity <= 35) return "Familiar Anchor";
      return "Mixed Crate";
    default:
      return deltas[axisId] < 0.2 ? "Tight Match" : "";
  }
}

/**
 * Generates a concise, transparent human-readable match reason combining the closest
 * dimension with the track's tactile texture label or second-closest dimension.
 */
export function buildMatchReason(track, dials, deltas, absDiffs) {
  const weightedCloseness = [
    { id: "bpm", norm: deltas.bpm, weight: 0.24 },
    { id: "genreVibe", norm: deltas.genreVibe, weight: 0.24 },
    { id: "texture", norm: deltas.texture, weight: 0.20 },
    { id: "energy", norm: deltas.energy, weight: 0.18 },
    { id: "obscurity", norm: deltas.obscurity, weight: 0.14 },
  ].sort((a, b) => a.norm - b.norm);

  const primary = weightedCloseness[0];
  const secondary = weightedCloseness[1];
  const labelA = describeAxisMatch(primary.id, track, deltas, absDiffs);

  if (track.tags?.textureLabel && primary.id !== "texture") {
    return `${labelA} + ${track.tags.textureLabel}`;
  }
  const labelB = describeAxisMatch(secondary.id, track, deltas, absDiffs);
  return `${labelA} + ${labelB}`;
}

/**
 * Score, filter, and deterministically rank the candidate catalog.
 */
export function rankCatalog(tracks, rawDials, options = {}) {
  const { limit = 10, discoveryOnly = false } = options;
  const dials = sanitizeDials(rawDials);

  const filtered = discoveryOnly
    ? tracks.filter((t) => !t.inUserLibrary)
    : tracks;

  const scored = filtered.map((track) => ({
    track,
    ...computeTrackMatch(track, dials),
  }));

  scored.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    if (a.penalty !== b.penalty) return a.penalty - b.penalty;
    return a.track.title.localeCompare(b.track.title);
  });

  return {
    totalCandidates: filtered.length,
    matches: scored.slice(0, limit),
    allScored: scored,
  };
}

export function getScoreBucket(matchScore) {
  if (matchScore >= 90) return "90+";
  if (matchScore >= 75) return "75–89";
  return "<75";
}
