// The pasted-shell rule of the `journey-integrity` check (TD78-S14).
//
// Known limit: a shell hand-copied under other class names passes.
import { readHtml, type ClassedElement } from './journey-document';

// The chrome classes of the hand-copied shells of `journeys/shared/`.
const LEGACY_CHROME = new Set(['sidebar', 'bottom-nav', 'dashboard-topbar']);
const LANDMARKS = new Set(['aside', 'header', 'nav']);

/** `tag class` of every landmark a generated shell partial draws. */
export function shellLandmarks(partials: string[]): Set<string> {
  return new Set(
    partials
      .flatMap((partial) => readHtml(partial).classed)
      .filter(({ tag }) => LANDMARKS.has(tag))
      .map(({ tag, classes }) => `${tag} ${classes}`),
  );
}

export function pastedShell(
  elements: ClassedElement[],
  landmarks: Set<string>,
): string | undefined {
  const found = elements.find(
    ({ tag, classes }) =>
      classes.split(/\s+/).some((token) => LEGACY_CHROME.has(token)) ||
      landmarks.has(`${tag} ${classes}`),
  );
  return found && `<${found.tag} class="${found.classes}">`;
}
