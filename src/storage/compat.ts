/**
 * Board-version compatibility for saved games (pure, no IndexedDB; runs under
 * node --test).
 *
 * A save's meta records the board version it was started on (`mapVersion`).
 * Saves from before board versions existed have none, which counts as version
 * 1. When a map is redesigned so that mileposts move (version 2 of North America,
 * South America and Europe cropped the boards), its older games cannot be continued: their track, train
 * positions and action logs point at mileposts of the old lattice.
 */
import { getContent, isOutdatedMap, mapVersionOf } from '../content/registry.ts';

export interface MapVersioned {
  /** Content pack id; absent on saves made before the map picker (= Meridia). */
  contentId?: string;
  /** Board version the game was started on; absent = 1. */
  mapVersion?: number;
}

/**
 * Board version to store with a save: kept from the existing record (so an old
 * game never gets re-stamped as current), the installed board's version for a
 * new save.
 */
export function mapVersionForSave(contentId: string, prev: MapVersioned | undefined): number | undefined {
  if (prev) return prev.mapVersion;
  const c = getContent(contentId);
  return c ? mapVersionOf(c) : undefined;
}

/** Was this save made on an older version of its board (so it cannot be continued)? */
export function isOutdatedSave(meta: MapVersioned): boolean {
  return isOutdatedMap(meta.contentId ?? 'meridia', meta.mapVersion);
}
