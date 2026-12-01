import { httpRequest } from "../network/httpClient.js";
import { LayoutPreferences } from "../../data/local/layoutPreferences.js";
import {
  isSeriesMeta,
  mergeTvMazeReleaseDates,
  resolveImdbId,
  toAirstampMap
} from "./tvmazeReleaseDateMerge.js";

// TVmaze public API (https://www.tvmaze.com/api): no key required, data licensed CC BY-SA.
const TVMAZE_BASE_URL = "https://api.tvmaze.com";
const LOOKUP_TIMEOUT_MS = 5000;

// Lookups are cached per IMDb id for the session; failed or unknown shows cache as empty.
const airstampCache = new Map();
const inFlight = new Map();

async function fetchAirstamps(imdbId) {
  if (airstampCache.has(imdbId)) {
    return airstampCache.get(imdbId);
  }
  if (inFlight.has(imdbId)) {
    return inFlight.get(imdbId);
  }

  const request = (async () => {
    let airstamps = new Map();
    try {
      // The lookup endpoint redirects to /shows/{id} and drops extra query parameters, so the
      // episode list needs a second request.
      const show = await httpRequest(
        `${TVMAZE_BASE_URL}/lookup/shows?imdb=${encodeURIComponent(imdbId)}`,
        { includeSessionAuth: false, timeoutMs: LOOKUP_TIMEOUT_MS }
      );
      if (show?.id) {
        const episodes = await httpRequest(
          `${TVMAZE_BASE_URL}/shows/${encodeURIComponent(show.id)}/episodes`,
          { includeSessionAuth: false, timeoutMs: LOOKUP_TIMEOUT_MS }
        );
        airstamps = toAirstampMap(episodes);
      }
    } catch (_error) {
      // Unknown show (404), network failure or timeout: keep the addon's dates.
    }
    airstampCache.set(imdbId, airstamps);
    return airstamps;
  })();

  inFlight.set(imdbId, request);
  try {
    return await request;
  } finally {
    inFlight.delete(imdbId);
  }
}

/**
 * Corrects episode release dates with TVmaze's streaming schedule when the
 * "Streaming Release Dates" setting is on. Never throws; returns meta unchanged on any failure.
 */
export async function applyStreamingReleaseDates(meta, fallbackId = "") {
  try {
    if (!meta || !isSeriesMeta(meta) || !Array.isArray(meta.videos) || meta.videos.length === 0) {
      return meta;
    }
    if (LayoutPreferences.get().streamingReleaseDatesEnabled === false) {
      return meta;
    }
    const imdbId = resolveImdbId(meta, fallbackId);
    if (!imdbId) {
      return meta;
    }
    return mergeTvMazeReleaseDates(meta, await fetchAirstamps(imdbId));
  } catch (_error) {
    return meta;
  }
}
