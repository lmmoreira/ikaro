// The 24 px target-size check of catalog.pw.ts (WCAG 2.5.8): the page reports raw measurements and
// the verdict is taken in Node, so the page-side function stays a plain measurement.

export interface MeasuredTarget {
  readonly html: string;
  readonly isInlineAction: boolean;
  readonly isLinkInSentence: boolean;
  readonly own: { readonly width: number; readonly height: number };
  readonly label: { readonly width: number; readonly height: number } | null;
}

export function measureTargets(selector: string): MeasuredTarget[] {
  return [...document.querySelectorAll(selector)].map((element) => {
    const own = element.getBoundingClientRect();
    const label =
      element.closest('label') ??
      (element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`) : null);
    const labelBox = label?.getBoundingClientRect();
    return {
      html: element.outerHTML.slice(0, 60),
      // An inline text action is exempt in 2.5.8.
      isInlineAction: element.closest('[data-catalog-inline]') !== null,
      // A link inside a sentence (a URL in a chat message) is the same inline exception; a link that
      // is the whole text of its block (a contact line) is not, and still needs 24 px.
      isLinkInSentence:
        element.tagName === 'A' &&
        (element.parentElement?.textContent ?? '').trim() !== (element.textContent ?? '').trim(),
      own: { width: own.width, height: own.height },
      label: labelBox ? { width: labelBox.width, height: labelBox.height } : null,
    };
  });
}

const MIN_TARGET = 24;
const isSmall = (box: { readonly width: number; readonly height: number }): boolean =>
  box.width < MIN_TARGET || box.height < MIN_TARGET;

// The size a user taps: a control smaller than 24 px (a 16 px checkbox mark, a clipped file input) is
// measured by the <label> around it, because clicking the label activates the control.
export function undersized(target: MeasuredTarget): string | undefined {
  if (target.isInlineAction || target.isLinkInSentence) return undefined;
  if (target.own.width === 0 && target.own.height === 0) return undefined; // not rendered at this width
  const box = isSmall(target.own) && target.label ? target.label : target.own;
  if (!isSmall(box)) return undefined;
  return `${target.html} ${Math.round(box.width)}x${Math.round(box.height)}`;
}
