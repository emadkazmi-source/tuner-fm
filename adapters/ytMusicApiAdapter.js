/**
 * YtMusicApiAdapter (Stage 2 Drop-In Stub — Zero Credentials in Frontend)
 *
 * When ready to bridge to your personal YouTube Music library, run a local
 * FastAPI service backed by `ytmusicapi` (`headers.json` stays on localhost backend)
 * and swap `new MockYtMusicAdapter()` -> `new YtMusicApiAdapter()` in app.js.
 */

import { MusicSourceAdapter } from "./musicSourceAdapter.js";

export class YtMusicApiAdapter extends MusicSourceAdapter {
  constructor(baseUrl = "http://localhost:8000/api") {
    super();
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  getAdapterMeta() {
    return {
      mode: "live_ytmusicapi",
      label: "Live Local Bridge (ytmusicapi)",
      description: "Connected to local FastAPI + ytmusicapi backend. Zero cloud profiling.",
      isSimulatedBridge: false,
    };
  }

  async getSeedLibrary() {
    const res = await fetch(`${this.baseUrl}/library`);
    if (!res.ok) throw new Error(`YT Music bridge error: ${res.status}`);
    return res.json();
  }

  async getCandidateTracks() {
    const res = await fetch(`${this.baseUrl}/candidates`);
    if (!res.ok) throw new Error(`YT Music bridge error: ${res.status}`);
    return res.json();
  }

  getPlayoutUrl(track) {
    return `https://music.youtube.com/watch?v=${encodeURIComponent(track.videoId)}`;
  }

  buildPlaylistPayload(title, scoredMatches, dialState) {
    return {
      sourceAdapter: "live_ytmusicapi",
      mode: "live",
      title,
      dialSnapshot: { ...dialState },
      videoIds: scoredMatches.map((entry) => (entry.track || entry).videoId),
    };
  }
}
