/**
 * Every playable content pack, keyed by the id that createGame stores in
 * `state.contentId` (= `content.map.id`). UI, storage and the AI worker resolve
 * content through here instead of importing a pack directly.
 */
import type { GameContent } from '../engine/types.ts';
import { europe } from './europe/index.ts';
import { meridia } from './index.ts';
import { northAmerica } from './north-america/index.ts';
import { southAmerica } from './south-america/index.ts';

export interface ContentPackInfo {
  id: string;
  name: string;
  description: string;
}

export const contentPacks: Record<string, GameContent> = {
  [southAmerica.map.id]: southAmerica,
  [northAmerica.map.id]: northAmerica,
  [europe.map.id]: europe,
  [meridia.map.id]: meridia,
};

/** Default board for new games. */
export const defaultContentId: string = southAmerica.map.id;

/** Content pack for a stored `state.contentId`, or undefined if unknown. */
export function getContent(id: string): GameContent | undefined {
  return Object.prototype.hasOwnProperty.call(contentPacks, id) ? contentPacks[id] : undefined;
}

/** Current board version of a content pack (absent on the map = 1). */
export function mapVersionOf(content: GameContent): number {
  return content.map.version ?? 1;
}

/**
 * True when a game recorded on board version `saved` (absent = 1: saves and
 * links from before board versions existed) cannot be continued on the
 * installed board: its mileposts have moved since. Only maps whose `version`
 * was bumped (North America, South America and Europe are at version 2) ever report true; an
 * unknown map id is not "outdated" (callers report that separately).
 */
export function isOutdatedMap(contentId: string, saved: number | undefined): boolean {
  const c = getContent(contentId);
  return !!c && (saved ?? 1) < mapVersionOf(c);
}

/** User-facing explanation for a game on an older board. */
export function outdatedMapMessage(contentId: string): string {
  const name = getContent(contentId)?.map.name ?? contentId;
  return `This game was played on an older version of the ${name} map and can’t be continued. You can delete it and start a new game on the current map.`;
}

/** Packs for map pickers, default first. */
export const contentPackList: ContentPackInfo[] = [
  {
    id: southAmerica.map.id,
    name: southAmerica.map.name,
    description: 'The Caribbean to Chiloé and northern Patagonia: Andes, Amazon and Pampas, 13 countries, 8 major cities, 26 real regional goods.',
  },
  {
    id: northAmerica.map.id,
    name: northAmerica.map.name,
    description: 'Southern Canada to southern Mexico: Rockies, Great Lakes and Mississippi, 3 countries, 8 major cities, 27 real regional goods.',
  },
  {
    id: europe.map.id,
    name: europe.map.name,
    description: 'Lisbon to Moscow and Trondheim to Istanbul: Alps, Rhine and Danube, 39 countries, 8 major cities, 28 real regional goods.',
  },
  {
    id: meridia.map.id,
    name: meridia.map.name,
    description: 'An invented continent split by the Thornspine range, with two ferry-only islands.',
  },
];
