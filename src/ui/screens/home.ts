import { defaultContentId, getContent } from '../../content/registry.ts';
import { isOutdatedSave, listSaves } from '../../storage/index.ts';
import type { SaveMeta } from '../../storage/index.ts';
import { logo, playerChip } from '../components/common.ts';
import { h, mount } from '../dom.ts';
import type { Nav } from '../nav.ts';
import { getSettings } from '../settings.ts';
import { atlasPacks } from './atlas.ts';
import { DEFAULT_SETUP } from './new-game.ts';

function describeSetup(): string {
  const setup = getSettings().lastSetup ?? DEFAULT_SETUP;
  const friends = setup.filter((s) => s.remote).length;
  const humans = setup.filter((s) => s.kind === 'human' && !s.remote).length;
  const ais = setup.filter((s) => s.kind === 'ai').length;
  const map = (getContent(getSettings().lastContentId ?? defaultContentId) ?? getContent(defaultContentId))?.map.name ?? '';
  const others = [friends && `${friends} friend${friends === 1 ? '' : 's'}`, ais && `${ais} AI`].filter(Boolean).join(' + ');
  const who = humans === 1 ? `You vs ${others || 'nobody'}` : `${humans} players${others ? ` + ${others}` : ''}`;
  return map ? `${who} · ${map}` : who;
}

/** Status of a play-by-link game from this phone's point of view, e.g. "Waiting for Bram". */
export function linkStatus(m: SaveMeta): { text: string; mine: boolean } | null {
  if (!m.mySeats) return null;
  if (m.phase === 'gameOver') return { text: 'Finished', mine: false };
  const cur = m.turnPlayer ?? -1;
  const p = m.players[cur];
  if (!p) return null;
  if (m.mySeats.includes(cur)) return { text: m.mySeats.length > 1 ? `${p.name}’s turn (this phone)` : 'Your turn', mine: true };
  if (p.kind === 'ai') return { text: `${p.name} (AI) to play`, mine: false };
  return { text: m.sent ? `Waiting for ${p.name}` : `${p.name}’s turn — send the link`, mine: false };
}

export function homeScreen(root: HTMLElement, nav: Nav): () => void {
  let alive = true;
  const menu = h('nav', { class: 'home-menu' });
  const render = (latest: SaveMeta | null, friends: SaveMeta[] = []) => {
    mount(
      menu,
      friends.length > 0 &&
        h(
          'section',
          { class: 'friend-games', 'aria-label': 'Games with friends' },
          h('h2', { class: 'section-label' }, 'Games with friends'),
          friends.slice(0, 5).map((m) => {
            const st = linkStatus(m)!;
            return h(
              'button',
              { class: `btn friend-game${st.mine ? ' mine' : ''}`, onclick: () => nav.openGame(m.id) },
              h('span', { class: 'friend-status' }, st.text),
              h('span', { class: 'save-players' }, m.players.map((p, i) => playerChip(p, i, true))),
            );
          }),
        ),
      latest &&
        h(
          'button',
          { class: 'btn btn-primary btn-big', onclick: () => nav.openGame(latest.id) },
          'Continue',
          h('span', { class: 'btn-sub' }, `${latest.name} · ${latest.phase === 'initialBuild' ? 'opening' : `turn ${latest.turn}`}`),
        ),
      h(
        'button',
        {
          class: `btn btn-big${latest ? '' : ' btn-primary'}`,
          onclick: () => nav.startGame(getSettings().lastSetup ?? DEFAULT_SETUP),
        },
        'Quick game',
        h('span', { class: 'btn-sub' }, describeSetup()),
      ),
      h('div', { class: 'row-2' }, h('button', { class: 'btn', onclick: nav.newGame }, 'New game…'), h('button', { class: 'btn', onclick: nav.load }, 'Load')),
      h('button', { class: 'btn', onclick: nav.pasteLink }, 'Paste game link', h('span', { class: 'btn-sub' }, 'Open a game a friend sent you')),
      h('div', { class: 'row-2' }, h('button', { class: 'btn', onclick: nav.rules }, 'Rules'), h('button', { class: 'btn', onclick: nav.settings }, 'Settings')),
      atlasPacks().length > 0 &&
        h('button', { class: 'btn', onclick: nav.atlas }, 'Atlas & quiz', h('span', { class: 'btn-sub' }, 'Your collection of places, goods and real events')),
    );
  };
  render(null);
  listSaves().then(
    (all) => {
      if (!alive) return;
      // Games on an older version of their board cannot be continued; they stay under Load (to delete).
      const s = all.filter((m) => !isOutdatedSave(m));
      render(
        // Games waiting on a friend are listed under "Games with friends" instead.
        s.find((m) => m.phase !== 'gameOver' && (!m.mySeats || linkStatus(m)?.mine)) ?? null,
        s.filter((m) => m.mySeats && m.phase !== 'gameOver'),
      );
    },
    () => undefined,
  );
  mount(
    root,
    h(
      'main',
      { class: 'screen home' },
      h('div', { class: 'home-hero' }, logo(104), h('h1', { class: 'title' }, 'Chalkline Rails'), h('p', { class: 'tagline' }, 'Draw track. Haul goods. Link the capitals.')),
      menu,
      h('p', { class: 'fineprint' }, 'Plays offline. Games are saved on this device only.'),
    ),
  );
  return () => {
    alive = false;
  };
}
