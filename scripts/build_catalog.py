#!/usr/bin/env python3
"""
One-time offline catalog builder for TUNER.FM v1.

Pulls verified zero-auth public metadata & playable 30s previews:
  - iTunes Search API: permanent HTTPS 30s AAC previewUrl, 600x600 art, album, genre
  - Deezer Public API: measured BPM, loudness gain (dB), popularity rank, ISRC
    (Deezer preview URLs are intentionally NOT stored because they expire and lack CORS.)
  - MusicBrainz API (CC0): artist/community folksonomy tags (1 req/sec polite limit)

Usage:
  python3 scripts/build_catalog.py
"""

from __future__ import annotations

import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

USER_AGENT = "TunerFMPrototype/1.0 (https://tuner.local; local-first discovery test)"
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

# Curated 48-track cross-genre seed list covering 7 sonic worlds + wide familiarity span.
# Fallback fields are only used when an upstream API omits a specific measurement
# (and are always transparently marked in each track's `provenance` object).
SEED_TRACKS: list[dict[str, Any]] = [
    # Post-Punk / Motorik / Krautrock / Indie Rock
    {"artist": "Gang of Four", "title": "Damaged Goods", "world": "Post-Punk", "textureLabel": "Angular Dry Guitars", "fallbackBpm": 135, "baseVibe": 14, "baseTexture": 20, "baseEnergy": 86, "inLibrary": False},
    {"artist": "Wire", "title": "Outdoor Miner", "world": "Post-Punk", "textureLabel": "Crisp Snare Wire", "fallbackBpm": 130, "baseVibe": 18, "baseTexture": 28, "baseEnergy": 72, "inLibrary": False},
    {"artist": "Dry Cleaning", "title": "Scratchcard Lanyard", "world": "Post-Punk", "textureLabel": "Spoken Post-Punk", "fallbackBpm": 138, "baseVibe": 16, "baseTexture": 26, "baseEnergy": 74, "inLibrary": True},
    {"artist": "Squid", "title": "Narrator", "world": "Post-Punk", "textureLabel": "Motorik Tension", "fallbackBpm": 130, "baseVibe": 22, "baseTexture": 22, "baseEnergy": 88, "inLibrary": False},
    {"artist": "Can", "title": "Vitamin C", "world": "Krautrock", "textureLabel": "Locked Tape Groove", "fallbackBpm": 116, "baseVibe": 26, "baseTexture": 24, "baseEnergy": 68, "inLibrary": True},
    {"artist": "Stereolab", "title": "French Disko", "world": "Motorik", "textureLabel": "Analog Organ Pulse", "fallbackBpm": 146, "baseVibe": 42, "baseTexture": 32, "baseEnergy": 80, "inLibrary": False},
    {"artist": "Broadcast", "title": "Come On Let's Go", "world": "Psych Pop", "textureLabel": "Warm Vintage Synth", "fallbackBpm": 124, "baseVibe": 48, "baseTexture": 54, "baseEnergy": 56, "inLibrary": False},
    {"artist": "Parquet Courts", "title": "Wide Awake", "world": "Indie Rock", "textureLabel": "Rattling Cowbell", "fallbackBpm": 120, "baseVibe": 15, "baseTexture": 16, "baseEnergy": 90, "inLibrary": False},

    # Jazz Boom Bap / Instrumental Hip-Hop / Broken Beat
    {"artist": "Nujabes", "title": "Feather", "world": "Jazz Boom Bap", "textureLabel": "Dusty Piano Loop", "fallbackBpm": 92, "baseVibe": 40, "baseTexture": 22, "baseEnergy": 54, "inLibrary": True},
    {"artist": "J Dilla", "title": "Don't Cry", "world": "Boom Bap", "textureLabel": "Swung MPC Chops", "fallbackBpm": 91, "baseVibe": 46, "baseTexture": 20, "baseEnergy": 52, "inLibrary": False},
    {"artist": "Madlib", "title": "Slim's Return", "world": "Jazz Hip-Hop", "textureLabel": "Vinyl Crackle Horn", "fallbackBpm": 96, "baseVibe": 36, "baseTexture": 18, "baseEnergy": 48, "inLibrary": False},
    {"artist": "BADBADNOTGOOD", "title": "Time Moves Slow", "world": "Jazz Soul", "textureLabel": "Brush Snare Velvet", "fallbackBpm": 76, "baseVibe": 22, "baseTexture": 46, "baseEnergy": 34, "inLibrary": False},
    {"artist": "Alfa Mist", "title": "Keep On", "world": "UK Jazz", "textureLabel": "Rhodes Night Mist", "fallbackBpm": 90, "baseVibe": 28, "baseTexture": 34, "baseEnergy": 50, "inLibrary": False},
    {"artist": "Robert Glasper", "title": "Afro Blue", "world": "Jazz Fusion", "textureLabel": "Deep Pocket Keys", "fallbackBpm": 92, "baseVibe": 30, "baseTexture": 38, "baseEnergy": 46, "inLibrary": False},
    {"artist": "Yussef Dayes", "title": "Black Classical Music", "world": "Nu Jazz", "textureLabel": "Live Breakbeat Kit", "fallbackBpm": 106, "baseVibe": 24, "baseTexture": 18, "baseEnergy": 68, "inLibrary": True},
    {"artist": "Kaidi Tatham", "title": "Treacle Toffee", "world": "Broken Beat", "textureLabel": "Syncopated Bruk", "fallbackBpm": 124, "baseVibe": 66, "baseTexture": 16, "baseEnergy": 72, "inLibrary": False},

    # UK Garage / Two-Step / Leftfield Electronic
    {"artist": "Burial", "title": "Archangel", "world": "UK Garage", "textureLabel": "Rain & Shuffled Hats", "fallbackBpm": 135, "baseVibe": 86, "baseTexture": 72, "baseEnergy": 52, "inLibrary": True},
    {"artist": "Four Tet", "title": "Two Thousand and Seventeen", "world": "Leftfield Electronic", "textureLabel": "Plucked Micro-Loops", "fallbackBpm": 115, "baseVibe": 72, "baseTexture": 64, "baseEnergy": 42, "inLibrary": False},
    {"artist": "Floating Points", "title": "Bias", "world": "Leftfield Club", "textureLabel": "Modular Acid Swing", "fallbackBpm": 126, "baseVibe": 88, "baseTexture": 22, "baseEnergy": 78, "inLibrary": False},
    {"artist": "Joy Orbison", "title": "Hyph Mngo", "world": "UK Garage", "textureLabel": "Warm Sub-Bass Skip", "fallbackBpm": 136, "baseVibe": 90, "baseTexture": 36, "baseEnergy": 74, "inLibrary": False},
    {"artist": "Overmono", "title": "Good Lies", "world": "UK Club", "textureLabel": "Chopped Vocal Break", "fallbackBpm": 132, "baseVibe": 92, "baseTexture": 34, "baseEnergy": 80, "inLibrary": False},
    {"artist": "Ross from Friends", "title": "Talk to Me You'll Understand", "world": "Lo-Fi House", "textureLabel": "Tape-Warped Pads", "fallbackBpm": 125, "baseVibe": 84, "baseTexture": 50, "baseEnergy": 62, "inLibrary": False},
    {"artist": "Bicep", "title": "Glue", "world": "UK Breakbeat", "textureLabel": "Rave String Wash", "fallbackBpm": 130, "baseVibe": 88, "baseTexture": 46, "baseEnergy": 76, "inLibrary": False},
    {"artist": "Aphex Twin", "title": "Avril 14th", "world": "Ambient Electronic", "textureLabel": "Felt Piano Micro-Click", "fallbackBpm": 79, "baseVibe": 52, "baseTexture": 88, "baseEnergy": 18, "inLibrary": False},

    # Neo-Soul / Warm Funk / Groove / Indie Pop
    {"artist": "Khruangbin", "title": "People Everywhere (Still Alive)", "world": "Global Funk", "textureLabel": "Spring Reverb Strat", "fallbackBpm": 120, "baseVibe": 14, "baseTexture": 28, "baseEnergy": 64, "inLibrary": True},
    {"artist": "Hiatus Kaiyote", "title": "Nakamarra", "world": "Neo-Soul", "textureLabel": "Elastic Pocket Groove", "fallbackBpm": 86, "baseVibe": 30, "baseTexture": 26, "baseEnergy": 56, "inLibrary": False},
    {"artist": "Erykah Badu", "title": "Didn't Cha Know", "world": "Neo-Soul", "textureLabel": "Thick Sub & Rhodes", "fallbackBpm": 84, "baseVibe": 38, "baseTexture": 32, "baseEnergy": 48, "inLibrary": False},
    {"artist": "Thundercat", "title": "Them Changes", "world": "Future Funk", "textureLabel": "Slap Bass Filter", "fallbackBpm": 82, "baseVibe": 34, "baseTexture": 20, "baseEnergy": 70, "inLibrary": False},
    {"artist": "Men I Trust", "title": "Show Me How", "world": "Indie Groove", "textureLabel": "Chorus Bass Glide", "fallbackBpm": 86, "baseVibe": 32, "baseTexture": 58, "baseEnergy": 34, "inLibrary": False},
    {"artist": "Blood Orange", "title": "Charcoal Baby", "world": "Alt R&B", "textureLabel": "Shimmering 80s Guitar", "fallbackBpm": 120, "baseVibe": 48, "baseTexture": 44, "baseEnergy": 58, "inLibrary": False},
    {"artist": "Cleo Sol", "title": "When I'm in Your Arms", "world": "Warm Soul", "textureLabel": "Tape Drum Intimacy", "fallbackBpm": 82, "baseVibe": 18, "baseTexture": 48, "baseEnergy": 38, "inLibrary": False},
    {"artist": "Toro y Moi", "title": "Freelance", "world": "Electro Funk", "textureLabel": "Rubber Synth Boogie", "fallbackBpm": 120, "baseVibe": 70, "baseTexture": 22, "baseEnergy": 76, "inLibrary": False},

    # Ambient Folk / Dream Pop / Chamber Indie
    {"artist": "Grouper", "title": "Heavy Water/I'd Rather Be Sleeping", "world": "Ambient Folk", "textureLabel": "Submerged Tape Haze", "fallbackBpm": 76, "baseVibe": 26, "baseTexture": 94, "baseEnergy": 14, "inLibrary": False},
    {"artist": "Big Thief", "title": "Shark Smile", "world": "Indie Folk", "textureLabel": "Road-Worn Stratocaster", "fallbackBpm": 116, "baseVibe": 10, "baseTexture": 36, "baseEnergy": 60, "inLibrary": True},
    {"artist": "Cocteau Twins", "title": "Heaven or Las Vegas", "world": "Dream Pop", "textureLabel": "Chorus Guitar Bloom", "fallbackBpm": 105, "baseVibe": 40, "baseTexture": 74, "baseEnergy": 62, "inLibrary": False},
    {"artist": "Beach House", "title": "Space Song", "world": "Dream Pop", "textureLabel": "Cathedral Slide Organ", "fallbackBpm": 74, "baseVibe": 50, "baseTexture": 82, "baseEnergy": 36, "inLibrary": False},
    {"artist": "Nick Drake", "title": "Pink Moon", "world": "Folk", "textureLabel": "Dry Acoustic Fingerpick", "fallbackBpm": 96, "baseVibe": 6, "baseTexture": 64, "baseEnergy": 22, "inLibrary": False},
    {"artist": "Julianna Barwick", "title": "Inspirit", "world": "Ambient Choral", "textureLabel": "Looping Voice Drift", "fallbackBpm": 74, "baseVibe": 48, "baseTexture": 96, "baseEnergy": 18, "inLibrary": False},
    {"artist": "Sufjan Stevens", "title": "Mystery of Love", "world": "Chamber Folk", "textureLabel": "Nylon Strings & Air", "fallbackBpm": 132, "baseVibe": 10, "baseTexture": 72, "baseEnergy": 26, "inLibrary": False},
    {"artist": "Sampha", "title": "(No One Knows Me) Like the Piano", "world": "Alt Soul", "textureLabel": "Close-Mic Upright", "fallbackBpm": 78, "baseVibe": 26, "baseTexture": 68, "baseEnergy": 32, "inLibrary": False},

    # Global / Dub / Deep Cuts / Leftfield
    {"artist": "William Onyeabor", "title": "Atomic Bomb", "world": "Afro-Synth", "textureLabel": "Analog Funk Clav", "fallbackBpm": 115, "baseVibe": 56, "baseTexture": 16, "baseEnergy": 78, "inLibrary": True},
    {"artist": "Arthur Russell", "title": "That's Us/Wild Combination", "world": "Art Pop", "textureLabel": "Cello & Disco Echo", "fallbackBpm": 112, "baseVibe": 36, "baseTexture": 54, "baseEnergy": 48, "inLibrary": False},
    {"artist": "Hiroshi Yoshimura", "title": "Green", "world": "Ambient", "textureLabel": "Dewdrop Synth Bell", "fallbackBpm": 74, "baseVibe": 72, "baseTexture": 95, "baseEnergy": 12, "inLibrary": False},
    {"artist": "King Tubby", "title": "King Tubby Meets the Rockers Uptown", "world": "Dub", "textureLabel": "Spring Tank Dub Echo", "fallbackBpm": 76, "baseVibe": 24, "baseTexture": 42, "baseEnergy": 44, "inLibrary": False},
    {"artist": "Nu Genea", "title": "Marechià", "world": "Mediterranean Disco", "textureLabel": "Breezy Horn Disco", "fallbackBpm": 118, "baseVibe": 44, "baseTexture": 20, "baseEnergy": 74, "inLibrary": False},
    {"artist": "Tirzah", "title": "Gladly", "world": "Leftfield R&B", "textureLabel": "Detuned Lo-Fi Keys", "fallbackBpm": 100, "baseVibe": 60, "baseTexture": 62, "baseEnergy": 30, "inLibrary": False},
    {"artist": "Cymande", "title": "Dove", "world": "Psychedelic Soul", "textureLabel": "Conga & Flute Drift", "fallbackBpm": 92, "baseVibe": 14, "baseTexture": 38, "baseEnergy": 42, "inLibrary": False},
    {"artist": "DJ Shadow", "title": "Midnight in a Perfect World", "world": "Trip-Hop", "textureLabel": "Sub-Heavy Crate Dig", "fallbackBpm": 82, "baseVibe": 64, "baseTexture": 50, "baseEnergy": 56, "inLibrary": False},
]

# Tag keyword maps for transparent organic↔electronic and rhythmic↔atmospheric scoring
ELECTRONIC_TAGS = {
    "electronic", "electronica", "uk garage", "garage", "2-step", "dubstep", "future garage",
    "house", "lo-fi house", "techno", "idm", "ambient electronic", "breakbeat", "synth",
    "synth-pop", "synthpop", "disco", "nu-disco", "electro", "trip hop", "trip-hop",
    "leftfield", "club", "broken beat", "beats", "downtempo", "glitch", "microhouse",
}
ORGANIC_TAGS = {
    "rock", "indie rock", "post-punk", "punk", "folk", "indie folk", "acoustic",
    "jazz", "nu jazz", "spiritual jazz", "soul", "neo-soul", "funk", "afrobeat",
    "reggae", "dub", "psychedelic rock", "chamber pop", "singer-songwriter",
    "krautrock", "baroque pop", "guitar", "afro-funk",
}
ATMOSPHERIC_TAGS = {
    "ambient", "dream pop", "shoegaze", "ethereal", "atmospheric", "drone",
    "minimal", "chillout", "chill", "soundscape", "lo-fi", "new age", "slowcore",
    "post-rock", "reverb", "downtempo", "kankyō ongaku", "choral", "piano",
}
RHYTHMIC_TAGS = {
    "hip hop", "hip-hop", "boom bap", "rap", "funk", "disco", "house", "techno",
    "garage", "uk garage", "breakbeat", "broken beat", "post-punk", "punk",
    "afrobeat", "groove", "motorik", "krautrock", "dance", "club", "2-step",
    "jungle", "drum and bass", "percussive", "jazz-funk",
}
HIGH_ENERGY_TAGS = {
    "punk", "post-punk", "noise rock", "dance", "club", "house", "techno",
    "breakbeat", "disco", "funk", "afrobeat", "energetic", "upbeat", "driving",
}
LOW_ENERGY_TAGS = {
    "ambient", "folk", "drone", "chillout", "sleep", "slowcore", "calm",
    "quiet", "soft", "melancholic", "intimate", "minimal", "new age", "piano",
}


def clamp(v: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, v))


def normalize_text(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def format_duration(ms: int | None, seconds: int | None = None) -> str:
    if ms and ms > 0:
        total = round(ms / 1000)
    elif seconds and seconds > 0:
        total = int(seconds)
    else:
        return "3:30"
    m, s = divmod(total, 60)
    return f"{m}:{s:02d}"


def fetch_json(url: str, timeout: int = 10) -> Any | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"    ! fetch error for {url[:80]}: {exc}")
        return None


def score_candidate(item_artist: str, item_title: str, want_artist: str, want_title: str) -> int:
    a_got = normalize_text(item_artist)
    t_got = normalize_text(item_title)
    a_want = normalize_text(want_artist)
    t_want = normalize_text(want_title)

    score = 0
    if a_want == a_got:
        score += 50
    elif a_want in a_got or a_got in a_want:
        score += 32
    else:
        a_tokens = set(a_want.split())
        if a_tokens and a_tokens.issubset(set(a_got.split())):
            score += 28

    if t_want == t_got:
        score += 50
    elif t_got.startswith(t_want) or t_want in t_got:
        score += 30
    else:
        t_tokens = set(t_want.split())
        overlap = len(t_tokens & set(t_got.split()))
        score += overlap * 10

    # Penalize live/karaoke/tribute/cover mismatches
    bad_words = ("karaoke", "tribute", "cover", "lullaby", "instrumental version", "ringtone", "8-bit")
    for bw in bad_words:
        if bw in t_got and bw not in t_want:
            score -= 40
    if "remix" in t_got and "remix" not in t_want:
        score -= 22
    if "live" in t_got and "live" not in t_want:
        score -= 18
    return score


def lookup_itunes(artist: str, title: str) -> dict[str, Any] | None:
    q = urllib.parse.urlencode({"term": f"{artist} {title}", "entity": "song", "limit": 8, "country": "US"})
    data = fetch_json(f"https://itunes.apple.com/search?{q}")
    if not data or not data.get("results"):
        return None
    best = None
    best_score = -999
    for r in data["results"]:
        preview = r.get("previewUrl") or ""
        if not preview.startswith("https://"):
            continue
        sc = score_candidate(r.get("artistName", ""), r.get("trackName", ""), artist, title)
        if sc > best_score:
            best_score = sc
            best = r
    if not best or best_score < 48:
        return None
    art = (best.get("artworkUrl100") or "").replace("100x100bb", "400x400bb")
    return {
        "trackId": str(best.get("trackId")),
        "title": best.get("trackName") or title,
        "artist": best.get("artistName") or artist,
        "album": best.get("collectionName") or "Single",
        "durationMs": best.get("trackTimeMillis") or 0,
        "duration": format_duration(best.get("trackTimeMillis")),
        "genre": best.get("primaryGenreName") or "",
        "releaseYear": (best.get("releaseDate") or "")[:4] or None,
        "previewUrl": best["previewUrl"],
        "artworkUrl": art,
        "appleMusicUrl": best.get("trackViewUrl") or "",
    }


def lookup_deezer(artist: str, title: str) -> dict[str, Any] | None:
    q = urllib.parse.urlencode({"q": f'{artist} {title}', "limit": 6})
    data = fetch_json(f"https://api.deezer.com/search?{q}")
    if not data or not data.get("data"):
        return None
    best = None
    best_score = -999
    for r in data["data"]:
        sc = score_candidate((r.get("artist") or {}).get("name", ""), r.get("title", ""), artist, title)
        if sc > best_score:
            best_score = sc
            best = r
    if not best or best_score < 48:
        return None
    detail = fetch_json(f"https://api.deezer.com/track/{best['id']}")
    src = detail if detail and detail.get("id") else best
    bpm = float(src.get("bpm") or 0)
    gain = src.get("gain")
    rank = int(src.get("rank") or 0)
    return {
        "deezerId": str(src.get("id")),
        "bpm": round(bpm, 1) if bpm > 0 else None,
        "gain": float(gain) if isinstance(gain, (int, float)) else None,
        "rank": rank if rank > 0 else None,
        "isrc": src.get("isrc") or None,
        "releaseYear": (src.get("release_date") or "")[:4] or None,
    }


def lookup_musicbrainz_tags(artist: str, mb_cache: dict[str, list[str]]) -> list[str]:
    key = normalize_text(artist)
    if key in mb_cache:
        return mb_cache[key]

    # Polite 1 req/sec spacing for MusicBrainz
    time.sleep(1.05)
    q = urllib.parse.urlencode({"query": f'artist:"{artist}"', "fmt": "json", "limit": 3})
    data = fetch_json(f"https://musicbrainz.org/ws/2/artist/?{q}")
    tags: list[str] = []
    if data and data.get("artists"):
        best_artist = data["artists"][0]
        raw_tags = best_artist.get("tags") or []
        sorted_tags = sorted(raw_tags, key=lambda x: x.get("count", 0), reverse=True)
        seen = set()
        for t in sorted_tags:
            name = (t.get("name") or "").strip().lower()
            if not name or name in seen or len(name) > 28:
                continue
            if name in {"seen live", "favorites", "favourite", "british", "american", "english", "japanese", "australian", "nigerian", "uk", "us", "usa", "london", "new york", "electronic music", "male vocalists", "female vocalists"}:
                continue
            if any(ch.isdigit() for ch in name) and name not in {"2-step", "80s", "90s"}:
                continue
            seen.add(name)
            tags.append(name)
            if len(tags) >= 6:
                break
    mb_cache[key] = tags
    return tags


def fold_bpm(raw_bpm: float) -> int:
    b = float(raw_bpm)
    while b < 70:
        b *= 2
    while b > 160:
        b /= 2
    return int(round(clamp(b, 70, 160)))


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    mb_cache: dict[str, list[str]] = {}
    records: list[dict[str, Any]] = []

    print(f"Building TUNER.FM real catalog from {len(SEED_TRACKS)} curated seeds...")
    for idx, seed in enumerate(SEED_TRACKS, start=1):
        artist = seed["artist"]
        title = seed["title"]
        print(f"[{idx:02d}/{len(SEED_TRACKS)}] {artist} — {title}")

        it = lookup_itunes(artist, title)
        if not it:
            print("    -> skipped (no playable iTunes preview match)")
            continue

        dz = lookup_deezer(artist, title)
        mb_tags = lookup_musicbrainz_tags(artist, mb_cache)
        time.sleep(0.15)  # gentle pacing for iTunes/Deezer

        raw_bpm = dz["bpm"] if dz and dz["bpm"] else None
        bpm_val = fold_bpm(raw_bpm) if raw_bpm else seed["fallbackBpm"]
        bpm_source = "deezer_measured" if raw_bpm else "curated_fallback"

        gain_val = dz["gain"] if dz else None
        rank_val = dz["rank"] if dz else None

        # Derive transparent vibe/texture blending seed anchor with real MusicBrainz tags
        tag_set = set(mb_tags)
        genre_lower = (it["genre"] or "").lower()

        vibe = float(seed["baseVibe"])
        elec_hits = len(tag_set & ELECTRONIC_TAGS) + (1 if any(k in genre_lower for k in ("electronic", "dance", "house", "club")) else 0)
        org_hits = len(tag_set & ORGANIC_TAGS) + (1 if any(k in genre_lower for k in ("rock", "folk", "jazz", "soul", "r&b", "reggae")) else 0)
        vibe = clamp(vibe + (elec_hits - org_hits) * 3.5, 4, 96)

        texture = float(seed["baseTexture"])
        atm_hits = len(tag_set & ATMOSPHERIC_TAGS)
        rhy_hits = len(tag_set & RHYTHMIC_TAGS)
        texture = clamp(texture + (atm_hits - rhy_hits) * 3.5, 6, 97)

        # Energy combines Deezer loudness gain (-18 dB quiet .. -5 dB loud) with seed base & tags
        energy = float(seed["baseEnergy"])
        if gain_val is not None:
            gain_norm = clamp(((gain_val + 17.5) / 12.5) * 100.0, 8, 96)
            energy = 0.55 * energy + 0.45 * gain_norm
        energy_hits = len(tag_set & HIGH_ENERGY_TAGS) - len(tag_set & LOW_ENERGY_TAGS)
        energy = clamp(energy + energy_hits * 2.5, 8, 96)

        # Acousticness heuristic inverse to genreVibe with texture bump for organic ambient
        acousticness = clamp(100 - vibe * 0.85 + (10 if texture > 68 and vibe < 45 else 0), 5, 96)

        editorial_tags = [seed["world"]]
        if it["genre"] and it["genre"].lower() != seed["world"].lower():
            editorial_tags.append(it["genre"])
        if bpm_val < 90:
            editorial_tags.append("Downtempo")
        elif bpm_val <= 122:
            editorial_tags.append("Mid-Groove")
        else:
            editorial_tags.append("Uptempo")

        # Format clean community tags list
        community_tags = mb_tags[:5] if mb_tags else [seed["world"].lower(), ("electronic" if vibe >= 55 else "organic"), ("atmospheric" if texture >= 55 else "rhythmic")]
        tags_source = "musicbrainz_cc0" if mb_tags else "editorial_fallback"

        records.append({
            "id": f"trk_{it['trackId']}",
            "videoId": None,  # Populated in Stage 2 via ytmusicapi
            "itunesId": it["trackId"],
            "deezerId": dz["deezerId"] if dz else None,
            "isrc": dz["isrc"] if dz else None,
            "title": it["title"],
            "artist": it["artist"],
            "album": it["album"],
            "releaseYear": it["releaseYear"] or (dz["releaseYear"] if dz else None),
            "duration": it["duration"],
            "durationMs": it["durationMs"],
            "inUserLibrary": bool(seed["inLibrary"]),
            "artworkUrl": it["artworkUrl"],
            "previewUrl": it["previewUrl"],
            "appleMusicUrl": it["appleMusicUrl"],
            "ytMusicUrl": f"https://music.youtube.com/search?q={urllib.parse.quote_plus(it['artist'] + ' ' + it['title'])}",
            "rawBpm": raw_bpm,
            "rawGainDb": gain_val,
            "rawDeezerRank": rank_val,
            "dna": {
                "genreVibe": int(round(vibe)),
                "texture": int(round(texture)),
                "bpm": int(bpm_val),
                "energy": int(round(energy)),
                "obscurity": 50,  # Normalized across real Deezer rank distribution below
                "acousticness": int(round(acousticness)),
            },
            "tags": {
                "editorial": editorial_tags[:3],
                "lastfm": community_tags,
                "textureLabel": seed["textureLabel"],
            },
            "provenance": {
                "bpmSource": bpm_source,
                "energySource": "deezer_gain_blend" if gain_val is not None else "curated_fallback",
                "obscuritySource": "deezer_rank" if rank_val is not None else "estimated_fallback",
                "tagsSource": tags_source,
                "previewSource": "itunes_search_api",
            },
        })

    # Normalize real Deezer rank -> obscurity index (0 familiar .. 100 deep cut)
    # Using log10 percentile blend so familiar hits sit ~12-30 and deep cuts ~75-95.
    ranked = [r for r in records if r["rawDeezerRank"] is not None]
    if ranked:
        sorted_ranks = sorted(r["rawDeezerRank"] for r in ranked)
        log_min = math.log10(max(1, sorted_ranks[0]))
        log_max = math.log10(max(2, sorted_ranks[-1]))
        n_ranked = len(sorted_ranks)
        for r in records:
            rank_val = r["rawDeezerRank"]
            if rank_val is None:
                r["dna"]["obscurity"] = 68
                continue
            # Percentile from bottom (0 = rarest) to top (1 = most popular)
            pos = sum(1 for v in sorted_ranks if v <= rank_val) / n_ranked
            log_norm = (math.log10(max(1, rank_val)) - log_min) / max(0.01, (log_max - log_min))
            popularity = 0.60 * pos + 0.40 * log_norm
            r["dna"]["obscurity"] = int(round(clamp((1.0 - popularity) * 86 + 10, 8, 96)))

    # Sort nicely by artist then title for deterministic JSON output
    records.sort(key=lambda x: (x["artist"].lower(), x["title"].lower()))

    # Build seed_library.json mirroring YouTube Music library export shape
    seed_library = [
        {
            "videoId": r["videoId"],
            "itunesId": r["itunesId"],
            "title": r["title"],
            "artist": r["artist"],
            "album": r["album"],
            "duration": r["duration"],
            "playCount": 14 + (i * 7) % 41,
            "liked": (i % 2 == 0),
        }
        for i, r in enumerate([x for x in records if x["inUserLibrary"]])
    ]

    catalog_payload = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "adapterMode": "prototype_public_catalog",
        "sources": {
            "previewsAndArt": "iTunes Search API (permanent 30s AAC previewUrl)",
            "bpmGainRank": "Deezer Public API (offline metadata only)",
            "tags": "MusicBrainz API v2 (CC0 artist folksonomy tags)",
        },
        "trackCount": len(records),
        "measuredBpmCount": sum(1 for r in records if r["provenance"]["bpmSource"] == "deezer_measured"),
        "musicbrainzTagCount": sum(1 for r in records if r["provenance"]["tagsSource"] == "musicbrainz_cc0"),
        "tracks": records,
    }

    catalog_path = DATA_DIR / "enriched_catalog.json"
    seed_path = DATA_DIR / "seed_library.json"
    catalog_path.write_text(json.dumps(catalog_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    seed_path.write_text(json.dumps(seed_library, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print("\n=== Catalog Build Summary ===")
    print(f"Total playable tracks: {len(records)}")
    print(f"Seed library tracks:   {len(seed_library)}")
    print(f"Deezer measured BPM:   {catalog_payload['measuredBpmCount']}/{len(records)}")
    print(f"MusicBrainz CC0 tags:  {catalog_payload['musicbrainzTagCount']}/{len(records)}")
    bpms = [r["dna"]["bpm"] for r in records]
    obs = [r["dna"]["obscurity"] for r in records]
    vibes = [r["dna"]["genreVibe"] for r in records]
    print(f"BPM range:       {min(bpms)} – {max(bpms)}")
    print(f"Obscurity range: {min(obs)} – {max(obs)}")
    print(f"Vibe range:      {min(vibes)} – {max(vibes)}")
    print(f"Wrote: {catalog_path}")
    print(f"Wrote: {seed_path}")


if __name__ == "__main__":
    main()
