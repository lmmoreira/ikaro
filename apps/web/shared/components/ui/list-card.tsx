import { Card } from '@/shared/components/ui/card';
import { cn } from '@/shared/utils/cn';

interface ListCardProps extends Readonly<React.HTMLAttributes<HTMLDivElement>> {
  // What sits above the rows, inside the card: the filter chips (and a notice under them). Omitted when
  // the card has no filter, or while the list could not load.
  readonly header?: React.ReactNode;
}

// The dashboard's list card: one rounded card holding an optional header (the filters) over divided
// rows. Every dashboard list (Resources, Services, Team, Accounts, Prices) is built from this, so the
// filters are part of the grid and the lines between rows follow the design token.
export function ListCard({
  header,
  className,
  children,
  ...props
}: ListCardProps): React.JSX.Element {
  return (
    <Card className={cn('overflow-hidden', className)} {...props}>
      {header === undefined || header === null ? null : (
        <div data-slot="list-card-header" className="space-y-3 border-b border-border p-4">
          {header}
        </div>
      )}
      {children}
    </Card>
  );
}

interface ListCardRowsProps extends Readonly<React.HTMLAttributes<HTMLElement>> {
  // `ul` when each row is an `li`; a `div` otherwise.
  readonly as?: 'div' | 'ul';
}

// The rows of a ListCard, separated by the design token's line. Written as `divide-border` here, once: a
// bare `divide-y` draws black lines.
export function ListCardRows({
  as: Tag = 'div',
  className,
  ...props
}: ListCardRowsProps): React.JSX.Element {
  return <Tag className={cn('divide-y divide-border', className)} {...props} />;
}

interface ListCardSkeletonProps extends Readonly<React.HTMLAttributes<HTMLUListElement>> {
  // How many placeholder rows to draw (default 4).
  readonly rows?: number;
  // The localized "loading" text a screen reader reads; the placeholders themselves are decorative.
  readonly label: string;
}

// What a card shows in place of its rows while the list loads: an avatar circle and two text lines per
// row, pulsing, and the loading text for assistive technology. The one loading look of every dashboard list.
export function ListCardSkeleton({
  rows = 4,
  label,
  className,
  ...props
}: ListCardSkeletonProps): React.JSX.Element {
  return (
    <ListCardRows as="ul" aria-busy="true" className={className} {...props}>
      <li className="sr-only">{label}</li>
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} aria-hidden="true" className="flex items-center gap-3 px-4 py-4">
          <div className="h-10 w-10 animate-pulse motion-reduce:animate-none rounded-full bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 animate-pulse motion-reduce:animate-none rounded bg-muted" />
            <div className="h-3 w-2/3 animate-pulse motion-reduce:animate-none rounded bg-muted" />
          </div>
        </li>
      ))}
    </ListCardRows>
  );
}

interface ListCardEmptyProps extends Readonly<Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>> {
  readonly title: string;
  readonly body?: string;
  // Drawn inside a muted circle above the title, already sized and hidden from assistive tech, for
  // example `<Search className="h-5 w-5" aria-hidden="true" />`.
  readonly icon?: React.ReactNode;
  // An optional call to action under the text; the caller owns its element and `data-testid`.
  readonly action?: React.ReactNode;
}

// What a card shows in place of its rows when there is nothing to list: a title, and optionally an icon,
// a body and an action. The one empty look of every dashboard list.
export function ListCardEmpty({
  title,
  body,
  icon,
  action,
  className,
  ...props
}: ListCardEmptyProps): React.JSX.Element {
  return (
    <div
      className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}
      {...props}
    >
      {icon === undefined ? null : (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {body === undefined ? null : <p className="mt-2 text-sm text-muted-foreground">{body}</p>}
      {action === undefined ? null : <div className="mt-4">{action}</div>}
    </div>
  );
}
