/**
 * Play by link, browser side: build the link for a game, hand it to the
 * system share sheet (or the clipboard), and read links from the address bar.
 * The payload lives in the URL fragment, which browsers never send to the server.
 */
import { encodePayload, extractPayload, LINK_KEY, linkFor, makePayload } from '../link/codec.ts';
import type { LinkInfo } from '../link/session.ts';
import type { GameState } from '../engine/types.ts';
import { toast } from './components/toasts.ts';

/** This app's URL without a fragment (works under a sub-path such as /empire-builder-web/). */
export function appBase(): string {
  return location.href.split('#')[0];
}

/** Full link for the game as it stands. */
export async function buildGameLink(link: LinkInfo, state: GameState): Promise<string> {
  const payload = await makePayload(link.setup, link.actions, state, link.mySeats);
  return linkFor(appBase(), await encodePayload(payload));
}

/** Reads `#play=…` from the address bar and strips it (so a reload does not re-open it). */
export function takeLinkFromLocation(): string | null {
  if (!location.hash.includes(`${LINK_KEY}=`)) return null;
  const payload = extractPayload(location.hash);
  history.replaceState(history.state, '', location.pathname + location.search);
  return payload ?? '';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/** Copy the link and say so. Resolves true when it was copied. */
export async function copyLink(url: string): Promise<boolean> {
  const ok = await copyText(url);
  toast(ok ? 'Link copied. Paste it into Signal, SMS or any chat.' : 'Could not copy the link on this browser', ok ? 'success' : 'error');
  return ok;
}

/**
 * Opens the system share sheet. Must be called straight from a tap (no await
 * before it), so the link has to be ready beforehand. Falls back to copying.
 * Resolves true when the link was shared or copied.
 */
export function shareLink(url: string, title: string, text: string): Promise<boolean> {
  const data = { title, text, url };
  if (typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare(data))) {
    return navigator.share(data).then(
      () => true,
      (err: unknown) => {
        if ((err as { name?: string })?.name === 'AbortError') return false; // the user closed the sheet
        return copyLink(url);
      },
    );
  }
  return copyLink(url);
}
