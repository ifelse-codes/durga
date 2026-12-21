// Follows Jira's theme. Enables the theme API, then reads `data-color-mode` on
// the document root (Jira sets "light" or "dark"), falling back to the system.
import { view } from '@forge/bridge';
import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
import { isTestData } from './env.ts';

export type Theme = 'light' | 'dark';

function readRootMode(): Theme | null {
  const mode = document.documentElement.getAttribute('data-color-mode');
  if (mode === 'light' || mode === 'dark') return mode;
  return null;
}

function systemTheme(): Theme {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function currentTheme(): Theme {
  return readRootMode() ?? systemTheme();
}

/** Enable Jira theming and start following `data-color-mode`. Returns a stop function. */
export function initTheme(onChange?: (theme: Theme) => void): () => void {
  let stopped = false;

  const observer = new MutationObserver(() => {
    if (stopped) return;
    onChange?.(currentTheme());
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });

  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const onMedia = () => {
    if (stopped || readRootMode()) return;
    onChange?.(currentTheme());
  };
  media?.addEventListener?.('change', onMedia);

  // Jira supplies the token CSS and data-color-mode. In local fake mode load
  // Atlaskit's own themes so the screens still get tokens.
  Promise.resolve()
    .then(async () => {
      if (isTestData) {
        await setGlobalTheme({ light: 'light', dark: 'dark', colorMode: 'auto' });
        return;
      }
      await view.theme.enable();
    })
    .catch((error: unknown) => {
      // The theme API is optional; the attribute observer already keeps us in sync.
      void error;
    });

  return () => {
    stopped = true;
    observer.disconnect();
    media?.removeEventListener?.('change', onMedia);
  };
}
