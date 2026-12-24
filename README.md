# TUNER.FM

A tactile, **genre-less, anti-algorithmic** personal music discovery console built for steering listening sessions by tempo, texture, vibe, energy, and obscurity—with zero cloud profiling and zero hardcoded mood presets.

## What's Included (v1 Prototype)

- **5 interactive SVG rotary dials:** Vibe Spectrum (`0–100`), Texture Blend (`0–100`), BPM / Tempo (`70–160`), Energy / Mood (`0–100`), and Obscurity (`0–100`) — mouse drag, touch drag, `−`/`+` buttons, and keyboard arrows.
- **Local-first ownership:** Starts neutral (`50 / 115 BPM`) and persists `lastDialState`, personal snapshots (`tuner_local_snapshots`), and optional self-test `Hit`/`Miss` logs (`tuner_validation_log`) strictly in `localStorage`, with JSON export/import.
- **48 real playable tracks (`data/enriched_catalog.json`):**
  - Permanent HTTPS 30-second AAC/M4A previews and album artwork from the **iTunes Search API**.
  - Offline measured BPM, dB loudness (`gain`), and popularity (`rank` → inverse obscurity) from the **Deezer Public API**.
  - Crowd folksonomy tags from **MusicBrainz (CC0)**.
- **Now Playing deck & validation tools:** Persistent audio preview bar with **`Audition Top 5`** auto-advance, **`Blind Mode`**, local **`Hit`/`Miss`** score-bucket tracker, expandable **Track DNA** bars with amber dial-target needles, and a **`Send Mix to YT Music`** simulated export drawer.
- **Adapter boundary (`adapters/`):** Ready to swap from `MockYtMusicAdapter` to a local FastAPI + `ytmusicapi` backend (`YtMusicApiAdapter`) without modifying UI code.

## Run Locally

### Option 1 — Local Python server (recommended for modular development)
Forces the right MIME types for ES modules on Windows, macOS, and Linux:

```bash
python3 serve.py
# Open http://localhost:4173
```

### Option 2 — Zero-server standalone file
Double-click `standalone.html` directly in Chrome, Safari, or Firefox. All CSS, JS, and the 48-track catalog are inlined; 30-second previews stream directly from Apple's public CDN.

## Tests & Scripts

```bash
# Run core scoring, storage, validation-log, and catalog integrity tests
node --test tests/core.test.mjs

# Rebuild the self-contained standalone.html bundle
python3 scripts/build_bundle.py

# Re-fetch and enrich the real public track catalog (takes ~60-90s)
python3 scripts/build_catalog.py
```

## Project Structure

```text
tuner-fm/
├── index.html                  # Modular single-page shell (+ boot watchdog)
├── standalone.html             # Self-contained zero-server build
├── styles.css                  # Hi-fi anodized charcoal & amber design system
├── app.js                      # Main controller
├── serve.py                    # Zero-dependency dev server with explicit MIME types
├── core/
│   ├── constants.js            # Neutral defaults, dial configs, weights
│   ├── scoring.js              # Weighted distance formula & match reasons
│   └── storage.js              # localStorage persistence + memory fallback
├── adapters/
│   ├── musicSourceAdapter.js   # Interface contract
│   ├── mockYtMusicAdapter.js   # Active v1 public catalog adapter
│   └── ytMusicApiAdapter.js    # Stage 2 FastAPI/ytmusicapi stub (no creds)
├── components/
│   ├── rotaryDial.js           # 270° SVG knob component
│   ├── snapshotBar.js          # User-owned snapshots + JSON I/O
│   ├── audioPlayer.js          # Now Playing bar + Audition Top 5
│   ├── trackList.js            # Live Matches, DNA bars, Blind Mode, Hit/Miss
│   └── exportDrawer.js         # Simulated YT Music playlist payload drawer
├── data/
│   ├── enriched_catalog.json   # 48 real enriched tracks
│   └── seed_library.json       # 8-track YT Music library shape seed
├── scripts/
│   ├── build_catalog.py        # Public API enricher (iTunes + Deezer + MusicBrainz)
│   └── build_bundle.py         # Single-file bundler
└── tests/
    └── core.test.mjs           # Node unit tests
```
