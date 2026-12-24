import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { MockYtMusicAdapter } from "../adapters/mockYtMusicAdapter.js";
import { DIAL_CONFIGS, NEUTRAL_DIALS } from "../core/constants.js";
import { computeTrackMatch, rankCatalog } from "../core/scoring.js";
import {
  addSnapshot,
  clearValidationLog,
  deleteSnapshot,
  exportSnapshotsJson,
  importSnapshotsJson,
  loadSnapshotState,
  loadValidationLog,
  recordValidationVote,
  saveLastDialState,
  summarizeValidationLog,
} from "../core/storage.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const catalogData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/enriched_catalog.json"), "utf8")
);
const seedData = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../data/seed_library.json"), "utf8")
);

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("scoring formula matches spec exactly and clamps to [42, 99]", () => {
  const perfectTrack = {
    title: "Exact Match",
    dna: { genreVibe: 50, texture: 50, bpm: 115, energy: 50, obscurity: 50 },
    tags: { textureLabel: "Test" },
    provenance: { bpmSource: "deezer_measured" },
  };
  const perfect = computeTrackMatch(perfectTrack, NEUTRAL_DIALS);
  assert.equal(perfect.penalty, 0);
  assert.equal(perfect.matchScore, 99); // round(1.04 * 100) clamped to 99

  const maxDistTrack = {
    title: "Opposite",
    dna: { genreVibe: 100, texture: 100, bpm: 160, energy: 100, obscurity: 100 },
    tags: { textureLabel: "Test" },
  };
  const extreme = computeTrackMatch(maxDistTrack, {
    genreVibe: 0,
    texture: 0,
    bpm: 70,
    energy: 0,
    obscurity: 0,
  });
  assert.equal(Math.round(extreme.penalty * 1000) / 1000, 1);
  assert.equal(extreme.matchScore, 42); // clamped floor

  const midTrack = {
    title: "Mid",
    dna: { genreVibe: 38, texture: 52, bpm: 118, energy: 64, obscurity: 42 },
    tags: { textureLabel: "Shimmer Synth" },
  };
  const specDials = { genreVibe: 50, texture: 50, bpm: 115, energy: 50, obscurity: 50 };
  const expectedPenalty =
    0.24 * (12 / 100) +
    0.20 * (2 / 100) +
    0.24 * (3 / 90) +
    0.18 * (14 / 100) +
    0.14 * (8 / 100);
  const expectedScore = Math.max(42, Math.min(99, Math.round((1 - expectedPenalty) * 104)));
  const res = computeTrackMatch(midTrack, specDials);
  assert.ok(Math.abs(res.penalty - expectedPenalty) < 1e-12);
  assert.equal(res.matchScore, expectedScore);
});

test("storage initializes neutral with zero presets and isolates Reset from snapshots", () => {
  const store = createMemoryStorage();
  const initial = loadSnapshotState(store);
  assert.deepEqual(initial.lastDialState, NEUTRAL_DIALS);
  assert.deepEqual(initial.userSnapshots, []);

  const { snapshot } = addSnapshot(
    {
      name: "Rainy walk",
      timeContext: "Evening",
      dials: { genreVibe: 64, texture: 40, bpm: 108, energy: 45, obscurity: 72 },
    },
    store
  );
  assert.equal(snapshot.timeContext, "Evening");

  // Resetting dials to neutral must NOT delete userSnapshots
  const afterReset = saveLastDialState(NEUTRAL_DIALS, store);
  assert.deepEqual(afterReset.lastDialState, NEUTRAL_DIALS);
  assert.equal(afterReset.userSnapshots.length, 1);

  // Round-trip export/import JSON + reject malformed
  const exported = exportSnapshotsJson(store);
  const store2 = createMemoryStorage();
  const imported = importSnapshotsJson(exported, { mode: "merge" }, store2);
  assert.equal(imported.importedCount, 1);
  assert.equal(loadSnapshotState(store2).userSnapshots[0].name, "Rainy walk");

  assert.throws(() => importSnapshotsJson("{not-json", {}, store2));
  assert.throws(() => importSnapshotsJson('{"foo": 123}', {}, store2));

  // Corrupt storage falls back safely
  store2.setItem("tuner_local_snapshots", "corrupt!!");
  assert.deepEqual(loadSnapshotState(store2).lastDialState, NEUTRAL_DIALS);

  const deleted = deleteSnapshot(snapshot.id, store);
  assert.equal(deleted.state.userSnapshots.length, 0);
});

test("validation log tracks Hit/Miss rates by score bucket and toggles off cleanly", () => {
  const store = createMemoryStorage();
  recordValidationVote({ trackId: "a", title: "A", artist: "X", verdict: "hit", matchScore: 93, dials: NEUTRAL_DIALS }, store);
  recordValidationVote({ trackId: "b", title: "B", artist: "Y", verdict: "miss", matchScore: 81, dials: NEUTRAL_DIALS }, store);
  recordValidationVote({ trackId: "c", title: "C", artist: "Z", verdict: "hit", matchScore: 84, dials: NEUTRAL_DIALS }, store);
  const log = loadValidationLog(store);
  const summary = summarizeValidationLog(log);
  assert.equal(summary.total, 3);
  assert.equal(summary.hits, 2);
  assert.equal(summary.buckets["90+"].rate, 100);
  assert.equal(summary.buckets["75–89"].rate, 50);

  // Toggle same vote off
  const toggled = recordValidationVote({ trackId: "a", title: "A", artist: "X", verdict: "hit", matchScore: 93, dials: NEUTRAL_DIALS }, store);
  assert.equal(toggled.verdict, null);
  assert.equal(toggled.log.length, 2);

  assert.equal(clearValidationLog(store).length, 0);
});

test("enriched public catalog + adapter satisfy schema and responsive steering", async () => {
  const adapter = new MockYtMusicAdapter({ catalogData, seedData });
  const tracks = await adapter.getCandidateTracks();
  assert.ok(tracks.length >= 36, `Expected >= 36 real tracks, got ${tracks.length}`);

  const ids = new Set();
  for (const t of tracks) {
    assert.ok(!ids.has(t.id), `Duplicate track id: ${t.id}`);
    ids.add(t.id);
    assert.ok(t.previewUrl.startsWith("https://"), `Expected HTTPS previewUrl for ${t.title}`);
    assert.ok(t.ytMusicUrl.startsWith("https://music.youtube.com/"), `Invalid YT Music URL for ${t.title}`);
    assert.ok(t.dna.bpm >= 70 && t.dna.bpm <= 160, `BPM out of range for ${t.title}: ${t.dna.bpm}`);
    for (const cfg of DIAL_CONFIGS) {
      const v = t.dna[cfg.id];
      assert.ok(v >= cfg.min && v <= cfg.max, `${cfg.id} out of range for ${t.title}: ${v}`);
    }
  }

  // Sweeping dials must noticeably change the top-ranked tracks
  const organicSlow = rankCatalog(tracks, { genreVibe: 12, texture: 75, bpm: 80, energy: 25, obscurity: 65 }, { limit: 5 }).matches;
  const elecFast = rankCatalog(tracks, { genreVibe: 90, texture: 30, bpm: 134, energy: 78, obscurity: 50 }, { limit: 5 }).matches;
  const overlap = organicSlow.filter((a) => elecFast.some((b) => b.track.id === a.track.id));
  assert.ok(overlap.length <= 1, `Expected distinct mixes across opposite dial settings, got overlap=${overlap.length}`);

  // Discovery Only excludes seed library tracks
  const discOnly = rankCatalog(tracks, NEUTRAL_DIALS, { limit: 48, discoveryOnly: true }).matches;
  assert.ok(discOnly.every((m) => !m.track.inUserLibrary));
  assert.ok(discOnly.length < tracks.length);

  // Playlist payload preserves simulated mode marker
  const payload = adapter.buildPlaylistPayload("Test Mix", elecFast, NEUTRAL_DIALS);
  assert.equal(payload.mode, "prototype_simulated");
  assert.equal(payload.tracks.length, 5);
});
