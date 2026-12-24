/**
 * MockYtMusicAdapter (v1 Prototype — Real Public Catalog + Simulated YT Music Bridge)
 *
 * Serves real verified public track metadata & playable 30s AAC previews from
 * data/enriched_catalog.json and cross-references data/seed_library.json.
 * Outbound YT Music links use honest search queries until Stage 2 ytmusicapi
 * resolves exact videoIds.
 */

import { MusicSourceAdapter } from "./musicSourceAdapter.js";

export class MockYtMusicAdapter extends MusicSourceAdapter {
  constructor(options = {}) {
    super();
    this.catalogUrl = options.catalogUrl || "./data/enriched_catalog.json";
    this.seedUrl = options.seedUrl || "./data/seed_library.json";
    this._catalogData = options.catalogData || null;
    this._seedData = options.seedData || null;
  }

  getAdapterMeta() {
    return {
      mode: "prototype_public_catalog",
      label: "Prototype Mode (Simulated YT Music Bridge)",
      description:
        "Real 30s previews via iTunes Search API · BPM/gain/rank via Deezer Public API · Tags via MusicBrainz CC0. No OAuth or tracking.",
      isSimulatedBridge: true,
    };
  }

  async _ensureLoaded() {
    if (!this._catalogData) {
      const res = await fetch(this.catalogUrl);
      if (!res.ok) throw new Error(`Failed to load catalog (${res.status})`);
      this._catalogData = await res.json();
    }
    if (!this._seedData) {
      const res = await fetch(this.seedUrl);
      if (!res.ok) throw new Error(`Failed to load seed library (${res.status})`);
      this._seedData = await res.json();
    }
  }

  async getCatalogSummary() {
    await this._ensureLoaded();
    return {
      generatedAt: this._catalogData.generatedAt,
      trackCount: this._catalogData.trackCount,
      measuredBpmCount: this._catalogData.measuredBpmCount,
      musicbrainzTagCount: this._catalogData.musicbrainzTagCount,
      sources: this._catalogData.sources,
    };
  }

  async getSeedLibrary() {
    await this._ensureLoaded();
    return [...this._seedData];
  }

  async getCandidateTracks() {
    await this._ensureLoaded();
    const seedIds = new Set(
      this._seedData.map((s) => s.itunesId || s.videoId).filter(Boolean)
    );
    return this._catalogData.tracks.map((track) => ({
      ...track,
      inUserLibrary: Boolean(track.inUserLibrary || seedIds.has(track.itunesId)),
      ytMusicUrl: this.getPlayoutUrl(track),
    }));
  }

  getPlayoutUrl(track) {
    if (track?.videoId) {
      return `https://music.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`;
    }
    if (track?.ytMusicUrl) return track.ytMusicUrl;
    const query = encodeURIComponent(`${track?.artist || ""} ${track?.title || ""}`.trim());
    return `https://music.youtube.com/search?q=${query}`;
  }

  buildPlaylistPayload(title, scoredMatches, dialState) {
    const cleanTitle = String(title || "TUNER.FM Custom Mix").trim();
    const tracks = scoredMatches.map((entry, idx) => {
      const t = entry.track || entry;
      return {
        position: idx + 1,
        videoId: t.videoId || `PENDING_YTM_LOOKUP:${t.itunesId || t.id}`,
        itunesId: t.itunesId || null,
        title: t.title,
        artist: t.artist,
        duration: t.duration,
        bpm: t.dna?.bpm ?? null,
        matchScore: entry.matchScore ?? null,
        textureLabel: t.tags?.textureLabel || null,
        ytMusicUrl: this.getPlayoutUrl(t),
      };
    });

    return {
      sourceAdapter: "mock_ytmusic_bridge",
      mode: "prototype_simulated",
      bridgeStatus: "SIMULATED — attach ytmusicapi headers.json to resolve live videoIds",
      generatedAt: new Date().toISOString(),
      ytMusicApiCalls: {
        create_playlist: {
          title: cleanTitle,
          description: `Steered locally on TUNER.FM · ${dialState.bpm} BPM · Vibe ${dialState.genreVibe} · Texture ${dialState.texture} · Energy ${dialState.energy} · Obscurity ${dialState.obscurity}`,
          privacy_status: "PRIVATE",
        },
        add_playlist_items: {
          playlistId: "<returned_playlist_id>",
          videoIds: tracks.map((t) => t.videoId),
        },
      },
      dialSnapshot: { ...dialState },
      tracks,
    };
  }
}
