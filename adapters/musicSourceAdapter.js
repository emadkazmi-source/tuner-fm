/**
 * MusicSourceAdapter — Clean Data-Layer Abstraction
 *
 * Isolates TUNER.FM's UI & scoring engine from the underlying catalog source so
 * the v1 prototype (public catalog JSON) can swap cleanly to a local FastAPI +
 * ytmusicapi backend without touching UI code.
 */

export class MusicSourceAdapter {
  /** @returns {{ mode: string, label: string, description: string, isSimulatedBridge: boolean }} */
  getAdapterMeta() {
    throw new Error("MusicSourceAdapter.getAdapterMeta() not implemented");
  }

  /** @returns {Promise<Array<object>>} */
  async getSeedLibrary() {
    throw new Error("MusicSourceAdapter.getSeedLibrary() not implemented");
  }

  /** @returns {Promise<Array<object>>} */
  async getCandidateTracks() {
    throw new Error("MusicSourceAdapter.getCandidateTracks() not implemented");
  }

  /** @returns {string} */
  getPlayoutUrl(_track) {
    throw new Error("MusicSourceAdapter.getPlayoutUrl() not implemented");
  }

  /** @returns {object} */
  buildPlaylistPayload(_title, _tracks, _dialState) {
    throw new Error("MusicSourceAdapter.buildPlaylistPayload() not implemented");
  }
}
