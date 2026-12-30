// Pure text scanners behind the journey inventory (TD78-S01). They read one string and return
// facts about it; no filesystem, no ordering across files. Story 14's `journey-integrity` check
// reuses them, so a prototype is measured the same way by the inventory and by the gate.

// `none`: nothing to read; `unresolved`: the evidence names things the repository cannot resolve.
export type Signal = 'shipped' | 'planned' | 'conflict' | 'unresolved' | 'none';

export interface ComponentRef {
  name: string;
  state: 'EXISTS' | 'GAP';
}

const STYLE_ATTRIBUTE = /\sstyle\s*=\s*(["'])([\s\S]*?)\1/gi;
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const PAINT_ATTRIBUTE = /\s(?:fill|stroke|stop-color|color)\s*=\s*["'](#[0-9a-fA-F]{3,6})["']/g;
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
const SCRIPT_TAG = /<script\b/gi;
const LINK_ATTRIBUTE = /\s(?:href|src)\s*=\s*(["'])(.*?)\1/gi;
const MARKDOWN_LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const COMPONENT_GAP = /COMPONENT\s*\(GAP\)\s*:\s*([A-Za-z0-9_]+)/g;
const COMPONENT_EXISTS = /COMPONENT\s*:\s*([A-Za-z0-9_]+)\s*\(EXISTS\)/g;
const SCREEN_HEADING = /^##\s+Screen\s+\d+[^\n]*\(`([A-Za-z0-9_]+)`\)/gm;

const SHIPPED_WORDS = /✅|\b(?:built|shipped|done|complete|completed|implemented)\b/i;
const NEGATED_SHIPPED =
  /\bnot\s+(?:yet\s+|fully\s+)?(?:built|shipped|done|complete|completed|implemented)\b/i;
const PLANNED_WORDS = /❓|\b(?:draft|gap|planned|proposed|exploration|not yet|pending)\b/i;

function matchAll(text: string, pattern: RegExp, group: number): string[] {
  return Array.from(text.matchAll(pattern), (match) => match[group]);
}

export function countInlineStyles(html: string): number {
  return matchAll(html, STYLE_ATTRIBUTE, 0).length;
}

export function styleBlockCount(html: string): number {
  return matchAll(html, STYLE_BLOCK, 0).length;
}

export function scriptTagCount(html: string): number {
  return matchAll(html, SCRIPT_TAG, 0).length;
}

function normaliseHex(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length !== 4 && lower.length !== 5) return lower;
  return `#${[...lower.slice(1)].map((digit) => digit + digit).join('')}`;
}

// A colour literal is read only where it paints: a `style` attribute, a `<style>` block or an SVG
// paint attribute. `href="#top"` and an `id` selector are never colours.
export function hexColours(html: string): string[] {
  const painted = [
    ...matchAll(html, STYLE_ATTRIBUTE, 2),
    ...matchAll(html, STYLE_BLOCK, 1),
    ...matchAll(html, PAINT_ATTRIBUTE, 1),
  ].join('\n');
  return matchAll(painted, HEX, 0).map(normaliseHex);
}

function isExternal(target: string): boolean {
  // A scheme, a root-absolute app route, a fragment, a template or a string a script builds.
  return /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target) || /[{}$'"+\s]/.test(target);
}

function stripFragment(target: string): string {
  return target.split('#')[0].split('?')[0];
}

// Relative targets only, fragment and query removed, empty results dropped.
export function relativeTargets(targets: string[]): string[] {
  return targets
    .map((target) => target.trim())
    .filter((target) => target !== '' && !isExternal(target))
    .map(stripFragment)
    .filter(Boolean);
}

// The CSS a page carries itself: every `style` attribute value and `<style>` block body.
export function inlineCss(html: string): string[] {
  return [...matchAll(html, STYLE_ATTRIBUTE, 2), ...matchAll(html, STYLE_BLOCK, 1)];
}

export function htmlLinkTargets(html: string): string[] {
  return relativeTargets(matchAll(html, LINK_ATTRIBUTE, 2));
}

export function markdownLinkTargets(markdown: string): string[] {
  return relativeTargets(matchAll(markdown, MARKDOWN_LINK, 1));
}

export function markerCounts(html: string): { exists: number; gap: number } {
  return {
    exists: matchAll(html, /\bEXISTS\b/g, 0).length,
    gap: matchAll(html, /\bGAP\b/g, 0).length,
  };
}

export function componentMarkers(html: string): ComponentRef[] {
  return [
    ...matchAll(html, COMPONENT_GAP, 1).map((name) => ({ name, state: 'GAP' as const })),
    ...matchAll(html, COMPONENT_EXISTS, 1).map((name) => ({ name, state: 'EXISTS' as const })),
  ];
}

export function devNotesComponents(markdown: string): string[] {
  return matchAll(markdown, SCREEN_HEADING, 1);
}

function classify(text: string): 'shipped' | 'planned' | 'conflict' | 'other' {
  // `Not built` and `not yet implemented` say the opposite of the positive word they contain.
  const negated = NEGATED_SHIPPED.test(text);
  const shipped = SHIPPED_WORDS.test(text.replace(new RegExp(NEGATED_SHIPPED, 'gi'), ''));
  const planned = negated || PLANNED_WORDS.test(text);
  if (shipped && planned) return 'conflict';
  if (shipped) return 'shipped';
  if (planned) return 'planned';
  return 'other';
}

// The journey's own `**Status:**` line, first 240 characters (the rest is history).
export function statusLineSignal(markdown: string): Signal {
  const line = /^\*\*Status:\*\*\s*(.*)$/m.exec(markdown);
  if (!line) return 'none';
  const verdict = classify(line[1].slice(0, 240));
  return verdict === 'other' ? 'none' : verdict;
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

// The Status column of the `## Pages referenced` table: every row must say the same thing.
export function pagesTableSignal(markdown: string): Signal {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => /^##\s+Pages referenced/i.test(line));
  if (start === -1) return 'none';
  const verdicts: string[] = [];
  let column = -1;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    if (!line.trim().startsWith('|')) {
      if (column !== -1 && verdicts.length > 0) break;
      continue;
    }
    const cells = tableCells(line);
    if (column === -1) {
      column = cells.findIndex((cell) => /^status$/i.test(cell));
      if (column === -1) return 'none';
      continue;
    }
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    verdicts.push(classify(cells[column] ?? ''));
  }
  return unanimous(verdicts);
}

function unanimous(verdicts: string[]): Signal {
  if (verdicts.length === 0) return 'none';
  const distinct = new Set(verdicts);
  if (distinct.size === 1) {
    const only = [...distinct][0];
    return only === 'shipped' || only === 'planned' ? only : 'conflict';
  }
  return 'conflict';
}

export function ucsIn(markdown: string): string[] {
  return [...new Set(matchAll(markdown, /\bUC-\d{3}\b/g, 0))].sort(compareText);
}

function padStory(story: string): string {
  return story.padStart(2, '0');
}

export function normaliseStoryId(id: string): string {
  const td = /^TD(\d+)-S(\d+)([a-z]?)$/.exec(id);
  return td ? `TD${td[1]}-S${padStory(td[2])}${td[3]}` : id;
}

// `M21-S04`, `TD57-S15` and `TD72 Story 7` all name a story; `TD72 Story 7` becomes `TD72-S07`.
export function storyIdsIn(markdown: string): string[] {
  const ids = [
    ...matchAll(markdown, /\bM\d{1,3}-S\d{2}[a-z]?\b/g, 0),
    ...matchAll(markdown, /\bTD\d+-S\d+[a-z]?\b/g, 0).map(normaliseStoryId),
    ...Array.from(markdown.matchAll(/\b(TD\d+) Story (\d+)\b/g), (match) =>
      normaliseStoryId(`${match[1]}-S${match[2]}`),
    ),
  ];
  return [...new Set(ids)].sort(compareText);
}

// Code-unit order, never `localeCompare`: the output must not depend on the machine's locale.
export function compareText(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}
