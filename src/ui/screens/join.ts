/** Screens for games played by link: opening a link, joining, pasting, and problems. */
import type { GameContent, GameState } from '../../engine/types.ts';
import { extractPayload } from '../../link/codec.ts';
import { defaultJoinSeats } from '../../link/session.ts';
import { pageHead, playerChip } from '../components/common.ts';
import { toast } from '../components/toasts.ts';
import { h, mount } from '../dom.ts';
import type { Nav } from '../nav.ts';

export const FAIRNESS_NOTE =
  'Play by link is for friends: the link carries the whole game, including the shuffled deck, so a modified app could peek at cards.';

/** "Opening game link…" while the link is checked. */
export function linkBusyScreen(root: HTMLElement): () => void {
  mount(
    root,
    h('main', { class: 'screen page' }, h('section', { class: 'page-body link-page' }, h('h1', { class: 'title-sm' }, 'Opening game link…'), h('p', { class: 'hint' }, 'Checking every move.'))),
  );
  return () => undefined;
}

/** A plain message with a way out (link problems, stale links, …). */
export function linkMessageScreen(
  title: string,
  text: string,
  actions: { label: string; onClick: () => void; primary?: boolean }[],
): (root: HTMLElement, nav: Nav) => () => void {
  return (root, nav) => {
    mount(
      root,
      h(
        'main',
        { class: 'screen page' },
        pageHead(title, nav.home, '‹ Home'),
        h('section', { class: 'page-body link-page' }, h('p', { class: 'link-msg' }, text)),
        h(
          'footer',
          { class: 'page-foot stack' },
          actions.map((a) => h('button', { class: `btn btn-big${a.primary ? ' btn-primary' : ''}`, onclick: a.onClick }, a.label)),
        ),
      ),
    );
    return () => undefined;
  };
}

/** Invitation: pick the seat(s) you play on this phone, then join. */
export function joinScreen(
  content: GameContent,
  state: GameState,
  sender: number[],
  onJoin: (mySeats: number[]) => void,
): (root: HTMLElement, nav: Nav) => () => void {
  return (root, nav) => {
    let mine = new Set(defaultJoinSeats(state, sender));
    const list = h('ul', { class: 'join-seats' });
    const joinBtn = h('button', { class: 'btn btn-primary btn-big' }, 'Join game');
    const cur = state.phase === 'gameOver' ? null : state.turn.player;
    const render = () => {
      mount(
        list,
        state.players.map((p) => {
          const human = p.kind === 'human';
          const on = mine.has(p.id);
          const note = !human ? 'AI' : sender.includes(p.id) ? 'plays on the sender’s phone' : on ? 'you' : '';
          return h(
            'li',
            null,
            h(
              'button',
              {
                class: `join-seat${on ? ' on' : ''}`,
                disabled: !human,
                role: 'checkbox',
                'aria-checked': String(on),
                onclick: () => {
                  if (on) mine.delete(p.id);
                  else mine.add(p.id);
                  render();
                },
              },
              h('span', { class: 'join-check', 'aria-hidden': 'true' }, human ? (on ? '✓' : '') : ''),
              playerChip(p, p.id),
              h('span', { class: 'join-note' }, note),
              cur === p.id && h('span', { class: 'pill' }, 'to play'),
            ),
          );
        }),
      );
      joinBtn.disabled = mine.size === 0;
    };
    joinBtn.addEventListener('click', () => {
      if (mine.size) onJoin([...mine].sort((a, b) => a - b));
    });
    render();
    const winCash = state.winCash ?? content.rules.winCash;
    mount(
      root,
      h(
        'main',
        { class: 'screen page' },
        pageHead('Join game', nav.home, '‹ Home'),
        h(
          'section',
          { class: 'page-body' },
          h('p', null, `You have been invited to a game on `, h('strong', null, content.map.name), ` (first to ƒ${winCash}M).`),
          h('h2', { class: 'section-label' }, 'Who are you?'),
          list,
          h('p', { class: 'hint' }, 'Tick the player you play on this phone. Tick more than one to pass this phone around (hot-seat).'),
          h(
            'details',
            { class: 'advanced' },
            h('summary', null, 'How play by link works'),
            h(
              'p',
              { class: 'hint' },
              'When it is your turn, play it here. Then send the link back with the Send button. The game is saved on this phone; nothing goes to a server.',
            ),
            h('p', { class: 'hint' }, FAIRNESS_NOTE),
          ),
        ),
        h('footer', { class: 'page-foot' }, joinBtn),
      ),
    );
    return () => undefined;
  };
}

/** Paste a link (when a share target stripped the #fragment, or it opened in another browser). */
export function pasteLinkScreen(root: HTMLElement, nav: Nav): () => void {
  const area = h('textarea', {
    class: 'input paste-area',
    rows: 5,
    placeholder: 'Paste the whole message with the game link here',
    'aria-label': 'Game link',
    autocapitalize: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const open = () => {
    const p = extractPayload(area.value);
    if (!p) {
      toast('No game link found in that text. It must contain “#play=”.', 'error');
      return;
    }
    nav.openLink(p);
  };
  const fromClipboard = async () => {
    try {
      area.value = await navigator.clipboard.readText();
      open();
    } catch {
      toast('This browser did not allow reading the clipboard. Long-press the box and choose Paste.', 'error');
    }
  };
  mount(
    root,
    h(
      'main',
      { class: 'screen page' },
      pageHead('Paste game link', nav.home),
      h(
        'section',
        { class: 'page-body' },
        h('p', { class: 'hint' }, 'Got a game link from a friend? If tapping it did not open the game here (for example it opened in another browser), copy the link and paste it below.'),
        area,
        typeof navigator.clipboard?.readText === 'function' && h('button', { class: 'btn', onclick: () => void fromClipboard() }, 'Paste from clipboard'),
      ),
      h('footer', { class: 'page-foot' }, h('button', { class: 'btn btn-primary btn-big', onclick: open }, 'Open game')),
    ),
  );
  return () => undefined;
}
