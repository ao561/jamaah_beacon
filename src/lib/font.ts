import { whenIdle } from './idle';

const STORAGE_KEY = 'has_font';

/**
 * Brings in the app's own lettering. On a first visit it waits until the map and jama'ahs are up,
 * so it never holds them back; after that it's on the device, and index.html turns it on before
 * the first paint (keep its inline script in sync with this file).
 */
export function startFont(): void {
  if (document.documentElement.classList.contains('has-font')) return;
  whenIdle(() => {
    document.fonts.load("600 16px 'Readex Pro'").then(
      (loaded) => {
        if (loaded.length === 0) return;
        document.documentElement.classList.add('has-font');
        try {
          localStorage.setItem(STORAGE_KEY, '1');
        } catch {
          // Next visit starts with the phone's own lettering again.
        }
      },
      () => {}, // No signal: the phone's own lettering is fine.
    );
  });
}
