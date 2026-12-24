/**
 * TUNER.FM Core Constants
 * Single source of truth for dial definitions, neutral defaults, scoring weights,
 * and localStorage keys. Zero hardcoded presets exist anywhere in this app.
 */

export const STORAGE_KEY_SNAPSHOTS = "tuner_local_snapshots";
export const STORAGE_KEY_VALIDATION = "tuner_validation_log";

export const NEUTRAL_DIALS = Object.freeze({
  genreVibe: 50,
  texture: 50,
  bpm: 115,
  energy: 50,
  obscurity: 50,
});

export const DIAL_CONFIGS = Object.freeze([
  {
    id: "genreVibe",
    code: "01",
    label: "Vibe Spectrum",
    min: 0,
    max: 100,
    step: 1,
    fineStep: 1,
    coarseStep: 5,
    unit: "",
    weight: 0.24,
    divisor: 100,
    leftAnchor: "Organic",
    midAnchor: "Hybrid",
    rightAnchor: "Electronic",
    leftDetail: "Guitar / Acoustic",
    rightDetail: "Synth / Club",
  },
  {
    id: "texture",
    code: "02",
    label: "Texture Blend",
    min: 0,
    max: 100,
    step: 1,
    fineStep: 1,
    coarseStep: 5,
    unit: "",
    weight: 0.20,
    divisor: 100,
    leftAnchor: "Rhythmic",
    midAnchor: "Textured",
    rightAnchor: "Atmospheric",
    leftDetail: "Beat-Driven",
    rightDetail: "Ambient / Drift",
  },
  {
    id: "bpm",
    code: "03",
    label: "BPM / Tempo",
    min: 70,
    max: 160,
    step: 1,
    fineStep: 1,
    coarseStep: 5,
    unit: "BPM",
    weight: 0.24,
    divisor: 90,
    leftAnchor: "Downtempo",
    midAnchor: "Mid-Groove",
    rightAnchor: "Uptempo",
    leftDetail: "70 BPM",
    rightDetail: "160 BPM",
  },
  {
    id: "energy",
    code: "04",
    label: "Energy / Mood",
    min: 0,
    max: 100,
    step: 1,
    fineStep: 1,
    coarseStep: 5,
    unit: "",
    weight: 0.18,
    divisor: 100,
    leftAnchor: "Chill",
    midAnchor: "Warm",
    rightAnchor: "Driving",
    leftDetail: "Soft / Intimate",
    rightDetail: "Raw / Intense",
  },
  {
    id: "obscurity",
    code: "05",
    label: "Obscurity",
    min: 0,
    max: 100,
    step: 1,
    fineStep: 1,
    coarseStep: 5,
    unit: "",
    weight: 0.14,
    divisor: 100,
    leftAnchor: "Familiar",
    midAnchor: "Mixed Crate",
    rightAnchor: "Deep Cuts",
    leftDetail: "Known Staples",
    rightDetail: "Low Rank / Rare",
  },
]);

export const TIME_CONTEXT_OPTIONS = Object.freeze([
  "Anytime",
  "Morning",
  "Afternoon",
  "Evening",
  "Late Night",
]);

export const QUEUE_LIMIT_OPTIONS = Object.freeze([8, 10, 12]);
export const DEFAULT_QUEUE_LIMIT = 10;

export function clampDialValue(dialId, value) {
  const cfg = DIAL_CONFIGS.find((d) => d.id === dialId);
  if (!cfg) return 0;
  const num = Number(value);
  if (!Number.isFinite(num)) return NEUTRAL_DIALS[dialId];
  return Math.max(cfg.min, Math.min(cfg.max, Math.round(num)));
}

export function sanitizeDials(raw) {
  const out = {};
  for (const cfg of DIAL_CONFIGS) {
    out[cfg.id] = raw && raw[cfg.id] !== undefined
      ? clampDialValue(cfg.id, raw[cfg.id])
      : NEUTRAL_DIALS[cfg.id];
  }
  return out;
}

export function dialsEqual(a, b) {
  if (!a || !b) return false;
  return DIAL_CONFIGS.every((cfg) => Number(a[cfg.id]) === Number(b[cfg.id]));
}
