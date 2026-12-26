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

// What a card shows in place of its rows when there is nothing to list.
export function ListCardMessage({
  className,
  ...props
}: Readonly<React.HTMLAttributes<HTMLDivElement>>): React.JSX.Element {
  return (
    <div
      className={cn('px-4 py-10 text-center text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}
