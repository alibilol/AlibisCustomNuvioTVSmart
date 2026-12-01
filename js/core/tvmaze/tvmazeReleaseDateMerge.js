// Pure helpers for correcting episode release dates with TVmaze airstamps.
//
// Metadata addons such as Cinemeta take episode dates from TMDB/TVDB, which list the linear
// broadcast schedule and often keep the weekly placeholder dates entered before a season airs.
// Shows that stream ahead of their broadcast (e.g. a Friday streaming drop for a Sunday
// broadcast) end up displayed days late. TVmaze tracks the streaming schedule for web channels
// and exposes exact timestamps, so its `airstamp` is preferred when it plausibly describes the
// same episode.

// TVmaze and the addon may number a season differently (split or combined episodes, specials
// counted as regular episodes). A matching pair should air within days of each other; anything
// further apart is more likely a different episode, so the addon's date is kept.
export const MAX_RELEASE_DATE_CORRECTION_MS = 10 * 24 * 60 * 60 * 1000;

const IMDB_ID_PATTERN = /^tt\d+$/;

export function episodeKey(season, episode) {
  return `${season}:${episode}`;
}

function toInt(value) {
  // Number(null) and Number("") are 0, so treat missing values as missing first.
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function parseReleaseMs(value) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return null;
  }
  // Date-only values are calendar dates without a zone; compare them at UTC midnight.
  const time = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(`${raw}T00:00:00Z`) : Date.parse(raw);
  return Number.isNaN(time) ? null : time;
}

export function resolveImdbId(meta, fallbackId = "") {
  const candidates = [meta?.imdbId, meta?.imdb_id, meta?.id, fallbackId];
  for (const candidate of candidates) {
    const value = String(candidate ?? "")
      .trim()
      .split(":")[0];
    if (IMDB_ID_PATTERN.test(value)) {
      return value;
    }
  }
  return null;
}

export function isSeriesMeta(meta) {
  const type = String(meta?.type ?? "").toLowerCase();
  return type === "series" || type === "tv";
}

/** Builds a Map of "season:episode" -> airstamp from a TVmaze episode list. */
export function toAirstampMap(episodes) {
  const map = new Map();
  if (!Array.isArray(episodes)) {
    return map;
  }
  for (const episode of episodes) {
    const season = toInt(episode?.season);
    const number = toInt(episode?.number);
    const airstamp = String(episode?.airstamp ?? "").trim();
    if (season === null || number === null || !airstamp) {
      continue;
    }
    map.set(episodeKey(season, number), airstamp);
  }
  return map;
}

/**
 * Returns meta with episode `released` values replaced by TVmaze airstamps where they plausibly
 * describe the same episode. Returns the same object when nothing changes.
 */
export function mergeTvMazeReleaseDates(meta, airstamps) {
  if (!meta || !Array.isArray(meta.videos) || !(airstamps instanceof Map) || airstamps.size === 0) {
    return meta;
  }

  let changed = false;
  const videos = meta.videos.map((video) => {
    // Prefer the IMDb numbering when the addon uses its own (e.g. absolute anime numbering).
    const season = toInt(video?.imdbSeason ?? video?.imdb_season ?? video?.season);
    const episode = toInt(video?.imdbEpisode ?? video?.imdb_episode ?? video?.episode);
    if (season === null || episode === null || season < 1) {
      return video;
    }

    const airstamp = airstamps.get(episodeKey(season, episode));
    const tvMazeMs = parseReleaseMs(airstamp);
    if (tvMazeMs === null) {
      return video;
    }
    const addonMs = parseReleaseMs(video.released);
    const plausible =
      addonMs === null || Math.abs(tvMazeMs - addonMs) <= MAX_RELEASE_DATE_CORRECTION_MS;
    if (!plausible || video.released === airstamp) {
      return video;
    }

    changed = true;
    return { ...video, released: airstamp };
  });

  return changed ? { ...meta, videos } : meta;
}
