/**
 * "Play by link": a whole game travels inside a URL fragment (`#play=…`).
 *
 * Payload = the game's setup + the full action log + a hash of the resulting
 * state. The receiver re-creates the game with `createGame`, replays every
 * action through `applyAction` and checks the hash, so a link can only ever
 * describe a position the rules allow (or it is rejected).
 *
 *   JSON { v, appVersion, gameId, contentId, mv?, seed, createdAt, winCash, seats,
 *          sender, actions: "<compact action string>", stateHash }
 *   (mv = board version, MapDef.version; omitted for boards still at version 1)
 *   -> UTF-8 -> deflate-raw (CompressionStream) -> base64url
 *
 * Browser built-ins only (CompressionStream, crypto.subtle, TextEncoder,
 * btoa/atob); the same code runs under `node --test`. No DOM.
 */
import { getContent } from '../content/registry.ts';
import { applyAction, createGame, inBounds, neighbourCoords, rowCol, toId } from '../engine/index.ts';
import type { Action, GameContent, GameState, MapDef, MilepostId, PlayerKind } from '../engine/types.ts';

/** Link format version (bump only for incompatible payload changes). */
export const LINK_VERSION = 1;
/**
 * App version written into links, used only to explain a mismatch to the
 * user. Keep in step with package.json "version" (a test checks this).
 */
export const APP_VERSION = '0.1.0';
/** Fragment key: `<site>/#play=<payload>`. */
export const LINK_KEY = 'play';
/** Refuse to inflate payloads bigger than this (protects against zip bombs). */
const MAX_JSON_BYTES = 4 * 1024 * 1024;

export interface LinkSeat {
  name: string;
  color: string;
  kind: PlayerKind;
}

/** Everything `createGame` needs to rebuild the starting position. */
export interface LinkSetup {
  gameId: string;
  contentId: string;
  seed: number;
  createdAt: number;
  /** Cash target (game length); absent = the content default. */
  winCash?: number;
  seats: LinkSeat[];
}

export interface GamePayload {
  appVersion: string;
  setup: LinkSetup;
  actions: Action[];
  /** Hash (see `stateHash`) of the state after replaying `actions`. */
  stateHash: string;
  /** Seats controlled by the device that made the link (hint for the Join screen). */
  sender: number[];
}

export type LinkErrorCode = 'damaged' | 'newer' | 'content' | 'oldmap' | 'illegal' | 'hash';

export class LinkError extends Error {
  readonly code: LinkErrorCode;
  /** The link's game id, when it could be read (set for 'oldmap', so the app can offer to delete its copy). */
  readonly gameId?: string;
  constructor(code: LinkErrorCode, message: string, gameId?: string) {
    super(message);
    this.code = code;
    this.name = 'LinkError';
    if (gameId != null) this.gameId = gameId;
  }
}

const UPDATE = 'Update the app: open it once while online, then open the link again.';

function versionNote(theirs: string): string {
  return theirs && theirs !== APP_VERSION ? ` The link was made with version ${theirs}; this phone has ${APP_VERSION}.` : '';
}

// ------------------------------------------------------------ canonical hash

/** JSON with object keys sorted (undefined members dropped), so equal states hash equally. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : canonicalJson(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  const parts: string[] = [];
  for (const k of Object.keys(o).sort()) {
    const x = o[k];
    if (x === undefined || typeof x === 'function') continue;
    parts.push(`${JSON.stringify(k)}:${canonicalJson(x)}`);
  }
  return `{${parts.join(',')}}`;
}

/** SHA-256 of the canonical JSON of the state, first 128 bits as hex. */
export async function stateHash(state: GameState): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(state));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let hex = '';
  for (let i = 0; i < 16; i++) hex += digest[i].toString(16).padStart(2, '0');
  return hex;
}

// ------------------------------------------------------------ compact actions
//
// One action = `<code><player><args>`, actions joined by ';'.
//   b build <path>     m move <path>        t placeTrain <milepost>
//   f buildFerry <id>  u upgrade <train>    k pickup <good>     x dump <good>
//   d deliver <cardId>.<demandIndex>        q quizBonus <amount>
//   h discardHand      e endTurn
// Paths: `<milepost><steps>` where each step is a lattice direction a–f (the
// index into `neighbourCoords`); a non-adjacent hop (ferry) starts a new
// `,<milepost>` segment. Strings are encodeURIComponent-escaped.

const DIRS = 'abcdef';

function encodePath(map: MapDef, path: readonly MilepostId[]): string {
  let out = '';
  for (let i = 0; i < path.length; i++) {
    const id = path[i];
    if (!Number.isInteger(id) || id < 0) throw new Error(`Bad milepost in path: ${id}`);
    if (i > 0) {
      const { row, col } = rowCol(map, path[i - 1]);
      const k = neighbourCoords(row, col).findIndex(([r, c]) => inBounds(map, r, c) && toId(map, r, c) === id);
      if (k >= 0) {
        out += DIRS[k];
        continue;
      }
      out += ',';
    }
    out += String(id);
  }
  return out;
}

function decodePath(map: MapDef, s: string): MilepostId[] {
  const path: MilepostId[] = [];
  for (const seg of s.split(',')) {
    const m = /^(\d+)([a-f]*)$/.exec(seg);
    if (!m) throw new Error('bad path');
    let id = Number(m[1]);
    path.push(id);
    for (const ch of m[2]) {
      const { row, col } = rowCol(map, id);
      const [r, c] = neighbourCoords(row, col)[DIRS.indexOf(ch)];
      if (!inBounds(map, r, c)) throw new Error('bad path step');
      id = toId(map, r, c);
      path.push(id);
    }
  }
  return path;
}

const enc = (s: string) => encodeURIComponent(s);

function encodeAction(map: MapDef, a: Action): string {
  if (!Number.isInteger(a.player) || a.player < 0 || a.player > 9) throw new Error(`Bad player in action: ${a.player}`);
  const p = String(a.player);
  switch (a.type) {
    case 'build':
      return `b${p}${encodePath(map, a.path)}`;
    case 'move':
      return `m${p}${encodePath(map, a.path)}`;
    case 'placeTrain':
      return `t${p}${a.at}`;
    case 'buildFerry':
      return `f${p}${enc(a.ferryId)}`;
    case 'upgrade':
      return `u${p}${enc(a.to)}`;
    case 'pickup':
      return `k${p}${enc(a.goodId)}`;
    case 'dump':
      return `x${p}${enc(a.goodId)}`;
    case 'deliver':
      return `d${p}${a.cardId}.${a.demandIndex}`;
    case 'quizBonus':
      return `q${p}${a.amount}`;
    case 'discardHand':
      return `h${p}`;
    case 'endTurn':
      return `e${p}`;
    default:
      throw new Error(`Cannot encode action ${(a as { type: string }).type}`);
  }
}

function int(s: string): number {
  if (!/^\d+$/.test(s)) throw new Error('bad number');
  return Number(s);
}

function decodeAction(map: MapDef, s: string): Action {
  const code = s[0];
  const player = int(s[1] ?? '');
  const rest = s.slice(2);
  const str = () => {
    if (!rest) throw new Error('missing value');
    return decodeURIComponent(rest);
  };
  switch (code) {
    case 'b':
      return { type: 'build', player, path: decodePath(map, rest) };
    case 'm':
      return { type: 'move', player, path: decodePath(map, rest) };
    case 't':
      return { type: 'placeTrain', player, at: int(rest) };
    case 'f':
      return { type: 'buildFerry', player, ferryId: str() };
    case 'u':
      return { type: 'upgrade', player, to: str() as Extract<Action, { type: 'upgrade' }>['to'] };
    case 'k':
      return { type: 'pickup', player, goodId: str() };
    case 'x':
      return { type: 'dump', player, goodId: str() };
    case 'd': {
      const m = /^(\d+)\.([012])$/.exec(rest);
      if (!m) throw new Error('bad deliver');
      return { type: 'deliver', player, cardId: Number(m[1]), demandIndex: Number(m[2]) as 0 | 1 | 2 };
    }
    case 'q':
      return { type: 'quizBonus', player, amount: int(rest) };
    case 'h':
      if (rest) throw new Error('bad action');
      return { type: 'discardHand', player };
    case 'e':
      if (rest) throw new Error('bad action');
      return { type: 'endTurn', player };
    default:
      throw new Error(`unknown action code ${code}`);
  }
}

export function encodeActions(content: GameContent, actions: readonly Action[]): string {
  return actions.map((a) => encodeAction(content.map, a)).join(';');
}

export function decodeActions(content: GameContent, s: string): Action[] {
  if (!s) return [];
  return s.split(';').map((x) => decodeAction(content.map, x));
}

/** Canonical one-string form of an action (for comparing logs). */
export function actionKey(content: GameContent, a: Action): string {
  return encodeAction(content.map, a);
}

// ------------------------------------------------------------ bytes <-> text

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pump(input: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const done = writer.write(input as Uint8Array<ArrayBuffer>).then(() => writer.close());
  done.catch(() => undefined);
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    total += value.length;
    if (total > limit) {
      void reader.cancel();
      throw new Error('payload too large');
    }
    chunks.push(value);
  }
  await done;
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export async function deflateText(text: string): Promise<string> {
  const bytes = await pump(new TextEncoder().encode(text), new CompressionStream('deflate-raw'), Infinity);
  return toBase64Url(bytes);
}

export async function inflateText(b64: string): Promise<string> {
  const bytes = await pump(fromBase64Url(b64), new DecompressionStream('deflate-raw'), MAX_JSON_BYTES);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

// ------------------------------------------------------------ payload

interface WireV1 {
  v: number;
  appVersion: string;
  gameId: string;
  contentId: string;
  /** Board version (MapDef.version); absent = 1, which includes every link made before versions existed. */
  mv?: number;
  seed: number;
  createdAt: number;
  winCash?: number;
  seats: [string, string, string][];
  sender: number[];
  actions: string;
  stateHash: string;
}

export function replay(
  content: GameContent,
  setup: LinkSetup,
  actions: readonly Action[],
): { ok: true; state: GameState } | { ok: false; index: number; error: string } {
  let state: GameState;
  try {
    state = createGame(content, {
      id: setup.gameId,
      createdAt: setup.createdAt,
      seed: setup.seed,
      winCash: setup.winCash,
      players: setup.seats.map((s) => ({ name: s.name, color: s.color, kind: s.kind })),
    });
  } catch (err) {
    return { ok: false, index: -1, error: (err as Error).message };
  }
  for (let i = 0; i < actions.length; i++) {
    let r;
    try {
      r = applyAction(content, state, actions[i]);
    } catch (err) {
      r = { ok: false as const, error: (err as Error).message || 'engine error' };
    }
    if (!r.ok) return { ok: false, index: i, error: r.error };
    state = r.state;
  }
  return { ok: true, state };
}

/** Builds a payload for the current game (hash computed from `state`). */
export async function makePayload(setup: LinkSetup, actions: readonly Action[], state: GameState, sender: number[]): Promise<GamePayload> {
  return { appVersion: APP_VERSION, setup, actions: actions.slice(), stateHash: await stateHash(state), sender: sender.slice() };
}

/** Payload -> base64url text (the part after `#play=`). */
export async function encodePayload(p: GamePayload, resolve: (id: string) => GameContent | undefined = getContent): Promise<string> {
  const content = resolve(p.setup.contentId);
  if (!content) throw new Error(`Unknown map ${p.setup.contentId}`);
  const wire: WireV1 = {
    v: LINK_VERSION,
    appVersion: p.appVersion,
    gameId: p.setup.gameId,
    contentId: p.setup.contentId,
    ...(content.map.version != null && content.map.version !== 1 ? { mv: content.map.version } : {}),
    seed: p.setup.seed,
    createdAt: p.setup.createdAt,
    winCash: p.setup.winCash,
    seats: p.setup.seats.map((s) => [s.name, s.color, s.kind]),
    sender: p.sender,
    actions: encodeActions(content, p.actions),
    stateHash: p.stateHash,
  };
  return deflateText(JSON.stringify(wire));
}

const DAMAGED =
  'This link is incomplete or damaged: it may have been cut off when it was sent. Ask for it again, or copy the whole message and use “Paste game link”.';

const isStr = (x: unknown): x is string => typeof x === 'string';
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

/**
 * Decodes and fully verifies a payload: replays every action and checks the
 * state hash. Throws `LinkError` with a user-facing message.
 */
export async function openPayload(
  text: string,
  resolve: (id: string) => GameContent | undefined = getContent,
): Promise<{ payload: GamePayload; state: GameState; content: GameContent }> {
  let w: WireV1;
  try {
    w = JSON.parse(await inflateText(text.trim())) as WireV1;
  } catch {
    throw new LinkError('damaged', DAMAGED);
  }
  if (!w || typeof w !== 'object' || !isInt(w.v)) throw new LinkError('damaged', DAMAGED);
  if (w.v > LINK_VERSION) {
    throw new LinkError('newer', `This link was made by a newer version of Chalkline Rails.${versionNote(String(w.appVersion ?? ''))} ${UPDATE}`);
  }
  const okSeats =
    Array.isArray(w.seats) &&
    w.seats.length >= 1 &&
    w.seats.length <= 6 &&
    w.seats.every((s) => Array.isArray(s) && isStr(s[0]) && isStr(s[1]) && (s[2] === 'human' || s[2] === 'ai'));
  if (
    !isStr(w.gameId) ||
    !w.gameId ||
    !isStr(w.contentId) ||
    (w.mv != null && !isInt(w.mv)) ||
    !isInt(w.seed) ||
    typeof w.createdAt !== 'number' ||
    (w.winCash != null && typeof w.winCash !== 'number') ||
    !okSeats ||
    !isStr(w.actions) ||
    !isStr(w.stateHash) ||
    !Array.isArray(w.sender) ||
    !w.sender.every(isInt)
  ) {
    throw new LinkError('damaged', DAMAGED);
  }
  const appVersion = isStr(w.appVersion) ? w.appVersion : '';
  const content = resolve(w.contentId);
  if (!content) {
    throw new LinkError('content', `This game is played on a map this app does not have (“${w.contentId}”).${versionNote(appVersion)} ${UPDATE}`);
  }
  // Board version: links from before versions existed carry none (= 1).
  const linkMap = w.mv ?? 1;
  const installedMap = content.map.version ?? 1;
  if (linkMap > installedMap) {
    throw new LinkError('newer', `This game is played on a newer version of the ${content.map.name} map than this app has.${versionNote(appVersion)} ${UPDATE}`);
  }
  if (linkMap < installedMap) {
    throw new LinkError(
      'oldmap',
      `This game was played on an older version of the ${content.map.name} map and can’t be continued. Start a new game on the current map and send your friends a fresh link.`,
      w.gameId,
    );
  }
  let actions: Action[];
  try {
    actions = decodeActions(content, w.actions);
  } catch {
    throw new LinkError('damaged', DAMAGED);
  }
  const setup: LinkSetup = {
    gameId: w.gameId,
    contentId: w.contentId,
    seed: w.seed,
    createdAt: w.createdAt,
    ...(w.winCash != null ? { winCash: w.winCash } : {}),
    seats: w.seats.map(([name, color, kind]) => ({ name, color, kind: kind as PlayerKind })),
  };
  const r = replay(content, setup, actions);
  if (!r.ok) {
    const where = r.index < 0 ? 'The game setup' : `Move ${r.index + 1} of ${actions.length}`;
    throw new LinkError(
      'illegal',
      `${where} in this link is not allowed by the rules on this phone (${r.error}). The link may have been changed, or the two phones run different versions of the app.${versionNote(appVersion)} ${UPDATE}`,
    );
  }
  if ((await stateHash(r.state)) !== w.stateHash) {
    throw new LinkError(
      'hash',
      `This link does not add up: replaying its moves gives a different game than the one that was sent. It was probably edited, or the two phones run different versions of the app.${versionNote(appVersion)} ${UPDATE}`,
    );
  }
  return { payload: { appVersion, setup, actions, stateHash: w.stateHash, sender: w.sender }, state: r.state, content };
}

// ------------------------------------------------------------ links

/** `<base>#play=<payload>`; `base` is the app URL without its fragment. */
export function linkFor(base: string, payload: string): string {
  return `${base.split('#')[0]}#${LINK_KEY}=${payload}`;
}

/**
 * Finds the payload in a pasted link or message (or a bare payload). Returns
 * null when nothing that looks like a game link is present.
 */
export function extractPayload(text: string): string | null {
  const t = text.trim();
  const m = new RegExp(`[#&]${LINK_KEY}=([A-Za-z0-9_-]+)`).exec(t);
  if (m) return m[1];
  if (/^[A-Za-z0-9_-]{24,}$/.test(t)) return t;
  return null;
}

// ------------------------------------------------------------ merging logs

export type MergeVerdict = 'same' | 'advance' | 'stale' | 'diverged';

/**
 * Compares a device's local log with an incoming one:
 *  - 'same'     identical: already up to date
 *  - 'advance'  local is a strict prefix of incoming: accept the incoming log
 *  - 'stale'    incoming is a strict prefix of local: an old link, keep local
 *  - 'diverged' they disagree at some action: keep local
 */
export function compareLogs(content: GameContent, local: readonly Action[], incoming: readonly Action[]): MergeVerdict {
  const n = Math.min(local.length, incoming.length);
  for (let i = 0; i < n; i++) {
    if (actionKey(content, local[i]) !== actionKey(content, incoming[i])) return 'diverged';
  }
  if (local.length === incoming.length) return 'same';
  return local.length < incoming.length ? 'advance' : 'stale';
}
