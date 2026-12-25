import type { ReactNode } from 'react';

// The frame every foundation story draws: a titled section and a list of rows that reflows to one
// column at 320 CSS px (no wide table). Sample text is pt-BR, as in the component stories.
export function FoundationSection({
  title,
  note,
  children,
}: {
  readonly title: string;
  readonly note?: string;
  readonly children: ReactNode;
}): React.JSX.Element {
  const id = `foundation-${title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="max-w-3xl space-y-3 p-4">
      <h2 id={id} className="text-lg font-semibold text-foreground">
        {title}
      </h2>
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {children}
    </section>
  );
}

export interface FoundationRow {
  readonly name: string;
  readonly detail?: string;
  readonly value?: string;
  /** A visual sample, hidden from assistive technology: the row's text says the same thing. */
  readonly sample?: ReactNode;
}

export function FoundationRows({
  rows,
}: {
  readonly rows: readonly FoundationRow[];
}): React.JSX.Element {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {rows.map((row) => (
        <li key={row.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
          {row.sample ? (
            <span aria-hidden className="flex shrink-0 items-center">
              {row.sample}
            </span>
          ) : null}
          <span className="min-w-0 flex-1 basis-40 space-y-0.5">
            <code className="block break-words text-sm font-semibold text-foreground">
              {row.name}
            </code>
            {row.detail ? (
              <span className="block break-words text-sm text-muted-foreground">{row.detail}</span>
            ) : null}
          </span>
          {row.value ? (
            <code className="min-w-0 max-w-full break-all text-xs text-muted-foreground">
              {row.value}
            </code>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

// A colour swatch for a token or a literal value; the colour is read, not hardcoded.
export function Swatch({ colour }: { readonly colour: string }): React.JSX.Element {
  return (
    <span
      className="inline-block h-8 w-8 shrink-0 rounded-md border border-border-strong"
      style={{ background: colour }}
    />
  );
}
