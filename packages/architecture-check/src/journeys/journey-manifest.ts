// The journey manifest (TD78-S13): one JSON file beside a journey `.md` that says what the journey
// is, which screens its prototype has and what each one is built from. The hub, the README index row
// and the journey's tables are generated from it, so status is written once. Story 14 reads the same
// loader from its detector.
import { posix } from 'node:path';
import { z } from 'zod';

const LIFECYCLES = ['exploration', 'approved', 'built', 'retired'] as const;
const ACTORS = ['guest', 'customer', 'staff', 'manager', 'platform'] as const;
const CONTEXTS = ['dashboard', 'customer-account', 'tenant-branded', 'platform'] as const;
// The stories of the catalog's `Patterns/Screen states` entry. A screen with no state is the screen
// as it normally looks.
const SCREEN_STATES = [
  'Loading',
  'Empty',
  'FilteredEmpty',
  'FetchError',
  'ValidationError',
  'Submitting',
  'ServerError',
  'Saved',
  'PartialSuccess',
] as const;

export interface ManifestReader {
  read(path: string): string;
  // A file anywhere in the repository.
  exists(path: string): boolean;
  // Every file below a repository-relative folder, repository-relative.
  list(folder: string): string[];
}

// One line: a value lands in a markdown table row or an HTML attribute.
const text = z.string().regex(/^[^\r\n]+$/);
const fileName = z.string().regex(/^[\w-]+(\.[\w-]+)*\.(html|md)$/);
const link = z.strictObject({ label: text, href: text });

const screen = z.strictObject({
  file: fileName,
  // What the hub calls the screen.
  label: text,
  // What the journey's prototype table calls it, when the hub label is too short.
  summary: text.optional(),
  number: text.optional(),
  uc: text.optional(),
  state: z.enum(SCREEN_STATES).optional(),
  components: z.array(z.strictObject({ name: text, path: text.optional() })),
  status: z.enum(['EXISTS', 'GAP']),
  notes: text.optional(),
});

const manifestSchema = z.strictObject({
  id: z.string().regex(/^[a-z]+\/[a-z0-9-]+$/),
  actor: z.enum(ACTORS),
  context: z.enum(CONTEXTS),
  lifecycle: z.enum(LIFECYCLES),
  title: text,
  ucs: z.array(z.string().regex(/^UC-\d+[a-z]?$/)).min(1),
  stories: z.array(z.string().regex(/^(M|TD)\d+-S\d+[a-z]?$/)),
  prototypeDir: z.string().regex(/^(journeys\/[a-z]+\/prototypes|prototypes)\/[\w/-]+$/),
  // A folder the prototype moved out of: its pages stay as history and need no listing.
  historyDir: z
    .string()
    .regex(/^journeys\/[a-z]+\/prototypes\/[\w/-]+$/)
    .optional(),
  // The page the journey starts on. `route` is the production address its navigation item links to.
  entry: z.strictObject({ screen: fileName, route: z.string().startsWith('/').optional() }),
  // Replaces the story list in the README index row, for example "M24 Cluster 4".
  indexNote: text.optional(),
  hub: z.strictObject({
    documentTitle: text,
    heading: text,
    subtitle: text,
    groups: z.array(z.strictObject({ title: text.optional(), screens: z.array(fileName).min(1) })),
    checklist: z.array(text),
    openQuestions: z.strictObject({ title: text, items: z.array(text) }).optional(),
    links: z.array(link),
    note: text.optional(),
  }),
  screens: z.array(screen).min(1),
  pages: z.array(z.strictObject({ route: text, component: text, story: text, status: text })),
});

export type JourneyManifest = z.infer<typeof manifestSchema>;
export type ManifestScreen = JourneyManifest['screens'][number];

export class ManifestError extends Error {
  constructor(
    readonly path: string,
    readonly problems: string[],
  ) {
    super(`${path}: ${problems.join('; ')}`);
  }
}

function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

export function isFrozen(manifest: JourneyManifest): boolean {
  return manifest.lifecycle === 'built' || manifest.lifecycle === 'retired';
}

function identityProblems(manifest: JourneyManifest, path: string): string[] {
  const expected = `journeys/${manifest.id}.manifest.json`;
  return [
    ...(path === expected ? [] : [`id "${manifest.id}" does not match the file path`]),
    ...(manifest.id.startsWith(`${manifest.actor}/`) ? [] : ['actor does not match the id']),
  ];
}

function referenceProblems(manifest: JourneyManifest): string[] {
  const files = manifest.screens.map((item) => item.file);
  const grouped = manifest.hub.groups.flatMap((group) => group.screens);
  return [
    ...(files.includes('index.html') ? ['"index.html" is the generated hub, not a screen'] : []),
    ...duplicates(files).map((file) => `screen "${file}" is listed twice`),
    ...duplicates(grouped).map((file) => `screen "${file}" is grouped twice`),
    ...grouped.filter((file) => !files.includes(file)).map((file) => `unknown screen "${file}"`),
    ...files.filter((file) => !grouped.includes(file)).map((file) => `"${file}" is in no group`),
    ...(files.includes(manifest.entry.screen)
      ? []
      : [`entry screen "${manifest.entry.screen}" is not a listed screen`]),
  ];
}

function componentProblems(item: ManifestScreen, reader: ManifestReader): string[] {
  if (item.status === 'GAP') {
    return item.components
      .filter((component) => component.path !== undefined)
      .map((component) => `"${item.file}" is a GAP but ${component.name} has a path`);
  }
  if (item.components.length === 0) return [`"${item.file}" EXISTS but names no component`];
  return item.components
    .filter((component) => !component.path || !reader.exists(component.path))
    .map((component) => `"${item.file}": ${component.name} needs a path that exists`);
}

function fileProblems(
  manifest: JourneyManifest,
  reader: ManifestReader,
  tolerated: ReadonlySet<string>,
): string[] {
  const listed = new Set(manifest.screens.map((item) => `${manifest.prototypeDir}/${item.file}`));
  const hub = `${manifest.prototypeDir}/index.html`;
  // A built (frozen) or retired journey is history: a page nobody listed is not a mistake there.
  const unlisted = isFrozen(manifest)
    ? []
    : reader
        .list(manifest.prototypeDir)
        .filter(
          (file) =>
            file.endsWith('.html') && file !== hub && !listed.has(file) && !tolerated.has(file),
        );
  return [
    ...[...listed].filter((file) => !reader.exists(file)).map((file) => `missing ${file}`),
    ...unlisted.map((file) => `${posix.basename(file)} is not listed in the manifest`),
    ...manifest.screens.flatMap((item) => componentProblems(item, reader)),
  ];
}

// Parses and checks one manifest against the repository, or throws a ManifestError naming every
// problem found. `tolerated` holds the unlisted pages the `journey-integrity` baseline still allows.
export function loadManifest(
  path: string,
  reader: ManifestReader,
  tolerated: ReadonlySet<string> = new Set(),
): JourneyManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(reader.read(path));
  } catch (error) {
    throw new ManifestError(path, [`not valid JSON: ${(error as Error).message}`]);
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ManifestError(
      path,
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  const problems = [
    ...identityProblems(parsed.data, path),
    ...referenceProblems(parsed.data),
    ...fileProblems(parsed.data, reader, tolerated),
  ];
  if (problems.length > 0) throw new ManifestError(path, problems);
  return parsed.data;
}

// The prototype page a production route leads to, for the navigation rewrite of Story 15.
export function entryPageFor(manifests: JourneyManifest[], route: string): string | null {
  const found = manifests.find(
    (manifest) => manifest.lifecycle !== 'retired' && manifest.entry.route === route,
  );
  return found ? `${found.prototypeDir}/${found.entry.screen}` : null;
}
