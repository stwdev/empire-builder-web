import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAction } from '../engine/index.ts';
import type { Action, GameContent, GameState } from '../engine/index.ts';
import { tinyContent } from '../engine/__fixtures__/tiny.ts';
import { getContent } from '../content/registry.ts';
import { chooseTurn } from '../ai/bot.ts';
import {
  APP_VERSION,
  canonicalJson,
  compareLogs,
  decodeActions,
  deflateText,
  encodeActions,
  encodePayload,
  extractPayload,
  inflateText,
  LINK_VERSION,
  LinkError,
  linkFor,
  makePayload,
  openPayload,
  replay,
  stateHash,
} from './codec.ts';
import type { LinkSetup } from './codec.ts';
import { defaultJoinSeats, holdsBaton, turnOwner } from './session.ts';
import type { LinkInfo } from './session.ts';

const colors = ['#c33', '#33c', '#3a3', '#c90', '#909', '#099'];

const resolveTiny = (id: string): GameContent | undefined => (id === tinyContent.map.id ? tinyContent : getContent(id));

function setupFor(content: GameContent, kinds: ('human' | 'ai')[], seed: number, winCash?: number): LinkSetup {
  return {
    gameId: `g-${content.map.id}-${seed}`,
    contentId: content.map.id,
    seed,
    createdAt: 1765000000000 + seed,
    ...(winCash != null ? { winCash } : {}),
    seats: kinds.map((kind, i) => ({ name: `P${i + 1}`, color: colors[i], kind })),
  };
}

function start(content: GameContent, setup: LinkSetup): GameState {
  const r = replay(content, setup, []);
  assert.ok(r.ok);
  return r.state;
}

/** Plays whole bot turns (every seat played by the bot) until game over or the turn cap. */
function botGame(content: GameContent, setup: LinkSetup, maxTurns: number): { state: GameState; actions: Action[] } {
  let s = start(content, setup);
  const actions: Action[] = [];
  for (let t = 0; t < maxTurns && s.phase !== 'gameOver'; t++) {
    const p = s.turn.player;
    for (const a of chooseTurn(content, s, p)) {
      const r = applyAction(content, s, a);
      if (!r.ok) assert.fail(`illegal ${a.type}: ${r.error}`);
      s = r.state;
      actions.push(a);
      if (s.turn.player !== p || s.phase === 'gameOver') break;
    }
  }
  return { state: s, actions };
}

async function rejectCode(p: Promise<unknown>, code: string): Promise<LinkError> {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof LinkError, `expected LinkError, got ${String(err)}`);
    assert.equal(err.code, code, err.message);
    return err;
  }
  assert.fail(`expected rejection with ${code}`);
}

/** Rewrites the JSON inside a payload. */
async function tamper(payload: string, fn: (w: Record<string, unknown>) => void): Promise<string> {
  const w = JSON.parse(await inflateText(payload)) as Record<string, unknown>;
  fn(w);
  return deflateText(JSON.stringify(w));
}

const tinyGame = botGame(tinyContent, setupFor(tinyContent, ['human', 'ai', 'human', 'ai'], 5, 120), 150);

describe('play by link: codec', () => {
  it('APP_VERSION matches package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
    assert.equal(APP_VERSION, pkg.version);
  });

  it('canonical JSON ignores key order and undefined members', () => {
    assert.equal(canonicalJson({ b: 1, a: [1, { d: undefined, c: 'x' }] }), canonicalJson({ a: [1, { c: 'x' }], b: 1 }));
  });

  it('action strings round-trip exactly (including ferry hops)', () => {
    const { actions } = tinyGame;
    assert.ok(actions.length > 50);
    const s = encodeActions(tinyContent, actions);
    assert.deepEqual(decodeActions(tinyContent, s), actions);
    const extra: Action[] = [
      { type: 'move', player: 1, path: [73, 74, 97, 98] }, // non-adjacent hop -> new segment
      { type: 'buildFerry', player: 0, ferryId: 'a;b,c' }, // separators are escaped
      { type: 'quizBonus', player: 2, amount: 2 },
      { type: 'deliver', player: 3, cardId: 12, demandIndex: 2 },
      { type: 'upgrade', player: 0, to: 'express' },
      { type: 'discardHand', player: 5 },
    ];
    assert.deepEqual(decodeActions(tinyContent, encodeActions(tinyContent, extra)), extra);
  });

  it('payload round-trip: replay reproduces the same state and hash', async () => {
    const setup = setupFor(tinyContent, ['human', 'ai', 'human', 'ai'], 5, 120);
    const p = await makePayload(setup, tinyGame.actions, tinyGame.state, [0]);
    const text = await encodePayload(p, resolveTiny);
    assert.match(text, /^[A-Za-z0-9_-]+$/);
    const opened = await openPayload(text, resolveTiny);
    assert.deepEqual(opened.payload.setup, setup);
    assert.deepEqual(opened.payload.actions, tinyGame.actions);
    assert.deepEqual(opened.payload.sender, [0]);
    assert.equal(await stateHash(opened.state), await stateHash(tinyGame.state));
    assert.equal(canonicalJson(opened.state), canonicalJson(tinyGame.state));
  });

  it('a full 4-seat bot game on South America replays to the same hash', async () => {
    const content = getContent('south-america')!;
    const setup = setupFor(content, ['human', 'human', 'ai', 'ai'], 7, 250);
    const g = botGame(content, setup, 2000);
    assert.equal(g.state.phase, 'gameOver');
    const text = await encodePayload(await makePayload(setup, g.actions, g.state, [0]));
    const opened = await openPayload(text);
    assert.equal(opened.state.phase, 'gameOver');
    assert.equal(await stateHash(opened.state), await stateHash(g.state));
  });

  it('rejects a tampered action, a tampered hash and a truncated payload', async () => {
    const setup = setupFor(tinyContent, ['human', 'ai', 'human', 'ai'], 5, 120);
    const text = await encodePayload(await makePayload(setup, tinyGame.actions, tinyGame.state, [0]), resolveTiny);

    // an illegal action: someone ends a turn that is not theirs
    const illegal = await tamper(text, (w) => {
      const acts = String(w.actions).split(';');
      acts.splice(3, 0, 'e9');
      w.actions = acts.join(';');
    });
    const e1 = await rejectCode(openPayload(illegal, resolveTiny), 'illegal');
    assert.match(e1.message, /Move 4 of/);

    // a legal-looking edit (more cash to win) changes the outcome -> hash mismatch
    const edited = await tamper(text, (w) => {
      w.winCash = 9999;
    });
    await rejectCode(openPayload(edited, resolveTiny), 'hash');

    const badHash = await tamper(text, (w) => {
      w.stateHash = '0'.repeat(32);
    });
    const e2 = await rejectCode(openPayload(badHash, resolveTiny), 'hash');
    assert.match(e2.message, /Update the app/);

    await rejectCode(openPayload(text.slice(0, Math.floor(text.length * 0.7)), resolveTiny), 'damaged');
    await rejectCode(openPayload('not a link!', resolveTiny), 'damaged');
    await rejectCode(openPayload(await deflateText('{"v":1}'), resolveTiny), 'damaged');
  });

  it('explains unknown maps and newer link versions', async () => {
    const setup = setupFor(tinyContent, ['human', 'human'], 3);
    const text = await encodePayload(await makePayload(setup, [], start(tinyContent, setup), [0]), resolveTiny);
    const e = await rejectCode(openPayload(text, () => undefined), 'content');
    assert.match(e.message, /tiny/);
    const newer = await tamper(text, (w) => {
      w.v = LINK_VERSION + 1;
      w.appVersion = '9.0.0';
    });
    const e2 = await rejectCode(openPayload(newer, resolveTiny), 'newer');
    assert.match(e2.message, /9\.0\.0/);
  });

  it('carries the board version and refuses games from an older (or newer) board', async () => {
    const na = getContent('north-america')!;
    assert.equal(na.map.version, 2);
    const setup = setupFor(na, ['human', 'ai', 'human'], 11);
    const g = botGame(na, setup, 12);
    const text = await encodePayload(await makePayload(setup, g.actions, g.state, [0]));
    const wire = JSON.parse(await inflateText(text)) as Record<string, unknown>;
    assert.equal(wire.mv, 2);
    const opened = await openPayload(text);
    assert.equal(await stateHash(opened.state), await stateHash(g.state));

    // a link made before board versions existed (no mv) is a game on the old Alaska-to-Panama board
    const old = await tamper(text, (w) => {
      delete w.mv;
    });
    const e = await rejectCode(openPayload(old), 'oldmap');
    assert.match(e.message, /older version of the North America map and can’t be continued/);
    assert.equal(e.gameId, setup.gameId);
    await rejectCode(openPayload(await tamper(text, (w) => { w.mv = 1; })), 'oldmap');
    await rejectCode(openPayload(await tamper(text, (w) => { w.mv = 3; })), 'newer');
    await rejectCode(openPayload(await tamper(text, (w) => { w.mv = 'x'; })), 'damaged');
  });

  for (const [id, name, mv] of [['south-america', 'South America', 2], ['europe', 'Europe', 3]] as const) {
    it(`refuses ${name} links from an older board (current version ${mv})`, async () => {
      const c = getContent(id)!;
      assert.equal(c.map.version, mv);
      const setup = setupFor(c, ['human', 'ai'], 7);
      const g = botGame(c, setup, 6);
      const text = await encodePayload(await makePayload(setup, g.actions, g.state, [0]));
      const wire = JSON.parse(await inflateText(text)) as Record<string, unknown>;
      assert.equal(wire.mv, mv);
      const opened = await openPayload(text);
      assert.equal(await stateHash(opened.state), await stateHash(g.state));
      const e = await rejectCode(openPayload(await tamper(text, (w) => { delete w.mv; })), 'oldmap');
      assert.match(e.message, new RegExp(`older version of the ${name} map and can’t be continued`));
      assert.equal(e.gameId, setup.gameId);
      for (let old = 1; old < mv; old++) await rejectCode(openPayload(await tamper(text, (w) => { w.mv = old; })), 'oldmap');
      await rejectCode(openPayload(await tamper(text, (w) => { w.mv = mv + 1; })), 'newer');
    });
  }

  it('boards still at version 1 send no board version and old links keep working', async () => {
    const mer = getContent('meridia')!;
    assert.equal(mer.map.version, undefined);
    const setup = setupFor(mer, ['human', 'human'], 4);
    const text = await encodePayload(await makePayload(setup, [], start(mer, setup), [0]));
    const wire = JSON.parse(await inflateText(text)) as Record<string, unknown>;
    assert.ok(!('mv' in wire));
    await openPayload(text);
    // an explicit mv: 1 is the same board
    await openPayload(await tamper(text, (w) => { w.mv = 1; }));
  });

  it('builds links under a sub-path and finds payloads in pasted text', () => {
    const url = linkFor('https://example.github.io/empire-builder-web/#old', 'abc_DEF-123');
    assert.equal(url, 'https://example.github.io/empire-builder-web/#play=abc_DEF-123');
    assert.equal(extractPayload(`Your turn, Bram! ${url} see you`), 'abc_DEF-123');
    assert.equal(extractPayload('hello'), null);
  });
});

describe('play by link: merging', () => {
  const a = tinyGame.actions;
  it('prefix is accepted, equal is up to date, shorter or divergent is refused', () => {
    assert.equal(compareLogs(tinyContent, a.slice(0, 10), a), 'advance');
    assert.equal(compareLogs(tinyContent, [], a), 'advance');
    assert.equal(compareLogs(tinyContent, a, a.map((x) => ({ ...x }))), 'same');
    assert.equal(compareLogs(tinyContent, a, a.slice(0, 10)), 'stale');
    const other = a.slice();
    other[5] = { type: 'endTurn', player: 3 };
    assert.equal(compareLogs(tinyContent, a, other), 'diverged');
    assert.equal(compareLogs(tinyContent, a.slice(0, 20), other), 'diverged');
  });
});

describe('play by link: two devices', () => {
  it('two phones (one human seat each, plus AI seats) finish a game with identical hashes', async () => {
    const content = getContent('south-america')!;
    const setup = setupFor(content, ['human', 'human', 'ai', 'ai'], 11, 150);
    interface Device {
      name: string;
      link: LinkInfo | null;
      state: GameState | null;
    }
    const A: Device = { name: 'A', link: { setup, actions: [], mySeats: [0], creator: true }, state: start(content, setup) };
    const B: Device = { name: 'B', link: null, state: null };
    let holder = A;
    let exchanges = 0;
    for (let guard = 0; guard < 2000; guard++) {
      const s0 = holder.state!;
      if (s0.phase === 'gameOver') break;
      const link = holder.link!;
      // the holder plays every turn it owns (its human seat and the AI seats while it holds the baton)
      let played = 0;
      while (holder.state!.phase !== 'gameOver' && turnOwner(holder.state!, link).kind === 'local') {
        const s = holder.state!;
        const p = s.turn.player;
        for (const act of chooseTurn(content, s, p)) {
          const r = applyAction(content, holder.state!, act);
          if (!r.ok) assert.fail(`${holder.name}: illegal ${act.type}: ${r.error}`);
          holder.state = r.state;
          link.actions.push(act);
          if (r.state.turn.player !== p || r.state.phase === 'gameOver') break;
        }
        played++;
        assert.ok(played < 50, `holder never passed the turn: ${holder.name} turn ${holder.state!.turn.number} p${holder.state!.turn.player} ${holder.state!.phase} last ${JSON.stringify(link.actions.slice(-6))}`);
      }
      const s = holder.state!;
      const owner = turnOwner(s, link);
      if (s.phase !== 'gameOver') {
        assert.equal(owner.kind, 'remote', `${holder.name} stopped on ${owner.kind}`);
      }
      // send the link
      const text = await encodePayload(await makePayload(setup, link.actions, s, link.mySeats));
      const other = holder === A ? B : A;
      const opened = await openPayload(text);
      if (!other.link) {
        assert.deepEqual(defaultJoinSeats(opened.state, opened.payload.sender), [1]);
        other.link = { setup: opened.payload.setup, actions: opened.payload.actions, mySeats: [1], creator: false };
      } else {
        assert.equal(compareLogs(content, other.link.actions, opened.payload.actions), 'advance');
        other.link = { ...other.link, actions: opened.payload.actions };
      }
      other.state = opened.state;
      exchanges++;
      if (s.phase === 'gameOver') break;
      // exactly one device may act now
      assert.equal(turnOwner(other.state, other.link).kind, 'local');
      assert.notEqual(turnOwner(holder.state!, holder.link).kind, 'local');
      if (s.players[s.turn.player].kind === 'ai') assert.equal(holdsBaton(s, holder.link), false);
      holder = other;
    }
    assert.equal(A.state!.phase, 'gameOver');
    assert.equal(B.state!.phase, 'gameOver');
    assert.ok(exchanges >= 4, `only ${exchanges} exchanges`);
    assert.equal(await stateHash(A.state!), await stateHash(B.state!));
    assert.deepEqual(A.link!.actions, B.link!.actions);
  });
});

describe('play by link: who plays', () => {
  it('the creator plays AI seats before any human has acted; then the last human mover does', () => {
    const setup = setupFor(tinyContent, ['ai', 'human', 'human'], 2);
    const s = start(tinyContent, setup);
    const mk = (mySeats: number[], creator: boolean, actions: Action[] = []): LinkInfo => ({ setup, actions, mySeats, creator });
    assert.equal(holdsBaton(s, mk([1], true)), true);
    assert.equal(holdsBaton(s, mk([2], false)), false);
    const acts: Action[] = [{ type: 'endTurn', player: 0 }, { type: 'endTurn', player: 2 }];
    assert.equal(holdsBaton(s, mk([2], false, acts)), true);
    assert.equal(holdsBaton(s, mk([1], true, acts)), false);
    assert.equal(holdsBaton(s, null), true);
    assert.deepEqual(turnOwner({ ...s, phase: 'gameOver' }, mk([1], true)), { kind: 'over' });
  });
});


