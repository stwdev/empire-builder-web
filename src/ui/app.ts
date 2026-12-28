/** Tiny router: one screen at a time, each returning a cleanup function. */
import { defaultContentId, getContent, outdatedMapMessage } from '../content/registry.ts';
import { createGame } from '../engine/index.ts';
import { compareLogs, LinkError, openPayload } from '../link/codec.ts';
import type { LinkSetup } from '../link/codec.ts';
import { turnOwner } from '../link/session.ts';
import type { LinkInfo } from '../link/session.ts';
import { deleteGame, isOutdatedSave, loadGame, newSaveId, saveGame } from '../storage/index.ts';
import type { SeatSetup } from '../storage/index.ts';
import { toast } from './components/toasts.ts';
import { takeLinkFromLocation } from './link.ts';
import type { Nav } from './nav.ts';
import { gameScreen } from './screens/game.ts';
import { atlasScreen } from './screens/atlas.ts';
import { homeScreen } from './screens/home.ts';
import { joinScreen, linkBusyScreen, linkMessageScreen, pasteLinkScreen } from './screens/join.ts';
import { loadGameScreen } from './screens/load-game.ts';
import { newGameScreen } from './screens/new-game.ts';
import { rulesScreen } from './screens/rules.ts';
import { settingsScreen } from './screens/settings.ts';
import { getLastWinCash, getSettings, updateSettings } from './settings.ts';

/** sessionStorage key: the game to reopen after the app reloads itself for an update. */
const RESUME_KEY = 'chalkline:resume';

export interface AppHandle {
  /** Call just before reloading the page: the open game (if any) reopens after the reload. */
  rememberOpenGame(): void;
}

export function startApp(root: HTMLElement): AppHandle {
  let cleanup: () => void = () => undefined;
  /** Save id of the game on screen, or null on any other screen. */
  let openId: string | null = null;
  const show = (fn: (root: HTMLElement, nav: Nav) => () => void) => {
    openId = null;
    cleanup();
    root.replaceChildren();
    window.scrollTo(0, 0);
    cleanup = fn(root, nav);
  };
  /** Bumped on every link opened, so a slow check cannot replace a newer screen. */
  let linkSeq = 0;

  const openLink = async (payload: string) => {
    const seq = ++linkSeq;
    show(linkBusyScreen);
    const message = (title: string, text: string, extra: { label: string; onClick: () => void; primary?: boolean }[] = []) =>
      show(linkMessageScreen(title, text, [...extra, { label: 'Home', onClick: nav.home, primary: extra.length === 0 }]));
    let opened;
    try {
      if (!payload) throw new LinkError('damaged', 'This link has no game in it. Ask for it again, or use “Paste game link”.');
      opened = await openPayload(payload);
    } catch (err) {
      if (seq !== linkSeq) return;
      console.warn('[link] rejected:', err);
      if (err instanceof LinkError && err.code === 'oldmap') {
        // A game on an older board: offer to delete this phone's copy of it, if there is one.
        const local = err.gameId ? await loadGame(err.gameId).catch(() => undefined) : undefined;
        if (seq !== linkSeq) return;
        message('Older map', err.message, local ? [deleteAction(local.meta.id, local.meta.name)] : []);
        return;
      }
      const text = err instanceof LinkError ? err.message : `This link could not be opened (${(err as Error).message}).`;
      message('Link not opened', text, [{ label: 'Paste game link', onClick: nav.pasteLink }]);
      return;
    }
    if (seq !== linkSeq) return;
    const { payload: p, state, content } = opened;
    const id = p.setup.gameId;
    const rec = await loadGame(id).catch(() => undefined);
    if (seq !== linkSeq) return;
    if (rec && isOutdatedSave({ contentId: rec.state.contentId, mapVersion: rec.meta.mapVersion })) {
      message('Older map', outdatedMapMessage(rec.state.contentId), [deleteAction(id, rec.meta.name)]);
      return;
    }
    if (rec && !rec.link) {
      message('Link not opened', 'This phone already has a game with the same id that is not played by link. Nothing was changed.');
      return;
    }
    if (!rec || !rec.link) {
      show(
        joinScreen(content, state, p.sender, (mySeats) => {
          const link: LinkInfo = { setup: p.setup, actions: p.actions, mySeats, creator: false };
          saveGame(id, state, undefined, link).then(
            () => nav.openGame(id),
            () => toast('Could not save the game', 'error'),
          );
        }),
      );
      return;
    }
    const local = rec.link;
    const verdict = compareLogs(content, local.actions, p.actions);
    const openMine = { label: 'Open my game', onClick: () => nav.openGame(id), primary: true };
    if (verdict === 'same') {
      toast('Already up to date', 'info');
      nav.openGame(id);
    } else if (verdict === 'advance') {
      const link: LinkInfo = { ...local, actions: p.actions };
      try {
        await saveGame(id, state, undefined, link);
      } catch {
        toast('Could not save the game', 'error');
        return;
      }
      const owner = turnOwner(state, link);
      const who = state.players[state.turn.player];
      toast(
        state.phase === 'gameOver'
          ? 'Game over: here is the final position'
          : owner.kind === 'local'
            ? local.mySeats.length > 1
              ? `${who.name}’s turn`
              : 'Your turn!'
            : `Updated: now ${who.name}’s turn`,
        'success',
      );
      nav.openGame(id);
    } else if (verdict === 'stale') {
      message(
        'Older link',
        `This link is from earlier in the game (${p.actions.length} moves) than the game on this phone (${local.actions.length} moves). Your game was kept as it is.`,
        [openMine],
      );
    } else {
      message(
        'Games differ',
        'This link and the game on this phone have gone different ways (moves were played on two phones at once). Your game was kept as it is. Agree with your friends whose game to keep: the other phone can send its link again after you delete this game here.',
        [openMine],
      );
    }
  };

  /** "Delete this game" button for a save that can no longer be played (then back to the saved games). */
  const deleteAction = (id: string, name: string) => ({
    label: 'Delete this game',
    primary: true,
    onClick: () =>
      void deleteGame(id).then(
        () => {
          toast(`Deleted “${name}”`, 'info');
          nav.load();
        },
        () => toast('Could not delete the game', 'error'),
      ),
  });

  const nav: Nav = {
    home: () => show(homeScreen),
    newGame: () => show(newGameScreen),
    load: () => show(loadGameScreen),
    rules: () => show(rulesScreen),
    settings: () => show(settingsScreen),
    atlas: () => show(atlasScreen),
    pasteLink: () => show(pasteLinkScreen),
    openLink: (payload: string) => void openLink(payload),
    openGame: (id: string) => {
      linkSeq++;
      loadGame(id).then(
        (rec) => {
          if (!rec) {
            toast('That save could not be found', 'error');
            return;
          }
          // Saves from before the map picker have contentId 'meridia', which is still registered.
          const content = getContent(rec.state.contentId);
          if (!content) {
            toast(`This save uses a map that is not installed (${rec.state.contentId})`, 'error');
            return;
          }
          // Started on an older version of this board: its mileposts no longer exist as saved.
          if (isOutdatedSave({ contentId: rec.state.contentId, mapVersion: rec.meta.mapVersion })) {
            show(
              linkMessageScreen('Older map', outdatedMapMessage(rec.state.contentId), [
                deleteAction(id, rec.meta.name),
                { label: 'Home', onClick: nav.home },
              ]),
            );
            return;
          }
          show((r, n) => gameScreen(r, n, content, id, rec.state, rec.link ?? null));
          openId = id;
        },
        () => toast('Could not open the save', 'error'),
      );
    },
    startGame: (players: SeatSetup[], seed?: number, contentId?: string, opts?: { winCash?: number }) => {
      const chosen = contentId ?? getSettings().lastContentId ?? defaultContentId;
      const content = getContent(chosen) ?? getContent(defaultContentId)!;
      updateSettings({ lastSetup: players.map((p) => ({ ...p })), lastContentId: content.map.id });
      const id = newSaveId();
      const setup: LinkSetup = {
        gameId: id,
        contentId: content.map.id,
        seed: (seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0,
        createdAt: Date.now(),
        winCash: opts?.winCash ?? getLastWinCash(),
        seats: players.map((p) => ({ name: p.name, color: p.color, kind: p.remote ? 'human' : p.kind })),
      };
      let state;
      try {
        state = createGame(content, {
          id,
          createdAt: setup.createdAt,
          seed: setup.seed,
          winCash: setup.winCash,
          players: setup.seats,
        });
      } catch (err) {
        toast((err as Error).message, 'error');
        return;
      }
      // A game with a friend on another phone records its setup and every action, so it can travel by link.
      const link: LinkInfo | null = players.some((p) => p.remote)
        ? {
            setup,
            actions: [],
            mySeats: players.flatMap((p, i) => (p.kind === 'human' && !p.remote ? [i] : [])),
            creator: true,
          }
        : null;
      void saveGame(id, state, undefined, link ?? undefined).catch(() => toast('Could not save the new game', 'error'));
      show((r, n) => gameScreen(r, n, content, id, state, link));
      openId = id;
    },
  };

  window.addEventListener('hashchange', () => {
    const p = takeLinkFromLocation();
    if (p != null) nav.openLink(p);
  });
  const initial = takeLinkFromLocation();
  let resume: string | null = null;
  try {
    resume = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
  } catch {
    /* storage blocked: start at Home */
  }
  if (initial != null) nav.openLink(initial);
  else if (resume) nav.openGame(resume);
  else nav.home();

  return {
    rememberOpenGame() {
      try {
        if (openId) sessionStorage.setItem(RESUME_KEY, openId);
      } catch {
        /* ignore */
      }
    },
  };
}
