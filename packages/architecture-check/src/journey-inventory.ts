// The journey inventory (TD78-S01): one deterministic report over `journeys/**`, built from text
// scanners and an injected reader, so the spec runs on small trees and the CLI on the repository.
// Stories 17-19 read it to decide what to freeze and what to rebuild; Story 20 diffs a re-run
// against the committed snapshot. Nothing here decides a prototype is shipped by itself: a journey
// is `shipped` or `planned` only when every signal that speaks agrees, otherwise it is `unknown`
// and says why, so a wrong guess can never reach an automatic freeze.
import { posix } from 'node:path';
import { wordsOf } from './detectors/english-names';
import {
  compareText,
  componentMarkers,
  countInlineStyles,
  devNotesComponents,
  hexColours,
  htmlLinkTargets,
  markdownLinkTargets,
  markerCounts,
  normaliseStoryId,
  pagesTableSignal,
  scriptTagCount,
  statusLineSignal,
  storyIdsIn,
  styleBlockCount,
  ucsIn,
  type ComponentRef,
  type Signal,
} from './journey-inventory-scan';

export interface InventoryReader {
  // Every file the inventory may look at, repository-relative with `/` separators.
  files(): string[];
  read(path: string): string;
  size(path: string): number;
  // A file or a folder anywhere in the repository, not only under the roots `files()` lists.
  exists(path: string): boolean;
}

export type StatusClass = 'shipped' | 'planned' | 'unknown';
export type DesignContext =
  'dashboard' | 'customer-account' | 'tenant-branded' | 'platform' | 'prototype-only' | 'unknown';
export type StoryState = 'done' | 'open' | 'unresolved';

export interface InventoryFile {
  path: string;
  kind: 'prototype-html' | 'shared-html';
  actor: string | null;
  folder: string | null;
  journey: string | null;
  context: DesignContext;
  contextReason: string | null;
  tokenVocabularies: string[];
  status: StatusClass;
  sizeBytes: number;
  inlineStyles: number;
  hexTotal: number;
  hexDistinct: number;
  styleBlocks: number;
  scriptTags: number;
  localAssets: string[];
  sharedAssets: string[];
  components: ComponentRef[];
  existsMarkers: number;
  gapMarkers: number;
  portugueseSegments: string[];
  brokenLinks: string[];
}

export interface InventoryFolder {
  path: string;
  actor: string;
  name: string;
  journey: string | null;
  htmlFiles: number;
  otherFiles: Record<string, number>;
  hasDevNotes: boolean;
  hasIndex: boolean;
  devNotesComponents: string[];
  brokenLinks: string[];
}

export interface Citation {
  file: string;
  line: number;
}

export interface InventoryJourney {
  id: string;
  path: string;
  actor: string;
  slug: string;
  status: StatusClass;
  statusReason: string;
  signals: { statusLine: Signal; pagesTable: Signal; stories: Signal };
  ucs: string[];
  stories: { id: string; state: StoryState }[];
  manifestReady: boolean;
  manifestMissing: string[];
  prototypeFolders: string[];
  prototypeFiles: number;
  inlineStyles: number;
  hexTotal: number;
  portugueseSegments: string[];
  brokenLinks: string[];
  citations: Citation[];
}

export interface WebComponentReuse {
  path: string;
  owner: string;
  importers: string[];
}

export interface Inventory {
  totals: {
    prototypeHtml: number;
    sharedHtml: number;
    folders: number;
    journeys: number;
    inlineStyles: number;
    hexTotal: number;
    hexDistinct: number;
  };
  hexColours: { colour: string; count: number }[];
  journeys: InventoryJourney[];
  folders: InventoryFolder[];
  files: InventoryFile[];
  ui: string[];
  crossFeatureComponents: WebComponentReuse[];
}

const PROTOTYPE_HTML = /^journeys\/([^/]+)\/prototypes\/([^/]+)\/.+\.html$/;
const SHARED_HTML = /^journeys\/shared\/[^/]+\.html$/;
const JOURNEY_DOC = /^journeys\/([^/]+)\/([^/]+)\.md$/;
const PROTOTYPE_ANY = /^journeys\/([^/]+)\/prototypes\/([^/]+)\/(.+)$/;
const ACTOR_CONTEXT: Record<string, DesignContext> = {
  manager: 'dashboard',
  staff: 'dashboard',
  customer: 'customer-account',
  guest: 'tenant-branded',
  platform: 'platform',
};
const NOT_JOURNEYS = new Set(['use-cases', 'README']);
const WEB_ROOT = 'apps/web/';
const UI_DIR = 'apps/web/shared/components/ui/';
const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
const SKIPPED_IMPORTERS = /\.(?:spec|test)\.tsx?$|\/e2e\/|\/__mocks__\//;

function unique(values: string[]): string[] {
  return [...new Set(values)].sort(compareText);
}

function portugueseSegmentsOf(path: string, words: Set<string>): string[] {
  const segments = path.replace(/\.[^./]+$/, '').split('/');
  return unique(segments.filter((segment) => wordsOf(segment).some((word) => words.has(word))));
}

function extensionOf(path: string): string {
  const match = /\.([^./]+)$/.exec(path);
  return match ? match[1].toLowerCase() : '';
}

function brokenLinksOf(
  path: string,
  targets: string[],
  exists: (path: string) => boolean,
): string[] {
  const directory = posix.dirname(path);
  return unique(
    targets.filter((target) => !exists(posix.normalize(posix.join(directory, target)))),
  );
}

// ---- story state ---------------------------------------------------------------------------

const STORY_HEADING = /^#{2,3}\s+(?:Story\s+(\d+[a-z]?)|((?:M\d+|TD\d+)-S\d+[a-z]?))\b(.*)$/;

function storyStates(reader: InventoryReader): Map<string, StoryState> {
  const states = new Map<string, StoryState>();
  for (const path of [...reader.files()].sort(compareText)) {
    const plan = /^plan\/M\d+-[^/]+\.md$/.test(path) && !path.includes('_IMPLEMENTATION_DETAILS_');
    const live = /^td\/TD\d+-[^/]+\.md$/.test(path);
    const archived = /^archive\/td\/TD\d+-[^/]+\.md$/.test(path);
    if (!plan && !live && !archived) continue;
    const td = /\/(TD\d+)-/.exec(path)?.[1] ?? null;
    for (const line of reader.read(path).split('\n')) {
      const heading = STORY_HEADING.exec(line);
      if (!heading) continue;
      const id = heading[2]
        ? normaliseStoryId(heading[2])
        : td
          ? normaliseStoryId(`${td}-S${heading[1]}`)
          : null;
      if (!id) continue;
      if (/[❌➡⏸]/u.test(heading[3])) continue;
      states.set(id, archived || heading[3].includes('✅') ? 'done' : 'open');
    }
  }
  return states;
}

function storiesSignal(states: StoryState[]): Signal {
  if (states.length === 0) return 'none';
  // A cited story the plans cannot resolve cannot establish agreement either way.
  if (states.includes('unresolved')) return 'unresolved';
  if (states.every((state) => state === 'done')) return 'shipped';
  if (states.every((state) => state === 'open')) return 'planned';
  return 'conflict';
}

function decideStatus(signals: InventoryJourney['signals']): {
  status: StatusClass;
  reason: string;
} {
  const entries = Object.entries(signals);
  const describe = entries.map(([name, signal]) => `${name}=${signal}`).join(', ');
  if (entries.every(([, signal]) => signal === 'none')) {
    return { status: 'unknown', reason: 'no signal speaks' };
  }
  if (entries.some(([, signal]) => signal === 'conflict')) {
    return { status: 'unknown', reason: `a signal disagrees with itself (${describe})` };
  }
  // Shipped and planned need all three to speak and agree: a missing or unresolved one is
  // uncertainty, never a vote, because Story 17 freezes what is called shipped.
  if (entries.some(([, signal]) => signal === 'none' || signal === 'unresolved')) {
    return { status: 'unknown', reason: `missing or unresolved evidence (${describe})` };
  }
  const distinct = new Set(entries.map(([, signal]) => signal));
  if (distinct.size > 1) return { status: 'unknown', reason: `signals disagree (${describe})` };
  return { status: [...distinct][0] as StatusClass, reason: `signals agree (${describe})` };
}

// ---- journeys and prototype files ------------------------------------------------------------

function contextOf(
  actor: string | null,
  linked: string[],
): { context: DesignContext; reason: string | null } {
  const found = new Set<DesignContext>();
  if (actor && ACTOR_CONTEXT[actor]) found.add(ACTOR_CONTEXT[actor]);
  const signals = new Set<DesignContext>();
  if (linked.some((asset) => asset.endsWith('customer-shell.css'))) signals.add('customer-account');
  signals.forEach((signal) => found.add(signal));
  if (found.size === 0) {
    return {
      context: 'prototype-only',
      reason: 'no actor folder, and `tokens.css`, which every context links, decides nothing',
    };
  }
  if (found.size === 1) return { context: [...found][0], reason: null };
  return {
    context: 'unknown',
    reason: `actor folder says ${actor ?? 'none'} but the file links ${[...signals].join(', ')} assets`,
  };
}

// Which of the three token vocabularies a file reads. Recorded, never used to pick the context: a
// dashboard prototype that reads `--ba-*` is drift to report (Story 3 maps it), not a second context.
function tokenVocabulariesOf(html: string): string[] {
  return [
    ...(/var\(--ba-/.test(html) ? ['--ba-*'] : []),
    ...(/var\(--ik-/.test(html) ? ['--ik-*'] : []),
    ...(/var\(--(?!ba-|ik-)[a-z]/.test(html) ? ['semantic'] : []),
  ];
}

function scanFile(
  path: string,
  reader: InventoryReader,
  words: Set<string>,
  journeyStatus: Map<string, { id: string; status: StatusClass }>,
): InventoryFile {
  const html = reader.read(path);
  const prototype = PROTOTYPE_HTML.exec(path);
  const actor = prototype ? prototype[1] : null;
  const folder = prototype ? prototype[2] : null;
  const journey = actor && folder ? (journeyStatus.get(`${actor}/${folder}`) ?? null) : null;
  const targets = htmlLinkTargets(html);
  const directory = posix.dirname(path);
  const resolved = targets.map((target) => posix.normalize(posix.join(directory, target)));
  const sharedAssets = unique(resolved.filter((target) => target.startsWith('journeys/shared/')));
  const localAssets = unique(
    resolved.filter(
      (target) => /\.(?:css|js)$/.test(target) && !target.startsWith('journeys/shared/'),
    ),
  );
  const colours = hexColours(html);
  const markers = markerCounts(html);
  const { context, reason } = contextOf(actor, sharedAssets);
  return {
    path,
    kind: prototype ? 'prototype-html' : 'shared-html',
    actor,
    folder,
    journey: journey?.id ?? null,
    context,
    contextReason: reason,
    tokenVocabularies: tokenVocabulariesOf(html),
    status: journey?.status ?? 'unknown',
    sizeBytes: reader.size(path),
    inlineStyles: countInlineStyles(html),
    hexTotal: colours.length,
    hexDistinct: new Set(colours).size,
    styleBlocks: styleBlockCount(html),
    scriptTags: scriptTagCount(html),
    localAssets,
    sharedAssets,
    components: componentMarkers(html),
    existsMarkers: markers.exists,
    gapMarkers: markers.gap,
    portugueseSegments: portugueseSegmentsOf(path, words),
    brokenLinks: brokenLinksOf(path, targets, reader.exists),
  };
}

function citationsFor(
  actor: string,
  slug: string,
  folders: string[],
  reader: InventoryReader,
): Citation[] {
  // A journey is cited by its document (`<actor>/<slug>.md`), by its prototype folder under its own
  // actor, or by the folder slug in a prototype path with no actor in front (`prototypes/<folder>`).
  // A bare word is never a citation: `hotsite` or `billing` also name source folders.
  const own = [`${slug}\\.md`, ...folders.map((folder) => `prototypes/${folder}`)];
  const slugs = folders.length > 0 ? `(?<![A-Za-z]/)prototypes/(?:${folders.join('|')})` : null;
  const pattern = new RegExp(
    [`(?:journeys/)?${actor}/(?:${own.join('|')})`, ...(slugs ? [slugs] : [])]
      .map((alternative) => `(?:${alternative})(?![A-Za-z0-9_-])`)
      .join('|'),
  );
  const citations: Citation[] = [];
  for (const file of reader.files()) {
    const tracked = /^td\/TD\d+-[^/]+\.md$/.test(file) || file === 'docs/ANTI_PATTERNS.md';
    if (!tracked) continue;
    reader
      .read(file)
      .split('\n')
      .forEach((line, index) => {
        if (pattern.test(line)) citations.push({ file, line: index + 1 });
      });
  }
  return citations.sort(
    (left, right) => compareText(left.file, right.file) || left.line - right.line,
  );
}

// A journey owns the folder named like it; otherwise a folder of its own actor that it alone
// mentions as `prototypes/<folder>` (`submit-lead-form.md` -> `prototypes/lead-form`). A mention
// that names another actor (`guest/prototypes/book-a-service`) is a reference, not ownership, and a
// folder two journeys mention, with no slug match, belongs to neither.
const PROTOTYPE_MENTION = /(?:\b([a-z]+)\/)?prototypes\/([A-Za-z0-9_-]+)/g;

function mentionedFolders(actor: string, markdown: string): string[] {
  return unique(
    Array.from(markdown.matchAll(PROTOTYPE_MENTION))
      .filter((match) => !match[1] || !ACTOR_CONTEXT[match[1]] || match[1] === actor)
      .map((match) => match[2]),
  );
}

function folderClaims(reader: InventoryReader): Map<string, string[]> {
  const claims = new Map<string, string[]>();
  for (const path of reader.files()) {
    const match = JOURNEY_DOC.exec(path);
    if (!match || NOT_JOURNEYS.has(match[2]) || match[1] === 'shared') continue;
    for (const folder of mentionedFolders(match[1], reader.read(path))) {
      const key = `${match[1]}/${folder}`;
      claims.set(key, unique([...(claims.get(key) ?? []), match[2]]));
    }
  }
  return claims;
}

// The old prototype folder of each journey that was renamed to English: the folder keeps its name
// until it is migrated, so the slug no longer says who owns it.
const LEGACY_FOLDERS: Record<string, string> = {
  'customer/book-a-class': 'reservar-aula',
  'customer/my-account': 'minha-conta',
  'manager/classes': 'turmas',
  'manager/settings': 'configuracoes',
  'manager/team': 'equipe',
  'staff/classes': 'turmas',
  'staff/loyalty': 'fidelidade',
  'staff/schedule': 'horarios',
  'staff/services': 'servicos',
};

function ownFolders(
  actor: string,
  slug: string,
  markdown: string,
  folders: Map<string, string[]>,
  claims: Map<string, string[]>,
  slugOwners: Set<string>,
): string[] {
  const named = [slug, LEGACY_FOLDERS[`${actor}/${slug}`]];
  return unique([
    ...named.filter((folder) => folders.has(`${actor}/${folder}`)),
    ...mentionedFolders(actor, markdown).filter((folder) => {
      const key = `${actor}/${folder}`;
      return folders.has(key) && claims.get(key)?.length === 1 && !slugOwners.has(key);
    }),
  ]);
}

interface JourneyScan {
  journeys: InventoryJourney[];
  statusByFolder: Map<string, { id: string; status: StatusClass }>;
}

function scanJourneys(
  reader: InventoryReader,
  words: Set<string>,
  states: Map<string, StoryState>,
): JourneyScan {
  const folders = new Map<string, string[]>();
  for (const path of reader.files()) {
    const match = PROTOTYPE_ANY.exec(path);
    if (!match) continue;
    const key = `${match[1]}/${match[2]}`;
    folders.set(key, [...(folders.get(key) ?? []), path]);
  }
  const claims = folderClaims(reader);
  const slugOwners = new Set(
    reader
      .files()
      .map((path) => JOURNEY_DOC.exec(path))
      .filter((match) => match && !NOT_JOURNEYS.has(match[2]) && match[1] !== 'shared')
      .map((match) => `${match![1]}/${match![2]}`),
  );
  // A legacy folder belongs to its renamed journey, as if it still had that journey's name.
  for (const [id, folder] of Object.entries(LEGACY_FOLDERS)) {
    if (slugOwners.has(id)) slugOwners.add(`${id.split('/')[0]}/${folder}`);
  }
  const journeys: InventoryJourney[] = [];
  const statusByFolder = new Map<string, { id: string; status: StatusClass }>();
  for (const path of reader.files()) {
    const match = JOURNEY_DOC.exec(path);
    if (!match || NOT_JOURNEYS.has(match[2]) || match[1] === 'shared') continue;
    const [, actor, slug] = match;
    const markdown = reader.read(path);
    const storyList = storyIdsIn(markdown).map((id) => ({
      id,
      state: states.get(id) ?? 'unresolved',
    }));
    const signals = {
      statusLine: statusLineSignal(markdown),
      pagesTable: pagesTableSignal(markdown),
      stories: storiesSignal(storyList.map((story) => story.state)),
    };
    const { status, reason } = decideStatus(signals);
    const ucs = ucsIn(markdown);
    const manifestMissing = [
      ...(status === 'unknown' ? ['status'] : []),
      ...(ucs.length === 0 ? ['use cases'] : []),
    ];
    const prototypeFolders = ownFolders(actor, slug, markdown, folders, claims, slugOwners);
    const id = `${actor}/${slug}`;
    for (const folder of prototypeFolders) statusByFolder.set(`${actor}/${folder}`, { id, status });
    journeys.push({
      id,
      path,
      actor,
      slug,
      status,
      statusReason: reason,
      signals,
      ucs,
      stories: storyList,
      manifestReady: manifestMissing.length === 0,
      manifestMissing,
      prototypeFolders,
      prototypeFiles: 0,
      inlineStyles: 0,
      hexTotal: 0,
      portugueseSegments: portugueseSegmentsOf(path, words),
      brokenLinks: brokenLinksOf(path, markdownLinkTargets(markdown), reader.exists),
      citations: citationsFor(actor, slug, prototypeFolders, reader),
    });
  }
  return { journeys, statusByFolder };
}

function scanFolders(
  reader: InventoryReader,
  statusByFolder: Map<string, { id: string }>,
): InventoryFolder[] {
  const grouped = new Map<string, string[]>();
  for (const path of reader.files()) {
    const match = PROTOTYPE_ANY.exec(path);
    if (!match) continue;
    const key = `journeys/${match[1]}/prototypes/${match[2]}`;
    grouped.set(key, [...(grouped.get(key) ?? []), path]);
  }
  return [...grouped.entries()].map(([path, files]) => {
    const [, actor, , name] = path.split('/');
    const otherFiles: Record<string, number> = {};
    for (const file of files.filter((candidate) => !candidate.endsWith('.html'))) {
      const extension = extensionOf(file) || 'none';
      otherFiles[extension] = (otherFiles[extension] ?? 0) + 1;
    }
    const notes = files.find((file) => file === `${path}/dev-notes.md`);
    const noteText = notes ? reader.read(notes) : '';
    return {
      path,
      actor,
      name,
      journey: statusByFolder.get(`${actor}/${name}`)?.id ?? null,
      htmlFiles: files.filter((file) => file.endsWith('.html')).length,
      otherFiles: Object.fromEntries(
        Object.entries(otherFiles).sort(([a], [b]) => compareText(a, b)),
      ),
      hasDevNotes: Boolean(notes),
      hasIndex: files.includes(`${path}/index.html`),
      devNotesComponents: unique(devNotesComponents(noteText)),
      brokenLinks: notes ? brokenLinksOf(notes, markdownLinkTargets(noteText), reader.exists) : [],
    };
  });
}

// ---- web components ----------------------------------------------------------------------------

function importerGroup(path: string): string {
  const parts = path.slice(WEB_ROOT.length).split('/');
  return parts[0] === 'features' || parts[0] === 'shells' ? `${parts[0]}/${parts[1]}` : parts[0];
}

function resolveImport(from: string, specifier: string, known: Set<string>): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = `${WEB_ROOT}${specifier.slice(2)}`;
  else if (specifier.startsWith('.'))
    base = posix.normalize(posix.join(posix.dirname(from), specifier));
  else return null;
  const candidates = [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`, base];
  return candidates.find((candidate) => known.has(candidate)) ?? null;
}

function scanWeb(
  reader: InventoryReader,
  known: Set<string>,
): { ui: string[]; crossFeatureComponents: WebComponentReuse[] } {
  const web = reader.files().filter((file) => file.startsWith(WEB_ROOT));
  const isSpec = (file: string) => /\.(?:spec|test)\.tsx?$/.test(file);
  const ui = unique(
    web.filter((file) => file.startsWith(UI_DIR) && file.endsWith('.tsx') && !isSpec(file)),
  );
  const components = new Set(
    web.filter(
      (file) => /^apps\/web\/features\/[^/]+\/components\/.+\.tsx$/.test(file) && !isSpec(file),
    ),
  );
  const importers = new Map<string, Set<string>>();
  for (const file of web.filter(
    (candidate) => /\.tsx?$/.test(candidate) && !SKIPPED_IMPORTERS.test(candidate),
  )) {
    for (const match of reader.read(file).matchAll(IMPORT_SPECIFIER)) {
      const target = resolveImport(file, match[1], known);
      if (!target || target === file || !components.has(target)) continue;
      importers.set(target, (importers.get(target) ?? new Set()).add(importerGroup(file)));
    }
  }
  const crossFeatureComponents = [...importers.entries()]
    .filter(([, groups]) => groups.size >= 2)
    .map(([path, groups]) => ({
      path,
      owner: importerGroup(path),
      importers: [...groups].sort(compareText),
    }))
    .sort((left, right) => compareText(left.path, right.path));
  return { ui, crossFeatureComponents };
}

// ---- the report ------------------------------------------------------------------------------

export function buildInventory(reader: InventoryReader, portugueseWords: string[]): Inventory {
  const known = new Set(reader.files());
  const words = new Set(portugueseWords);
  const states = storyStates(reader);
  const { journeys, statusByFolder } = scanJourneys(reader, words, states);
  const files = reader
    .files()
    .filter((path) => PROTOTYPE_HTML.test(path) || SHARED_HTML.test(path))
    .map((path) => scanFile(path, reader, words, statusByFolder))
    .sort((left, right) => compareText(left.path, right.path));
  for (const journey of journeys) {
    const own = files.filter((file) => file.journey === journey.id);
    journey.prototypeFiles = own.length;
    journey.inlineStyles = own.reduce((sum, file) => sum + file.inlineStyles, 0);
    journey.hexTotal = own.reduce((sum, file) => sum + file.hexTotal, 0);
  }
  journeys.sort((left, right) => compareText(left.id, right.id));
  const folders = scanFolders(reader, statusByFolder).sort((left, right) =>
    compareText(left.path, right.path),
  );
  const colourCounts = new Map<string, number>();
  for (const path of files.map((file) => file.path)) {
    for (const colour of hexColours(reader.read(path))) {
      colourCounts.set(colour, (colourCounts.get(colour) ?? 0) + 1);
    }
  }
  const hexList = [...colourCounts.entries()]
    .map(([colour, count]) => ({ colour, count }))
    .sort((left, right) => right.count - left.count || compareText(left.colour, right.colour));
  return {
    totals: {
      prototypeHtml: files.filter((file) => file.kind === 'prototype-html').length,
      sharedHtml: files.filter((file) => file.kind === 'shared-html').length,
      folders: folders.length,
      journeys: journeys.length,
      inlineStyles: files.reduce((sum, file) => sum + file.inlineStyles, 0),
      hexTotal: files.reduce((sum, file) => sum + file.hexTotal, 0),
      hexDistinct: hexList.length,
    },
    hexColours: hexList,
    journeys,
    folders,
    files,
    ...scanWeb(reader, known),
  };
}

export function renderInventoryJson(inventory: Inventory): string {
  return `${JSON.stringify(inventory, null, 2)}\n`;
}

function table(header: string[], rows: string[][]): string[] {
  return [
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
  ];
}

function countBy<T>(items: T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => compareText(a, b));
}

export function renderInventoryMarkdown(inventory: Inventory): string {
  const { totals, journeys, files } = inventory;
  const byStatus = (status: StatusClass) => journeys.filter((journey) => journey.status === status);
  const lines = [
    '# Journey inventory',
    '',
    '> Generated by `pnpm --filter @ikaro/architecture-check run journey-inventory` (TD78-S01). Do not edit; re-run it. The full data is in `inventory.json` beside this file.',
    '',
    '## Totals',
    '',
    ...table(
      ['Measure', 'Count'],
      [
        ['Prototype HTML files (under `prototypes/`)', String(totals.prototypeHtml)],
        ['Shared HTML files (`journeys/shared/`)', String(totals.sharedHtml)],
        ['Prototype folders', String(totals.folders)],
        ['Journey documents', String(totals.journeys)],
        ['Inline `style=` attributes', String(totals.inlineStyles)],
        [
          'Hex colour literals (style attributes, `<style>` blocks, SVG paint attributes)',
          String(totals.hexTotal),
        ],
        ['Distinct hex colours', String(totals.hexDistinct)],
      ],
    ),
    '## Files by actor, context and status',
    '',
    ...table(
      ['Actor', 'Files'],
      countBy(files, (file) => file.actor ?? 'shared').map(([name, count]) => [
        name,
        String(count),
      ]),
    ),
    ...table(
      ['Design context', 'Files'],
      countBy(files, (file) => file.context).map(([name, count]) => [name, String(count)]),
    ),
    ...table(
      ['Journey status', 'Files'],
      countBy(files, (file) => file.status).map(([name, count]) => [name, String(count)]),
    ),
    '## Journeys by status',
    '',
    'A journey is `shipped` or `planned` only when its Status line, the Status column of its `## Pages referenced` table and the done-state of the stories it cites all agree; any disagreement or silence is `unknown` with the reason. `GAP`/`EXISTS` markers are counted per file and never decide.',
    '',
    ...(['shipped', 'planned', 'unknown'] as const).flatMap((status) => [
      `### ${status} (${byStatus(status).length})`,
      '',
      ...table(
        ['Journey', 'Prototype files', 'Manifest-ready', 'Reason'],
        byStatus(status).map((journey) => [
          journey.id,
          String(journey.prototypeFiles),
          journey.manifestReady ? 'yes' : `no (${journey.manifestMissing.join(', ')})`,
          journey.statusReason,
        ]),
      ),
    ]),
    '## Prototype folders without a journey document',
    '',
    ...inventory.folders
      .filter((folder) => !folder.journey)
      .map((folder) => `- \`${folder.path}\``),
    '',
    '## Hex colours (top 15)',
    '',
    ...table(
      ['Colour', 'Occurrences'],
      inventory.hexColours.slice(0, 15).map((entry) => [entry.colour, String(entry.count)]),
    ),
    '## Portuguese path segments',
    '',
    'Matched against the `englishNames.portugueseWords` list of the architecture policy, the same list the `english-names` detector uses.',
    '',
    ...table(
      ['Segment', 'Files'],
      countBy(
        files.flatMap((file) => file.portugueseSegments),
        (segment) => segment,
      ).map(([segment, count]) => [`\`${segment}\``, String(count)]),
    ),
    '## Broken relative links',
    '',
    ...table(
      ['Where', 'Broken'],
      [
        [
          'prototype and shared HTML',
          String(files.reduce((sum, file) => sum + file.brokenLinks.length, 0)),
        ],
        [
          'journey documents',
          String(journeys.reduce((sum, journey) => sum + journey.brokenLinks.length, 0)),
        ],
        [
          'dev-notes',
          String(inventory.folders.reduce((sum, folder) => sum + folder.brokenLinks.length, 0)),
        ],
      ],
    ),
    '## Citations by `td/*.md` and `docs/ANTI_PATTERNS.md`',
    '',
    'A citation is a line naming a journey document or a prototype folder by path; it is not a judgement of overlap.',
    '',
    ...table(
      ['Journey', 'Cited at'],
      journeys
        .filter((journey) => journey.citations.length > 0)
        .map((journey) => [
          journey.id,
          journey.citations.map((citation) => `${citation.file}:${citation.line}`).join(', '),
        ]),
    ),
    '## Web components feeding Stories 6a, 6b, 11 and 12',
    '',
    `\`apps/web/shared/components/ui/\`: ${inventory.ui.length} components (list in \`inventory.json\`).`,
    '',
    `Feature components imported from two or more groups: ${inventory.crossFeatureComponents.length} (list in \`inventory.json\`).`,
    '',
  ];
  return lines.join('\n');
}
