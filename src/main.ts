import { startApp } from './ui/app.ts';
import type { AppHandle } from './ui/app.ts';
import { initLearnSettings } from './ui/learn/learn-settings.ts';
import { initSettings } from './ui/settings.ts';

// iOS: block page-level pinch / double-tap zoom; the map handles its own gestures.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

let app: AppHandle | null = null;

async function boot() {
  await Promise.all([initSettings(), initLearnSettings()]);
  app = startApp(document.getElementById('app')!);
}

void boot();

// Offline support. sw.js is emitted as an ES module (tsc adds `export {}`), hence type: 'module'. Skipped on localhost so `npm run dev` always serves fresh files.
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if ('serviceWorker' in navigator && !local) {
  // A new version takes over while the app is open (sw.ts: skipWaiting + clients.claim) and deletes the
  // old cache. The page is still running the old code, and anything it loads later (the AI worker,
  // its content packs) would come from the new version and disagree with it. So reload once, straight
  // back into the game that was open (it is autosaved after every action).
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    app?.rememberOpenGame();
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW registration failed', err));
  });
}
