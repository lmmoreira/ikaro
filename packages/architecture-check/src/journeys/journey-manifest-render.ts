// Pure renderers: a manifest in, the text of the hub, the journey tables and the README index row
// out. The same manifest always renders the same bytes.
import { posix } from 'node:path';
import type { JourneyManifest, ManifestScreen } from './journey-manifest';

const BUILT_BANNER = 'Built — the code is the reference; do not copy from this prototype';
const INDEX_STATUS = {
  exploration: 'Draft',
  approved: 'Approved',
  built: 'Built',
  retired: 'Retired',
} as const;

export class RegionError extends Error {}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Manifest prose may mark code with backticks, as the journey docs do.
function prose(value: string): string {
  return escapeHtml(value).replace(/`([^`]+)`/g, '<code>$1</code>');
}

function screenLink(item: ManifestScreen): string {
  const tag = item.status === 'GAP' ? 'gap-tag' : 'uc-tag';
  const tagText = item.uc ?? item.status;
  return [
    `      <a href="${escapeHtml(item.file)}" class="screen-link">`,
    ...(item.number ? [`        <span class="screen-num">${escapeHtml(item.number)}</span>`] : []),
    `        ${escapeHtml(item.label)}`,
    `        <span class="${tag}">${escapeHtml(tagText)}</span>`,
    '      </a>',
  ].join('\n');
}

function section(title: string | undefined, body: string[]): string[] {
  return [
    '  <div class="section">',
    ...(title ? [`    <p class="section-title">${prose(title)}</p>`] : []),
    ...body,
    '  </div>',
  ];
}

function bulletList(items: string[]): string[] {
  return [
    '    <ul class="checklist">',
    ...items.map((item) => `      <li>${prose(item)}</li>`),
    '    </ul>',
  ];
}

function hubBody(manifest: JourneyManifest): string[] {
  const { hub } = manifest;
  const screens = new Map(manifest.screens.map((item) => [item.file, item]));
  const groups = hub.groups.flatMap((group) =>
    section(group.title, [
      '    <div class="screen-list">',
      ...group.screens.map((file) => screenLink(screens.get(file) as ManifestScreen)),
      '    </div>',
    ]),
  );
  const links = hub.links.map(
    (link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`,
  );
  return [
    ...groups,
    ...(hub.checklist.length ? section('Dry-run checklist', bulletList(hub.checklist)) : []),
    ...(hub.openQuestions
      ? section(hub.openQuestions.title, bulletList(hub.openQuestions.items))
      : []),
    ...(links.length ? [`  <p class="handoff">Handoff: ${links.join(' · ')}</p>`] : []),
    ...(hub.note ? [`  <p class="handoff">${prose(hub.note)}</p>`] : []),
  ];
}

const HUB_STYLE = `    body { max-width: 640px; margin: 2rem auto; padding: 0 1.5rem; font-family: 'Inter', sans-serif; color: var(--ba-text); }
    h1 { font-size: 1.25rem; font-weight: 700; margin-bottom: 0.25rem; }
    .subtitle { font-size: 0.875rem; opacity: 0.55; margin-bottom: 2rem; }
    .banner { border: 2px solid var(--ba-primary); border-radius: var(--ba-radius); padding: 0.75rem 1rem; font-weight: 700; margin-bottom: 1.5rem; }
    .section { margin-bottom: 2rem; }
    .section-title { font-size: 0.6875rem; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase; opacity: 0.55; margin-bottom: 0.75rem; }
    .screen-list { display: flex; flex-direction: column; gap: 0.5rem; }
    .screen-link { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 1rem; background: var(--ba-secondary); border-radius: var(--ba-radius); text-decoration: none; color: var(--ba-text); font-size: 0.9375rem; }
    .screen-link:hover { box-shadow: inset 0 0 0 1px var(--ba-primary); }
    .screen-num { font-size: 0.75rem; font-weight: 700; opacity: 0.55; width: 1.5rem; }
    .uc-tag, .gap-tag { font-size: 0.6875rem; font-weight: 700; border-radius: 4px; padding: 0.125rem 0.375rem; margin-left: auto; border: 1px solid var(--ba-primary); }
    .gap-tag { border-style: dashed; }
    .checklist { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
    .checklist li { position: relative; padding-left: 1.25rem; font-size: 0.875rem; }
    .checklist li::before { content: "☐"; position: absolute; left: 0; }
    .handoff { font-size: 0.875rem; opacity: 0.7; }`;

// A prototype under the top-level `prototypes/` is rendered from the real components: it takes the
// compiled stylesheet, and even for a built journey it is the reference example, not frozen history.
function isNewRoot(manifest: JourneyManifest): boolean {
  return manifest.prototypeDir.startsWith('prototypes/');
}

export function renderHub(manifest: JourneyManifest, manifestPath: string): string {
  const stylesheet = isNewRoot(manifest)
    ? 'design-system/css/prototype.css'
    : 'journeys/shared/tokens.css';
  const shared = posix.relative(manifest.prototypeDir, stylesheet);
  const frozen = manifest.lifecycle === 'built' && !isNewRoot(manifest);
  const banner = frozen ? [`  <p class="banner">${BUILT_BANNER}</p>`] : [];
  return [
    '<!DOCTYPE html>',
    `<!-- Generated from ${manifestPath}. Edit the manifest, then run \`journey-manifest\`. -->`,
    '<html lang="pt-BR">',
    '<head>',
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${escapeHtml(manifest.hub.documentTitle)}</title>`,
    `  <link rel="stylesheet" href="${shared}">`,
    '  <style>',
    HUB_STYLE,
    '  </style>',
    '</head>',
    '<body>',
    `  <h1>${escapeHtml(manifest.hub.heading)}</h1>`,
    `  <p class="subtitle">${prose(manifest.hub.subtitle)}</p>`,
    ...banner,
    ...hubBody(manifest),
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function cell(value: string): string {
  return value.replaceAll('|', '\\|');
}

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
  return [line(header), `|${'---|'.repeat(header.length)}`, ...rows.map(line)].join('\n');
}

export function renderPagesTable(manifest: JourneyManifest): string {
  return table(
    ['Page / Route', 'Component', 'Story', 'Status'],
    manifest.pages.map((page) => [page.route, page.component, page.story, page.status]),
  );
}

// The handoff file beside the screens is listed by name; one kept elsewhere (a prototype that moved
// out of its journey folder) is listed by its repository path, where it really is.
function notesFile(manifest: JourneyManifest, href: string): string {
  if (href === 'dev-notes.md') return '`dev-notes.md`';
  return `\`${posix.join(manifest.prototypeDir, href)}\``;
}

export function renderPrototypeTable(manifest: JourneyManifest): string {
  const status = manifest.screens.some((item) => item.status === 'EXISTS') ? '✅' : '❓ GAP';
  const notes = manifest.hub.links.find((link) => posix.basename(link.href) === 'dev-notes.md');
  return table(
    ['File', 'Screen', 'UC', 'Status'],
    [
      ['`index.html`', 'Navigation hub + dry-run checklist', '—', status],
      ...manifest.screens.map((item) => [
        `\`${item.file}\``,
        item.summary ?? item.label,
        item.uc ?? '—',
        item.status === 'EXISTS' ? '✅ EXISTS' : '❓ GAP',
      ]),
      ...(notes ? [[notesFile(manifest, notes.href), 'Implementation handoff', '—', status]] : []),
    ],
  );
}

// Replaces what sits between `<!-- journey:<name>:start -->` and its `:end` marker.
export function replaceRegion(markdown: string, name: string, body: string): string {
  const start = `<!-- journey:${name}:start -->`;
  const end = `<!-- journey:${name}:end -->`;
  const count = (marker: string) => markdown.split(marker).length - 1;
  if (count(start) !== 1 || count(end) !== 1 || markdown.indexOf(end) < markdown.indexOf(start)) {
    throw new RegionError(`expected exactly one "${start}" followed by one "${end}"`);
  }
  const head = markdown.slice(0, markdown.indexOf(start) + start.length);
  return `${head}\n${body}\n${markdown.slice(markdown.indexOf(end))}`;
}

export function renderIndexRow(manifest: JourneyManifest): string {
  const detail = manifest.indexNote ?? manifest.stories.join(', ');
  const status = `${INDEX_STATUS[manifest.lifecycle]}${detail ? ` (${detail})` : ''}`;
  // Relative to `journeys/README.md`, which holds the row.
  const folder = `${posix.relative('journeys', manifest.prototypeDir)}/`;
  const cells = [manifest.title, `\`${manifest.id}.md\``, `\`${folder}\``, status];
  return `| ${cells.map(cell).join(' | ')} |`;
}

// The journey doc's own Status line, so the lifecycle is written only in the manifest.
export function renderStatusLine(manifest: JourneyManifest): string {
  const note = manifest.indexNote ? ` — ${manifest.indexNote}` : '';
  const stories = manifest.stories.length ? `. Stories: ${manifest.stories.join(', ')}` : '';
  return `**Status:** ${INDEX_STATUS[manifest.lifecycle]}${note}${stories}`;
}

// An HTML comment inside a markdown table ends the table, so the README rows carry no markers: a row
// is found by its journey cell. A retired journey loses its row.
export function replaceIndexRow(readme: string, manifest: JourneyManifest): string {
  const lines = readme.split('\n');
  const key = `\`${manifest.id}.md\``;
  const found = lines.flatMap((line, index) =>
    line.startsWith('|') && line.split(/(?<!\\)\|/)[2]?.trim() === key ? [index] : [],
  );
  const retired = manifest.lifecycle === 'retired';
  if (retired && found.length === 0) return readme;
  if (found.length !== 1) {
    throw new RegionError(`expected exactly one index row for ${key}, found ${found.length}`);
  }
  lines.splice(found[0], 1, ...(retired ? [] : [renderIndexRow(manifest)]));
  return lines.join('\n');
}
