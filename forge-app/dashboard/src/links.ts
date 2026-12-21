// Links are only ever opened through `router.open`, and only https URLs.
import { router } from '@forge/bridge';
import { isSafeUrl } from './urls.ts';

export { isSafeUrl, linkHost } from './urls.ts';

/** Open a link, silently ignoring anything that is not a safe https URL. */
export function openLink(url: string | null | undefined): void {
  if (isSafeUrl(url)) router.open(url);
}
