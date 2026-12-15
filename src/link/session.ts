/**
 * Who plays what on this device, for games played by link (pure, no DOM).
 *
 * A link game's save record carries a `LinkInfo`: the setup, the complete
 * action log (every applied action, human and AI, in order) and the seats this
 * device controls. Seats not in `mySeats` that are human belong to friends on
 * other phones; AI seats are played by whichever device holds the "baton".
 */
import type { Action, GameState } from '../engine/types.ts';
import type { LinkSetup } from './codec.ts';

export interface LinkInfo {
  setup: LinkSetup;
  /** Every action applied since createGame, in order. */
  actions: Action[];
  /** Seats (player ids) this device controls. */
  mySeats: number[];
  /** True on the device that created the game (it plays any AI turns before the first human action). */
  creator: boolean;
  /** Length of `actions` when this device last sent a link (absent = never sent). */
  sentAt?: number;
}

/** Seat kinds as the New game screen offers them. */
export type SeatKind = 'human' | 'ai' | 'remote';

/** Does this device control `seat`? Non-link games: every human seat is local. */
export function controlsSeat(state: GameState, link: LinkInfo | null | undefined, seat: number): boolean {
  const p = state.players[seat];
  if (!p || p.kind !== 'human') return false;
  return link ? link.mySeats.includes(seat) : true;
}

/** Human seats this device plays. */
export function localHumans(state: GameState, link: LinkInfo | null | undefined): number[] {
  return state.players.filter((p) => controlsSeat(state, link, p.id)).map((p) => p.id);
}

/**
 * Should this device play the AI seat whose turn it is? Only the device that
 * owns the most recent human action holds the baton (the creator before any
 * human has acted). This keeps two phones from both playing the same AI turn.
 */
export function holdsBaton(state: GameState, link: LinkInfo | null | undefined): boolean {
  if (!link) return true;
  for (let i = link.actions.length - 1; i >= 0; i--) {
    const seat = link.actions[i].player;
    if (state.players[seat]?.kind === 'human') return link.mySeats.includes(seat);
  }
  return link.creator;
}

export type TurnOwner =
  | { kind: 'local' } // a seat this device plays (or an AI it plays)
  | { kind: 'remote'; seat: number } // a friend's seat: send them the link
  | { kind: 'remoteAi'; seat: number } // an AI another phone will play
  | { kind: 'over' };

/** Whose move is it, from this device's point of view? */
export function turnOwner(state: GameState, link: LinkInfo | null | undefined): TurnOwner {
  if (state.phase === 'gameOver') return { kind: 'over' };
  const seat = state.turn.player;
  const p = state.players[seat];
  if (!link || !p) return { kind: 'local' };
  if (p.kind === 'human') return link.mySeats.includes(seat) ? { kind: 'local' } : { kind: 'remote', seat };
  return holdsBaton(state, link) ? { kind: 'local' } : { kind: 'remoteAi', seat };
}

/** The friend to send the game to now (the seat whose turn it is), or null. */
export function sendTarget(state: GameState, link: LinkInfo | null | undefined): number | null {
  const o = turnOwner(state, link);
  return o.kind === 'remote' ? o.seat : null;
}

/**
 * Default seats for the Join screen: the current player if they are a human
 * the sender does not control, else the first such human seat.
 */
export function defaultJoinSeats(state: GameState, sender: readonly number[]): number[] {
  const free = state.players.filter((p) => p.kind === 'human' && !sender.includes(p.id)).map((p) => p.id);
  if (free.includes(state.turn.player)) return [state.turn.player];
  return free.length ? [free[0]] : [];
}
