// Design data for the North America board, in real longitude/latitude.
// `build.ts` projects everything onto the milepost lattice. Geography is
// simplified to the lattice resolution (one milepost ≈ 125 km); a few features
// are deliberately exaggerated so they survive rasterisation (Vancouver Island,
// Lakes Erie and Ontario). The board is cropped for play: its top edge runs at
// about 57°N (Alaska, Yukon, the Northwest Territories, Nunavut, northern
// Hudson Bay and northern Labrador are off the board) and land ends at Mexico's
// southern border (Central America is left out). The Caribbean islands, Hawaii,
// Long Island, Prince Edward Island and Haida Gwaii are left out too. City
// selection, goods, payouts and events are original to Chalkline Rails.
import type { CityKind } from '../../../engine/types.ts';

/** [longitude, latitude] in degrees (west / south negative). */
export type LL = [number, number];

export const COLS = 43;
export const ROWS = 46;

/**
 * Board version, stored with saves and play-by-link games. Bump it whenever a
 * change to this design moves mileposts (lattice size, coastline, cities), so
 * games made on an older board are refused instead of desyncing.
 *   1 (no field) — Alaska to Panama, 58 × 73
 *   2 — cropped at about 57°N and Mexico's southern border
 */
export const MAP_VERSION = 2;

// ------------------------------------------------------------------ projection
// Albers equal-area conic (standard parallels 20°N and 60°N, central meridian
// 100°W, origin 40°N) — the usual projection for maps of the whole continent:
// every milepost covers about the same area and Alaska/Canada are not
// stretched the way they are on an equirectangular map.

const R_EARTH = 6371; // km
/** Kilometres between neighbouring mileposts. */
export const SPACING_KM = 128;
const RAD = Math.PI / 180;
const PHI1 = 20 * RAD, PHI2 = 60 * RAD, PHI0 = 40 * RAD, LAM0 = -100 * RAD;
const N = (Math.sin(PHI1) + Math.sin(PHI2)) / 2;
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const rho = (phi: number): number => (R_EARTH * Math.sqrt(C - 2 * N * Math.sin(phi))) / N;
const RHO0 = rho(PHI0);
/** Albers x/y in km (y north). */
export function albers([lon, lat]: LL): [number, number] {
  const r = rho(lat * RAD), t = N * (lon * RAD - LAM0);
  return [r * Math.sin(t), RHO0 - r * Math.cos(t)];
}
const ROW_KM = SPACING_KM * (Math.sqrt(3) / 2);
/**
 * Where this board sits on the original (version 1, Alaska to Panama) 58 × 73
 * lattice: column/row = old position minus this offset. 13.5 columns and an odd
 * number of rows keep the odd-row half step, so every milepost is exactly where
 * an old one was, and build.ts samples its noise in the old coordinates: the
 * crop changes no coastline or terrain inside the frame.
 * Row 0 (the top edge of the board) lies at about 57.6°N on the central
 * meridian; because Albers parallels curve, the edge falls to about 55°N at
 * Prince Rupert and 53.5°N on the Labrador coast.
 */
export const CROP = { dx: 13.5, dy: 21 };
/** Design-space offsets: x = column (incl. odd-row half step), y = row. */
const X_OFF = 30.1 - CROP.dx, Y_OFF = 39.6 - CROP.dy;
export const project = (ll: LL): [number, number] => {
  const [x, y] = albers(ll);
  return [X_OFF + x / SPACING_KM, Y_OFF - y / ROW_KM];
};

// ------------------------------------------------------------------ coastline
// Mainland outline, starting at the Mexico–Guatemala border on the Pacific and
// running north up the Pacific coast to the Portland Canal (the BC–Alaska
// border), across the top of the board (beyond the frame, so the land simply
// runs off the top edge), down into the southern end of Hudson Bay and James
// Bay, off the frame again and down the Labrador coast, along the Atlantic,
// round the Gulf of Mexico and the Yucatán, and back along Mexico's border with
// Belize and Guatemala. South of that border the board shows open water.

export const MAINLAND: LL[] = [
  // Mexico–Guatemala border at the Pacific (Suchiate river), Pacific coast of Mexico
  [-92.24, 14.53], [-93.3, 15.5], [-94.2, 16.1], [-95.2, 16.1], [-96.3, 15.65], [-97.8, 16.0], [-99.0, 16.55],
  [-99.9, 16.8], [-101.5, 17.5], [-102.5, 17.95], [-103.6, 18.5], [-104.4, 19.1], [-105.3, 19.85],
  [-105.7, 20.4], [-105.3, 20.7], [-105.4, 21.6], [-105.8, 22.6], [-106.45, 23.2], [-107.5, 24.3],
  [-108.4, 25.1], [-109.2, 25.7], [-109.6, 26.5], [-110.6, 27.5], [-111.0, 27.95], [-111.9, 28.8],
  [-112.6, 29.9], [-113.3, 31.0], [-114.0, 31.45], [-114.7, 31.75],
  // Baja California: east coast south, round Cabo San Lucas, west coast north
  [-114.85, 31.0], [-114.5, 30.0], [-113.6, 29.0], [-112.8, 28.1], [-112.3, 27.3], [-111.6, 26.4],
  [-111.2, 25.6], [-110.6, 24.6], [-110.3, 24.1], [-109.6, 23.4], [-109.9, 22.85], [-110.4, 23.3],
  [-111.4, 24.1], [-112.2, 24.8], [-112.4, 25.9], [-113.4, 26.6], [-114.4, 27.3], [-115.1, 27.9],
  [-114.4, 28.2], [-114.6, 28.8], [-115.6, 29.8], [-116.1, 30.6], [-116.6, 31.4], [-116.8, 31.9],
  [-117.2, 32.6],
  // California, Oregon, Washington
  [-117.4, 33.2], [-118.1, 33.7], [-118.6, 34.0], [-119.4, 34.3], [-120.6, 34.5], [-120.9, 35.4],
  [-121.9, 36.3], [-121.9, 36.9], [-122.5, 37.6], [-123.0, 38.1], [-123.8, 39.1], [-124.4, 40.4],
  [-124.2, 41.8], [-124.5, 42.8], [-124.1, 44.0], [-124.0, 45.5], [-124.1, 46.4], [-124.2, 47.3],
  [-124.75, 48.35],
  // Strait of Juan de Fuca and Puget Sound (simplified), mainland British Columbia
  [-123.6, 48.1], [-122.9, 47.9], [-122.6, 48.4], [-122.8, 49.0], [-123.3, 49.4], [-123.9, 50.0],
  [-124.8, 50.7], [-126.4, 51.2], [-127.6, 51.6], [-128.0, 51.9], [-128.6, 52.8], [-129.4, 53.6],
  [-130.3, 54.2],
  // Portland Canal (the Alaska panhandle is left out), then beyond the top of the frame
  [-130.6, 54.7], [-130.1, 55.3], [-130.0, 56.0], [-130.0, 62.0], [-94.0, 62.0],
  // the west coast of Hudson Bay south of the frame edge, James Bay, the east coast north again
  [-94.7, 59.8], [-94.2, 58.8], [-93.0, 57.8], [-92.4, 57.1],
  [-90.0, 57.0], [-87.5, 56.0], [-85.0, 55.3], [-82.4, 55.1], [-82.4, 53.6], [-81.8, 52.4],
  [-81.0, 51.2], [-79.2, 51.3], [-78.4, 52.5], [-78.6, 54.0], [-77.6, 55.3], [-76.7, 56.3],
  [-77.6, 57.6], [-78.0, 58.5], [-77.6, 60.0], [-77.6, 62.0], [-62.0, 62.0],
  // Labrador (only its southern end is inside the frame)
  [-62.0, 57.4], [-61.4, 56.2], [-60.0, 55.3],
  [-58.0, 54.2], [-56.6, 53.4], [-55.8, 52.3], [-57.1, 51.45],
  // Quebec North Shore and the St. Lawrence estuary
  [-59.5, 50.5], [-61.8, 50.2], [-64.0, 50.3], [-66.4, 50.2], [-67.6, 49.4], [-68.3, 49.1],
  [-69.0, 48.6], [-68.4, 48.4], [-67.4, 48.85], [-66.0, 49.15], [-64.4, 48.85], [-64.9, 48.1],
  [-65.8, 47.9], [-64.8, 47.6], [-64.9, 46.8], [-64.3, 46.2], [-63.4, 45.8], [-62.3, 45.7],
  // Nova Scotia incl. Cape Breton Island (joined by the Canso Causeway)
  [-61.5, 45.9], [-61.0, 46.7], [-60.6, 47.05], [-60.1, 46.4], [-59.8, 45.95], [-60.9, 45.4],
  [-62.4, 44.9], [-63.6, 44.4], [-64.6, 43.9], [-65.6, 43.5], [-66.2, 43.9], [-66.1, 44.4],
  [-64.9, 45.3], [-64.4, 45.4], [-64.9, 45.9], [-65.5, 45.4], [-66.1, 45.2], [-67.0, 44.8],
  // New England and the Atlantic seaboard
  [-68.3, 44.3], [-69.6, 43.8], [-70.3, 43.55], [-70.7, 43.0], [-70.6, 42.6], [-71.0, 42.3],
  [-70.4, 41.85], [-69.95, 41.8], [-70.05, 41.5], [-70.7, 41.5], [-71.4, 41.4], [-72.3, 41.25],
  [-73.4, 41.05], [-74.0, 40.55], [-74.0, 40.15], [-74.4, 39.35], [-74.95, 38.9], [-75.1, 38.4],
  [-75.4, 37.8], [-75.9, 37.1], [-76.0, 36.6], [-75.6, 35.8], [-75.5, 35.2], [-76.5, 34.65],
  [-77.95, 33.85], [-78.9, 33.6], [-79.9, 32.7], [-81.0, 31.9], [-81.2, 30.4], [-80.9, 29.5],
  [-80.2, 28.4], [-79.7, 26.8], [-79.75, 25.6], [-80.3, 24.9], [-81.3, 24.9], [-82.1, 26.0],
  [-82.8, 27.0], [-83.1, 27.9], [-83.0, 28.7], [-83.3, 29.2], [-84.0, 30.0], [-85.0, 29.65],
  // Gulf coast of the United States
  [-85.7, 30.1], [-87.2, 30.3], [-88.0, 30.3], [-89.1, 30.3], [-89.6, 30.1], [-89.5, 29.5],
  [-89.0, 29.0], [-89.6, 29.0], [-90.3, 29.1], [-91.3, 29.3], [-92.3, 29.55], [-93.9, 29.7],
  [-94.8, 29.3], [-95.4, 28.9], [-96.4, 28.35], [-97.2, 27.7], [-97.35, 26.6], [-97.15, 25.95],
  // Gulf coast of Mexico and the Yucatán Peninsula
  [-97.5, 25.0], [-97.75, 23.8], [-97.85, 22.3], [-97.4, 21.2], [-96.6, 20.1], [-96.1, 19.2],
  [-95.6, 18.7], [-94.4, 18.15], [-93.2, 18.45], [-91.8, 18.65], [-90.8, 19.3], [-90.5, 19.9],
  [-90.4, 20.85], [-89.65, 21.3], [-88.2, 21.55], [-87.05, 21.55], [-86.8, 21.1], [-87.45, 20.2],
  [-87.7, 19.3], [-87.9, 18.3],
  // Chetumal Bay, then Mexico's land borders with Belize and Guatemala back to the Pacific
  [-88.3, 18.48], [-88.9, 17.9], [-89.15, 17.82], [-90.98, 17.82], [-90.98, 17.25], [-91.43, 17.25],
  [-90.44, 16.08], [-91.73, 16.07], [-92.21, 15.26],
];

/** Islands reached only by ferry (enlarged so they survive rasterisation). */
export const ISLANDS: Record<string, LL[]> = {
  // Vancouver Island: enlarged and pushed about 1° west into the Pacific so a strait
  // of open water separates it from the mainland at lattice scale.
  vancouverisland: [[-124.3, 48.5], [-125.8, 48.6], [-127.6, 49.2], [-129.6, 50.1], [-130.4, 50.9], [-129.4, 51.3], [-127.4, 50.7], [-125.8, 49.9], [-124.5, 49.2]],
  newfoundland: [
    [-59.4, 47.6], [-58.4, 48.5], [-59.2, 48.6], [-58.0, 49.3], [-57.4, 50.6], [-56.0, 51.7], [-55.4, 51.4],
    [-55.6, 50.0], [-54.0, 49.7], [-53.4, 48.9], [-52.6, 47.6], [-52.8, 46.6], [-53.7, 46.7], [-54.2, 47.3],
    [-55.2, 46.8], [-56.0, 47.5], [-57.6, 47.6],
  ],
};

/**
 * Large lakes drawn as water inside the land (no mileposts). Lakes Erie and
 * Ontario are narrower than one milepost spacing, so they are lake crossings
 * (WATER) instead, like Lake Winnipeg.
 */
export const LAKE_HOLES: Record<string, { pad: number; outline: LL[] }> = {
  superior: { pad: 0.3, outline: [
    [-92.2, 46.65], [-90.6, 46.65], [-89.2, 46.8], [-88.0, 47.3], [-87.4, 46.5], [-85.8, 46.6], [-84.6, 46.45],
    [-84.7, 47.1], [-85.2, 47.9], [-86.6, 48.75], [-88.4, 48.8], [-89.3, 48.4], [-90.5, 47.7], [-91.6, 47.1],
  ] },
  michigan: { pad: 0.5, outline: [
    [-87.6, 41.6], [-87.9, 42.4], [-87.85, 43.2], [-87.6, 44.2], [-87.0, 45.2], [-86.3, 45.9], [-85.2, 46.0],
    [-84.8, 45.8], [-85.4, 45.1], [-86.2, 44.4], [-86.45, 43.6], [-86.3, 42.8], [-86.5, 42.1], [-86.9, 41.65],
  ] },
  huron: { pad: 0.3, outline: [
    [-84.5, 45.95], [-83.4, 46.1], [-81.8, 46.15], [-80.6, 45.9], [-79.9, 45.0], [-80.2, 44.55], [-80.9, 44.9],
    [-81.4, 45.1], [-81.7, 44.3], [-82.3, 43.15], [-82.6, 43.6], [-83.6, 43.9], [-83.3, 44.6], [-83.4, 45.1],
    [-84.1, 45.6],
  ] },
};

// ------------------------------------------------------------------ relief
// Ranges: polyline of [lon, lat, w]; peaks within w (lattice units) of the crest,
// hills up to w + hillBand. `peaks: false` ranges are hills only.

export interface RangeDesign { name: string; line: [number, number, number][]; hillBand: number; peaks: boolean }

export const RANGES: RangeDesign[] = [
  {
    name: 'Rocky Mountains', hillBand: 1.2, peaks: true,
    line: [
      [-123.4, 56.4, 0.45], [-121.0, 54.4, 0.55], [-118.6, 52.9, 0.6], [-116.6, 51.4, 0.65],
      [-114.9, 49.7, 0.6], [-113.6, 48.4, 0.55], [-112.6, 46.8, 0.5], [-111.3, 45.2, 0.5], [-110.6, 43.8, 0.55],
      [-109.4, 42.9, 0.4], [-108.4, 42.3, -0.3], [-107.0, 41.4, -0.3], [-106.0, 40.6, 0.45], [-105.8, 39.5, 0.65],
      [-106.5, 38.2, 0.6], [-106.0, 37.2, 0.5], [-105.5, 36.2, 0.45], [-105.6, 35.6, 0.2],
    ],
  },
  { name: 'Columbia Mountains (Selkirks, Monashees)', hillBand: 0.8, peaks: true, line: [[-119.4, 53.0, 0.3], [-118.0, 51.5, 0.35], [-117.4, 50.2, 0.3], [-117.2, 49.2, 0.2]] },
  { name: 'Wasatch and Uinta ranges', hillBand: 0.7, peaks: true, line: [[-111.7, 42.0, 0.25], [-111.6, 40.6, 0.3], [-110.2, 40.7, 0.25]] },
  {
    name: 'Coast Mountains', hillBand: 1.0, peaks: true,
    line: [[-132.2, 57.0, 0.45], [-130.0, 55.2, 0.45], [-127.8, 53.0, 0.5], [-125.6, 51.2, 0.5], [-123.2, 49.9, 0.35]],
  },
  {
    name: 'Cascade Range', hillBand: 0.9, peaks: true,
    line: [[-121.4, 49.2, 0.35], [-121.2, 47.8, 0.4], [-121.6, 46.4, 0.35], [-121.8, 45.0, 0.35], [-122.0, 43.4, 0.3], [-122.0, 41.6, 0.3], [-121.5, 40.5, 0.2]],
  },
  {
    name: 'Sierra Nevada', hillBand: 0.9, peaks: true,
    line: [[-121.0, 40.1, 0.2], [-120.3, 39.2, 0.35], [-119.2, 37.7, 0.45], [-118.4, 36.5, 0.45], [-118.2, 35.6, 0.25]],
  },
  { name: 'Transverse Ranges', hillBand: 0.7, peaks: true, line: [[-119.6, 34.6, 0.15], [-118.2, 34.3, 0.25], [-116.9, 34.15, 0.25]] },
  { name: 'Pacific Coast Ranges', hillBand: 0.8, peaks: false, line: [[-123.6, 47.6, 0], [-123.7, 45.0, 0], [-123.8, 42.0, 0], [-123.3, 39.6, 0], [-121.9, 37.0, 0], [-120.6, 35.4, 0]] },
  {
    name: 'Sierra Madre Occidental', hillBand: 1.1, peaks: true,
    line: [[-109.4, 30.8, 0.2], [-108.4, 28.9, 0.45], [-107.0, 26.6, 0.5], [-105.6, 24.4, 0.5], [-104.5, 22.4, 0.4], [-104.2, 21.3, 0.2]],
  },
  { name: 'Sierra Madre Oriental', hillBand: 0.9, peaks: false, line: [[-102.2, 26.6, 0], [-100.6, 25.4, 0], [-99.8, 23.6, 0], [-99.2, 21.6, 0], [-98.2, 20.2, 0]] },
  { name: 'Trans-Mexican Volcanic Belt', hillBand: 0.9, peaks: false, line: [[-104.8, 20.1, 0], [-103.0, 19.6, 0], [-101.0, 19.5, 0], [-99.6, 19.2, 0], [-97.3, 19.1, 0]] },
  { name: 'Sierra Madre del Sur', hillBand: 0.8, peaks: false, line: [[-103.0, 18.9, 0], [-100.6, 17.8, 0], [-98.4, 17.3, 0], [-96.6, 16.8, 0], [-95.6, 16.7, 0]] },
  { name: 'Sierra Madre de Chiapas', hillBand: 0.8, peaks: false, line: [[-93.6, 16.0, 0], [-92.0, 15.2, 0], [-90.6, 14.8, 0]] },
  {
    name: 'Appalachian Mountains', hillBand: 1.35, peaks: false,
    line: [
      [-86.4, 33.6, 0], [-84.6, 34.8, 0], [-83.2, 35.6, 0], [-81.4, 36.8, 0], [-79.8, 38.4, 0], [-78.4, 39.8, 0],
      [-76.6, 40.8, 0], [-75.0, 41.8, 0], [-73.4, 43.2, 0], [-71.6, 44.3, 0], [-69.6, 45.4, 0], [-67.6, 46.8, 0], [-66.2, 48.6, 0],
    ],
  },
];

/** Hill country: ellipses (centre, radii in km). */
export const HILLS: { name: string; at: LL; rx: number; ry: number }[] = [
  { name: 'Laurentians', at: [-73.8, 47.4], rx: 300, ry: 130 },
  { name: 'Superior Uplands / north shore of Lake Superior', at: [-87.6, 48.9], rx: 330, ry: 110 },
  { name: 'Labrador Plateau', at: [-64.0, 53.8], rx: 320, ry: 260 },
  { name: 'Adirondacks', at: [-74.2, 44.1], rx: 110, ry: 100 },
  { name: 'Ozark Plateau', at: [-92.6, 36.6], rx: 220, ry: 120 },
  { name: 'Ouachita Mountains', at: [-94.0, 34.6], rx: 160, ry: 70 },
  { name: 'Black Hills', at: [-103.7, 44.0], rx: 80, ry: 80 },
  { name: 'Basin and Range (Great Basin)', at: [-116.6, 39.6], rx: 330, ry: 300 },
  { name: 'Colorado Plateau', at: [-110.6, 37.0], rx: 300, ry: 220 },
  { name: 'Mogollon Rim and Arizona mountains', at: [-110.5, 33.6], rx: 220, ry: 120 },
  { name: 'BC Interior Plateau', at: [-122.6, 52.4], rx: 200, ry: 220 },
  { name: 'Mexican Plateau (Mesa Central)', at: [-101.4, 21.4], rx: 230, ry: 150 },
  { name: 'Sierra Madre de Oaxaca', at: [-96.6, 17.4], rx: 160, ry: 100 },
  { name: 'Chiapas highlands', at: [-92.6, 16.6], rx: 130, ry: 70 },
  { name: 'Baja California sierras', at: [-115.6, 31.0], rx: 90, ry: 180 },
];

/** Isolated peak massifs (radius in lattice units). */
export const MASSIFS: { name: string; at: LL; r: number }[] = [
  { name: 'Mount Rainier', at: [-121.76, 46.85], r: 0.3 },
  { name: 'Pico de Orizaba', at: [-97.27, 19.03], r: 0.35 },
  { name: 'Popocatépetl and Iztaccíhuatl', at: [-98.65, 19.1], r: 0.35 },
  { name: 'Nevado de Toluca', at: [-99.76, 19.1], r: 0.25 },
  { name: 'Ruby Mountains', at: [-115.4, 40.4], r: 0.2 },
];

/** Passes: peaks within r (lattice units) are lowered to hills. All are real railway or road passes. */
export const PASSES: { name: string; at: LL; r: number }[] = [
  { name: 'Yellowhead Pass', at: [-118.45, 52.88], r: 0.8 },
  { name: 'Kicking Horse Pass', at: [-116.29, 51.45], r: 0.8 },
  { name: 'Rogers Pass', at: [-117.52, 51.3], r: 0.7 },
  { name: 'Crowsnest Pass', at: [-114.7, 49.63], r: 0.7 },
  { name: 'Marias Pass', at: [-113.3, 48.3], r: 0.7 },
  { name: 'Stevens Pass', at: [-121.09, 47.75], r: 0.6 },
  { name: 'Columbia River Gorge', at: [-121.6, 45.7], r: 0.7 },
  { name: 'Donner Pass', at: [-120.33, 39.32], r: 0.7 },
  { name: 'Tehachapi Pass', at: [-118.45, 35.1], r: 0.6 },
  { name: 'Cajon Pass', at: [-117.45, 34.3], r: 0.6 },
  { name: 'Raton Pass', at: [-104.5, 36.99], r: 0.6 },
  { name: 'Tennessee Pass', at: [-106.31, 39.36], r: 0.6 },
  { name: 'Cumbres de Maltrata', at: [-97.3, 18.8], r: 0.4 },
];

/**
 * Tropical forest ('j'): the lowlands of Tabasco, Campeche, Quintana Roo and the
 * Lacandon forest of Chiapas (the outline runs on into the Petén; only Mexican
 * land is on the board).
 */
export const JUNGLE: LL[][] = [
  [
    [-95.9, 18.4], [-94.4, 17.9], [-93.0, 18.2], [-91.6, 18.4], [-90.6, 19.0], [-89.8, 19.6], [-88.6, 19.9], [-87.6, 19.9],
    [-87.7, 18.4], [-88.4, 16.2], [-89.0, 15.6], [-90.2, 15.8], [-91.6, 16.4], [-92.6, 17.0], [-94.0, 17.2], [-95.4, 17.6],
  ],
];

// ------------------------------------------------------------------ water

export interface WaterDesign { id: string; name: string; kind: 'river' | 'lake'; line: LL[] }

export const WATER: WaterDesign[] = [
  {
    id: 'mississippi', name: 'Mississippi', kind: 'river',
    line: [
      [-95.2, 47.24], [-94.2, 46.4], [-93.25, 44.95], [-92.0, 44.4], [-91.2, 43.8], [-90.7, 42.5], [-90.5, 41.5],
      [-91.1, 40.8], [-91.35, 39.7], [-90.2, 38.6], [-89.5, 37.3], [-89.18, 37.0], [-89.6, 36.2], [-90.05, 35.15],
      [-90.6, 34.5], [-91.05, 33.4], [-90.9, 32.35], [-91.4, 31.55], [-91.2, 30.45], [-90.05, 29.95], [-89.4, 29.2],
    ],
  },
  {
    id: 'missouri', name: 'Missouri', kind: 'river',
    line: [
      [-111.5, 45.9], [-111.3, 47.5], [-109.0, 47.7], [-106.5, 48.0], [-103.6, 48.1], [-101.4, 47.5], [-100.8, 46.8],
      [-100.35, 44.37], [-98.5, 43.0], [-97.4, 42.87], [-96.4, 42.5], [-95.93, 41.26], [-95.0, 39.8], [-94.6, 39.1],
      [-93.2, 39.0], [-92.17, 38.58], [-91.0, 38.7], [-90.12, 38.82],
    ],
  },
  {
    id: 'ohio', name: 'Ohio', kind: 'river',
    line: [[-80.0, 40.44], [-80.7, 40.07], [-81.55, 39.27], [-82.45, 38.42], [-83.3, 38.65], [-84.5, 39.1], [-85.76, 38.25], [-86.6, 37.9], [-87.57, 37.97], [-88.6, 37.08], [-89.18, 37.0]],
  },
  {
    id: 'redriver', name: 'Red River of the North', kind: 'river',
    line: [[-96.6, 46.26], [-96.79, 46.88], [-97.03, 47.92], [-97.2, 49.0], [-97.13, 49.9], [-96.85, 50.45]],
  },
  {
    id: 'stlawrence', name: 'St. Lawrence', kind: 'river',
    line: [[-76.3, 44.15], [-75.3, 44.8], [-74.4, 45.25], [-73.55, 45.5], [-72.55, 46.35], [-71.2, 46.8], [-70.4, 47.3], [-69.4, 48.1], [-68.9, 48.5]],
  },
  {
    id: 'columbia', name: 'Columbia', kind: 'river',
    line: [
      [-115.85, 50.2], [-117.0, 51.6], [-118.2, 52.1], [-118.2, 51.0], [-117.65, 49.3], [-118.0, 48.5], [-118.98, 47.95],
      [-120.3, 47.4], [-119.9, 46.6], [-119.1, 46.25], [-120.4, 45.7], [-121.2, 45.6], [-122.75, 45.65], [-123.4, 46.2], [-124.1, 46.25],
    ],
  },
  {
    id: 'colorado', name: 'Colorado', kind: 'river',
    line: [
      [-105.85, 40.3], [-107.3, 39.6], [-108.55, 39.07], [-109.55, 38.6], [-110.6, 37.6], [-111.5, 36.95], [-112.1, 36.1],
      [-113.6, 36.1], [-114.74, 36.02], [-114.6, 34.85], [-114.62, 32.72], [-114.8, 31.8],
    ],
  },
  {
    id: 'riogrande', name: 'Rio Grande / Río Bravo', kind: 'river',
    line: [
      [-107.0, 37.8], [-105.87, 37.47], [-106.0, 36.2], [-106.65, 35.08], [-106.9, 33.5], [-106.45, 31.76], [-105.0, 30.6],
      [-104.0, 29.4], [-103.2, 29.0], [-102.4, 29.8], [-100.9, 29.36], [-100.5, 28.7], [-99.5, 27.5], [-99.1, 26.4],
      [-97.5, 25.9], [-97.15, 25.96],
    ],
  },
  { id: 'erie', name: 'Lake Erie', kind: 'lake', line: [[-83.4, 41.75], [-82.4, 41.65], [-81.2, 41.85], [-80.0, 42.3], [-78.95, 42.8]] },
  { id: 'ontario', name: 'Lake Ontario', kind: 'lake', line: [[-79.8, 43.3], [-78.6, 43.5], [-77.4, 43.5], [-76.3, 43.8]] },
  { id: 'winnipeg', name: 'Lake Winnipeg', kind: 'lake', line: [[-96.85, 50.5], [-97.3, 51.6], [-98.4, 52.8], [-98.0, 53.8]] },
  { id: 'greatsaltlake', name: 'Great Salt Lake', kind: 'lake', line: [[-112.1, 40.75], [-112.5, 41.2], [-112.8, 41.6]] },
];

// ------------------------------------------------------------------ countries
// Borders as administered, simplified to the lattice. Shared chains are listed
// once so neighbouring polygons match exactly. The United States is the
// remainder (the contiguous states; Alaska is off the board).

export interface CountryDesign { id: string; name: string; char: string }
export const COUNTRIES: CountryDesign[] = [
  { id: 'ca', name: 'Canada', char: 'C' },
  { id: 'us', name: 'United States', char: 'U' },
  { id: 'mx', name: 'Mexico', char: 'M' },
];

/**
 * Canada–Alaska, ending at the Portland Canal. The panhandle itself is not on
 * the board, so the line runs west of the coast here: coastline noise must not
 * leave a speck of United States land north of Prince Rupert.
 */
const CA_AK: LL[] = [[-134.0, 75.0], [-134.0, 56.0], [-131.2, 54.8], [-130.6, 54.7]];
/** Canada–contiguous US: 49th parallel, the Great Lakes and the Maine boundary. */
const CA_US: LL[] = [
  [-123.25, 48.3], [-123.1, 48.75], [-123.0, 49.0], [-95.15, 49.0], [-95.15, 49.38], [-94.6, 48.7], [-93.0, 48.6],
  [-89.6, 48.0], [-87.0, 47.6], [-84.8, 46.9], [-84.4, 46.5], [-83.6, 46.1], [-82.4, 45.3], [-82.4, 43.0], [-83.1, 42.3],
  [-82.8, 41.9], [-81.0, 42.2], [-79.05, 42.9], [-79.05, 43.3], [-78.0, 43.6], [-76.4, 44.1], [-75.3, 44.9], [-74.7, 45.0],
  [-71.5, 45.0], [-71.0, 45.3], [-70.3, 46.0], [-70.0, 46.7], [-69.25, 47.45], [-68.3, 47.35], [-67.8, 47.07], [-67.8, 45.7],
  [-67.4, 45.15], [-66.9, 44.8],
];
const US_MX: LL[] = [
  [-117.12, 32.53], [-114.72, 32.72], [-111.07, 31.33], [-108.21, 31.33], [-108.21, 31.78], [-106.53, 31.78], [-105.0, 30.65],
  [-104.0, 29.4], [-103.2, 28.97], [-102.4, 29.8], [-100.9, 29.37], [-100.5, 28.7], [-99.5, 27.5], [-99.1, 26.4], [-97.5, 25.88],
  [-97.15, 25.96],
];
/** Mexico's borders with Belize and Guatemala: the southern edge of the board's land. */
const MX_SOUTH: LL[] = [[-88.3, 18.48], [-88.9, 17.9], [-89.15, 17.82], [-90.98, 17.82], [-90.98, 17.25], [-91.43, 17.25], [-90.44, 16.08], [-91.73, 16.07], [-92.21, 15.26], [-92.24, 14.53]];

/** Country polygons (United States = every land milepost not covered here). */
export const COUNTRY_POLYS: Record<string, LL[]> = {
  ca: [...CA_AK, [-136.0, 54.6], [-128.0, 47.6], ...CA_US, [-66.4, 43.0], [-45.0, 43.0], [-45.0, 75.0]],
  mx: [...US_MX, [-94.0, 25.6], [-86.0, 22.2], [-86.9, 18.4], ...MX_SOUTH, [-93.0, 13.4], [-100.0, 14.5], [-108.0, 18.0], [-121.0, 26.0], [-118.4, 32.4]],
};

// ------------------------------------------------------------------ cities
// Selection criteria are documented in docs/CONTENT.md (North America → Cities).

export interface CityDesign { id: string; name: string; kind: CityKind; ll: LL; country: string; supplies: string[]; island?: string }

export const CITIES: CityDesign[] = [
  // Capitals ("major cities"): 7-milepost clusters, supply at most one good.
  { id: 'mexicocity', name: 'Mexico City', kind: 'capital', ll: [-99.13, 19.43], country: 'mx', supplies: [] },
  { id: 'losangeles', name: 'Los Angeles', kind: 'capital', ll: [-118.24, 34.05], country: 'us', supplies: [] },
  { id: 'seattle', name: 'Seattle', kind: 'capital', ll: [-122.33, 47.61], country: 'us', supplies: ['aircraft'] },
  { id: 'chicago', name: 'Chicago', kind: 'capital', ll: [-87.63, 41.88], country: 'us', supplies: ['steel'] },
  { id: 'montreal', name: 'Montreal', kind: 'capital', ll: [-73.57, 45.5], country: 'ca', supplies: ['aircraft'] },
  { id: 'newyork', name: 'New York', kind: 'capital', ll: [-74.0, 40.71], country: 'us', supplies: [] },
  { id: 'dallas', name: 'Dallas–Fort Worth', kind: 'capital', ll: [-97.04, 32.8], country: 'us', supplies: ['cattle'] },
  { id: 'atlanta', name: 'Atlanta', kind: 'capital', ll: [-84.39, 33.75], country: 'us', supplies: [] },

  // Towns
  { id: 'vancouver', name: 'Vancouver', kind: 'town', ll: [-123.12, 49.28], country: 'ca', supplies: ['lumber', 'salmon'] },
  { id: 'calgary', name: 'Calgary', kind: 'town', ll: [-114.07, 51.05], country: 'ca', supplies: ['cattle'] },
  { id: 'toronto', name: 'Toronto', kind: 'town', ll: [-79.38, 43.65], country: 'ca', supplies: ['automobiles'] },
  { id: 'sanfrancisco', name: 'San Francisco', kind: 'town', ll: [-122.42, 37.77], country: 'us', supplies: ['wine'] },
  { id: 'denver', name: 'Denver', kind: 'town', ll: [-104.99, 39.74], country: 'us', supplies: [] },
  { id: 'phoenix', name: 'Phoenix', kind: 'town', ll: [-112.07, 33.45], country: 'us', supplies: ['copper'] },
  { id: 'minneapolis', name: 'Minneapolis', kind: 'town', ll: [-93.27, 44.98], country: 'us', supplies: ['soybeans'] },
  { id: 'detroit', name: 'Detroit', kind: 'town', ll: [-83.05, 42.33], country: 'us', supplies: ['automobiles'] },
  { id: 'washington', name: 'Washington, D.C.', kind: 'town', ll: [-77.04, 38.9], country: 'us', supplies: [] },
  { id: 'houston', name: 'Houston', kind: 'town', ll: [-95.37, 29.76], country: 'us', supplies: ['oil'] },
  { id: 'neworleans', name: 'New Orleans', kind: 'town', ll: [-90.07, 29.95], country: 'us', supplies: ['soybeans'] },
  { id: 'miami', name: 'Miami', kind: 'town', ll: [-80.19, 25.76], country: 'us', supplies: [] },
  { id: 'monterrey', name: 'Monterrey', kind: 'town', ll: [-100.31, 25.69], country: 'mx', supplies: ['steel', 'automobiles'] },
  { id: 'guadalajara', name: 'Guadalajara', kind: 'town', ll: [-103.35, 20.67], country: 'mx', supplies: ['tequila', 'avocados'] },

  // Villages — Western Canada
  { id: 'victoria', name: 'Victoria', kind: 'village', ll: [-123.37, 48.43], country: 'ca', supplies: [], island: 'vancouverisland' },
  { id: 'princerupert', name: 'Prince Rupert', kind: 'village', ll: [-130.32, 54.32], country: 'ca', supplies: ['salmon'] },
  { id: 'kelowna', name: 'Kelowna', kind: 'village', ll: [-119.5, 49.89], country: 'ca', supplies: ['apples', 'wine'] },
  { id: 'fortmcmurray', name: 'Fort McMurray', kind: 'village', ll: [-111.38, 56.73], country: 'ca', supplies: ['oil'] },
  { id: 'saskatoon', name: 'Saskatoon', kind: 'village', ll: [-106.67, 52.13], country: 'ca', supplies: ['potash'] },
  { id: 'regina', name: 'Regina', kind: 'village', ll: [-104.62, 50.45], country: 'ca', supplies: ['wheat', 'potash'] },
  { id: 'winnipeg', name: 'Winnipeg', kind: 'village', ll: [-97.14, 49.9], country: 'ca', supplies: ['wheat'] },
  { id: 'thompson', name: 'Thompson', kind: 'village', ll: [-97.86, 55.74], country: 'ca', supplies: ['nickel'] },
  // Eastern Canada
  { id: 'sudbury', name: 'Sudbury', kind: 'village', ll: [-80.99, 46.49], country: 'ca', supplies: ['nickel'] },
  { id: 'quebeccity', name: 'Quebec City', kind: 'village', ll: [-71.21, 46.81], country: 'ca', supplies: ['maple'] },
  { id: 'septiles', name: 'Sept-Îles', kind: 'village', ll: [-66.38, 50.21], country: 'ca', supplies: ['iron'] },
  { id: 'halifax', name: 'Halifax', kind: 'village', ll: [-63.57, 44.65], country: 'ca', supplies: ['lobster', 'apples'] },
  { id: 'cornerbrook', name: 'Corner Brook', kind: 'village', ll: [-57.95, 48.95], country: 'ca', supplies: ['lumber'], island: 'newfoundland' },
  { id: 'stjohns', name: 'St. John’s', kind: 'village', ll: [-52.71, 47.56], country: 'ca', supplies: [], island: 'newfoundland' },
  // United States
  { id: 'portlandor', name: 'Portland', kind: 'village', ll: [-122.68, 45.52], country: 'us', supplies: ['lumber'] },
  { id: 'fresno', name: 'Fresno', kind: 'village', ll: [-119.79, 36.74], country: 'us', supplies: ['oranges'] },
  { id: 'saltlakecity', name: 'Salt Lake City', kind: 'village', ll: [-111.89, 40.76], country: 'us', supplies: ['copper'] },
  { id: 'elko', name: 'Elko', kind: 'village', ll: [-115.76, 40.83], country: 'us', supplies: ['gold'] },
  { id: 'gillette', name: 'Gillette', kind: 'village', ll: [-105.5, 44.29], country: 'us', supplies: ['coal'] },
  { id: 'duluth', name: 'Duluth', kind: 'village', ll: [-92.1, 46.79], country: 'us', supplies: ['iron'] },
  { id: 'desmoines', name: 'Des Moines', kind: 'village', ll: [-93.61, 41.59], country: 'us', supplies: ['corn', 'soybeans'] },
  { id: 'omaha', name: 'Omaha', kind: 'village', ll: [-95.93, 41.26], country: 'us', supplies: ['corn', 'cattle'] },
  { id: 'wichita', name: 'Wichita', kind: 'village', ll: [-97.34, 37.69], country: 'us', supplies: ['wheat', 'aircraft'] },
  { id: 'lubbock', name: 'Lubbock', kind: 'village', ll: [-101.85, 33.58], country: 'us', supplies: ['cotton'] },
  { id: 'memphis', name: 'Memphis', kind: 'village', ll: [-90.05, 35.15], country: 'us', supplies: ['cotton'] },
  { id: 'pittsburgh', name: 'Pittsburgh', kind: 'village', ll: [-79.99, 40.44], country: 'us', supplies: ['steel', 'coal'] },
  { id: 'charleston', name: 'Charleston (West Virginia)', kind: 'village', ll: [-81.63, 38.35], country: 'us', supplies: ['coal'] },
  { id: 'portlandme', name: 'Portland (Maine)', kind: 'village', ll: [-70.26, 43.66], country: 'us', supplies: ['lobster'] },
  { id: 'orlando', name: 'Orlando', kind: 'village', ll: [-81.38, 28.54], country: 'us', supplies: ['oranges'] },
  // Mexico
  { id: 'hermosillo', name: 'Hermosillo', kind: 'village', ll: [-110.96, 29.07], country: 'mx', supplies: ['copper', 'gold'] },
  { id: 'chihuahua', name: 'Chihuahua', kind: 'village', ll: [-106.09, 28.63], country: 'mx', supplies: ['cattle'] },
  { id: 'lapaz', name: 'La Paz', kind: 'village', ll: [-110.31, 24.14], country: 'mx', supplies: [] },
  { id: 'mazatlan', name: 'Mazatlán', kind: 'village', ll: [-106.41, 23.23], country: 'mx', supplies: ['corn'] },
  { id: 'zacatecas', name: 'Zacatecas', kind: 'village', ll: [-102.57, 22.77], country: 'mx', supplies: ['silver'] },
  { id: 'veracruz', name: 'Veracruz', kind: 'village', ll: [-96.13, 19.17], country: 'mx', supplies: ['oranges', 'coffee'] },
  { id: 'ciudaddelcarmen', name: 'Ciudad del Carmen', kind: 'village', ll: [-91.83, 18.65], country: 'mx', supplies: ['oil'] },
  { id: 'merida', name: 'Mérida', kind: 'village', ll: [-89.62, 20.97], country: 'mx', supplies: [] },
  { id: 'tapachula', name: 'Tapachula', kind: 'village', ll: [-92.26, 14.9], country: 'mx', supplies: ['coffee', 'bananas'] },
];

// ------------------------------------------------------------------ ferries
// Ends are city ids ('capital@othercity' = the cluster milepost nearest that
// city) or a point snapped to the nearest free land milepost (optionally on an island).

export type FerryEnd = string | { at: LL; island?: string };
export interface FerryDesign { id: string; name: string; ends: [FerryEnd, FerryEnd]; cost: number }
export const FERRIES: FerryDesign[] = [
  { id: 'tsawwassen', name: 'Strait of Georgia Ferry (Tsawwassen–Swartz Bay)', ends: ['vancouver', 'victoria'], cost: 6 },
  { id: 'insidepassage', name: 'Inside Passage Ferry (Port Hardy–Prince Rupert)', ends: [{ at: [-127.5, 50.7], island: 'vancouverisland' }, 'princerupert'], cost: 12 },
  { id: 'cabotstrait', name: 'Cabot Strait Ferry (North Sydney–Port aux Basques)', ends: [{ at: [-60.25, 46.2] }, { at: [-59.13, 47.57], island: 'newfoundland' }], cost: 8 },
  { id: 'gulfofmaine', name: 'Gulf of Maine Ferry (Bar Harbor–Yarmouth)', ends: [{ at: [-68.2, 44.39] }, { at: [-66.12, 43.84] }], cost: 8 },
  { id: 'bajasur', name: 'Sea of Cortez Ferry (La Paz–Mazatlán)', ends: ['lapaz', 'mazatlan'], cost: 10 },
  { id: 'topolobampo', name: 'Sea of Cortez Ferry (La Paz–Topolobampo)', ends: ['lapaz', { at: [-109.05, 25.6] }], cost: 8 },
];

// ------------------------------------------------------------------ regions (event targets)

export const REGIONS: { id: string; name: string; seeds: LL[] }[] = [
  { id: 'W', name: 'Pacific Coast', seeds: [[-123.0, 47.0], [-121.0, 38.5], [-117.5, 34.0], [-126.0, 52.0], [-129.0, 54.5], [-122.0, 43.0]] },
  { id: 'R', name: 'Rockies & Desert Southwest', seeds: [[-116.5, 51.0], [-111.5, 45.5], [-107.0, 39.5], [-116.0, 40.0], [-111.5, 34.0], [-106.5, 34.0], [-120.5, 54.5]] },
  { id: 'P', name: 'Great Plains & Prairies', seeds: [[-112.5, 53.5], [-106.0, 51.5], [-99.0, 50.5], [-100.0, 45.0], [-99.0, 39.5], [-100.0, 34.5], [-97.5, 31.0], [-96.0, 57.0], [-110.0, 57.5]] },
  { id: 'L', name: 'Great Lakes & Midwest', seeds: [[-93.0, 45.5], [-89.0, 42.0], [-84.5, 40.5], [-82.5, 44.0], [-86.0, 48.5], [-80.0, 48.5], [-93.0, 39.5], [-79.0, 43.5]] },
  { id: 'E', name: 'Northeast & Atlantic Canada', seeds: [[-75.5, 40.5], [-72.0, 43.0], [-74.0, 46.5], [-67.0, 46.5], [-63.0, 45.0], [-66.0, 52.5], [-56.0, 48.5], [-77.0, 38.5], [-74.0, 54.0]] },
  { id: 'S', name: 'South & Gulf Coast', seeds: [[-84.5, 33.5], [-81.5, 28.5], [-90.0, 32.0], [-94.5, 30.0], [-86.5, 36.0], [-80.0, 35.0], [-92.0, 35.5]] },
  { id: 'M', name: 'Mexico', seeds: [[-99.0, 20.0], [-104.0, 25.5], [-111.5, 28.0], [-90.0, 18.5], [-94.0, 16.8], [-112.0, 25.5], [-100.0, 27.5]] },
];

// ------------------------------------------------------------------ features (map labels)

export const FEATURES: { id: string; name: string; kind: 'range' | 'desert' | 'basin' | 'plateau' | 'plain' | 'island' | 'delta' | 'glacier' | 'other'; at: LL }[] = [
  { id: 'rockies', name: 'Rocky Mountains', kind: 'range', at: [-111.0, 45.0] },
  { id: 'coastmountains', name: 'Coast Mountains', kind: 'range', at: [-127.0, 53.0] },
  { id: 'cascades', name: 'Cascade Range', kind: 'range', at: [-121.7, 44.5] },
  { id: 'sierranevada', name: 'Sierra Nevada', kind: 'range', at: [-119.0, 37.6] },
  { id: 'greatbasin', name: 'Great Basin', kind: 'basin', at: [-116.5, 39.0] },
  { id: 'coloradoplateau', name: 'Colorado Plateau', kind: 'plateau', at: [-110.5, 37.0] },
  { id: 'sonoran', name: 'Sonoran Desert', kind: 'desert', at: [-112.5, 31.5] },
  { id: 'chihuahuan', name: 'Chihuahuan Desert', kind: 'desert', at: [-104.5, 29.5] },
  { id: 'greatplains', name: 'Great Plains', kind: 'plain', at: [-101.0, 42.0] },
  { id: 'canadianshield', name: 'Canadian Shield', kind: 'plateau', at: [-87.0, 53.0] },
  { id: 'hudsonbay', name: 'Hudson Bay', kind: 'other', at: [-88.0, 56.0] },
  { id: 'greatlakes', name: 'Great Lakes', kind: 'other', at: [-84.8, 44.5] },
  { id: 'appalachians', name: 'Appalachian Mountains', kind: 'range', at: [-80.5, 38.0] },
  { id: 'mississippidelta', name: 'Mississippi Delta', kind: 'delta', at: [-89.8, 29.4] },
  { id: 'florida', name: 'Florida Peninsula', kind: 'other', at: [-81.4, 28.0] },
  { id: 'baja', name: 'Baja California', kind: 'other', at: [-113.5, 28.5] },
  { id: 'sierramadre', name: 'Sierra Madre Occidental', kind: 'range', at: [-106.6, 26.0] },
  { id: 'volcanicbelt', name: 'Trans-Mexican Volcanic Belt', kind: 'range', at: [-100.5, 19.6] },
  { id: 'yucatan', name: 'Yucatán Peninsula', kind: 'other', at: [-89.0, 20.2] },
  { id: 'tehuantepec', name: 'Isthmus of Tehuantepec', kind: 'other', at: [-95.0, 17.2] },
];
