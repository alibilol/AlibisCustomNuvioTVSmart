import assert from "node:assert/strict";
import test from "node:test";

import {
  episodeKey,
  isSeriesMeta,
  mergeTvMazeReleaseDates,
  resolveImdbId,
  toAirstampMap
} from "./tvmazeReleaseDateMerge.js";

function episode(season, number, released, extra = {}) {
  return { id: `tt11041332:${season}:${number}`, season, episode: number, released, ...extra };
}

function series(...videos) {
  return { id: "tt11041332", type: "series", name: "Series", videos };
}

function airstamps(entries) {
  return new Map(entries.map(([season, number, stamp]) => [episodeKey(season, number), stamp]));
}

test("streaming date replaces a broadcast date a few days later", () => {
  const meta = series(
    episode(4, 1, "2026-11-23T05:00:00.000Z"),
    episode(4, 2, "2026-11-30T05:00:00.000Z")
  );
  const merged = mergeTvMazeReleaseDates(
    meta,
    airstamps([
      [4, 1, "2026-11-20T12:00:00+00:00"],
      [4, 2, "2026-11-27T12:00:00+00:00"]
    ])
  );
  assert.deepEqual(
    merged.videos.map((video) => video.released),
    ["2026-11-20T12:00:00+00:00", "2026-11-27T12:00:00+00:00"]
  );
  assert.equal(meta.videos[0].released, "2026-11-23T05:00:00.000Z", "input is not mutated");
});

test("missing addon date is filled in", () => {
  const merged = mergeTvMazeReleaseDates(
    series(episode(1, 1, null)),
    airstamps([[1, 1, "2026-01-02T01:00:00+00:00"]])
  );
  assert.equal(merged.videos[0].released, "2026-01-02T01:00:00+00:00");
});

test("a date far from the addon's is treated as a different episode", () => {
  const merged = mergeTvMazeReleaseDates(
    series(episode(1, 3, "2026-01-01")),
    airstamps([[1, 3, "2026-02-15T12:00:00+00:00"]])
  );
  assert.equal(merged.videos[0].released, "2026-01-01");
});

test("specials and unnumbered videos are left alone", () => {
  const meta = series(episode(0, 1, "2026-01-01"), { id: "extra", released: "2026-01-01" });
  assert.equal(
    mergeTvMazeReleaseDates(meta, airstamps([[0, 1, "2026-01-03T12:00:00+00:00"]])),
    meta
  );
});

test("IMDb numbering is preferred when the addon numbers episodes its own way", () => {
  const merged = mergeTvMazeReleaseDates(
    series(episode(1, 1001, "2026-03-01", { imdbSeason: 2, imdbEpisode: 4 })),
    airstamps([[2, 4, "2026-02-27T12:00:00+00:00"]])
  );
  assert.equal(merged.videos[0].released, "2026-02-27T12:00:00+00:00");
});

test("unchanged meta is returned as the same object", () => {
  const meta = series(episode(1, 1, "2026-01-01"));
  assert.equal(mergeTvMazeReleaseDates(meta, new Map()), meta);
  assert.equal(
    mergeTvMazeReleaseDates(meta, airstamps([[1, 2, "2026-01-08T12:00:00+00:00"]])),
    meta
  );
});

test("episode list parsing skips entries without season, number or airstamp", () => {
  const map = toAirstampMap([
    { season: 1, number: 1, airstamp: "2026-01-01T12:00:00+00:00" },
    { season: 1, number: 2, airstamp: null },
    { season: 1, number: null, airstamp: "2026-01-15T12:00:00+00:00" },
    { season: 1, number: 3, airstamp: " " }
  ]);
  assert.deepEqual([...map.entries()], [[episodeKey(1, 1), "2026-01-01T12:00:00+00:00"]]);
});

test("IMDb id and series type are resolved from the meta or the request id", () => {
  assert.equal(resolveImdbId({ id: "tt11041332" }), "tt11041332");
  assert.equal(resolveImdbId({ id: "tmdb:117488", imdbId: "tt11041332" }), "tt11041332");
  assert.equal(resolveImdbId({ id: "kitsu:1" }, "tt0944947:1:1"), "tt0944947");
  assert.equal(resolveImdbId({ id: "kitsu:1" }), null);
  assert.equal(isSeriesMeta({ type: "series" }), true);
  assert.equal(isSeriesMeta({ type: "movie" }), false);
});
