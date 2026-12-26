import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

const PAGE_WINDOW_DELTA = 2;

export type PageWindowEntry =
  | { readonly type: 'page'; readonly value: number }
  | { readonly type: 'ellipsis'; readonly key: string };

// Bounded page-number window (max ~9 entries: first, last, up to 5 around current, 2 ellipses) —
// renders the same DOM size regardless of totalPages. Without this, a tenant retaining up to
// 24 months of submissions at up to 1,000/day rendered one link per page, unbounded (Codex PR
// #435 review). Each ellipsis carries a key derived from the page number right after it (a
// window has at most 2 ellipses, each preceding a distinct page, so this is always unique —
// avoids the array-index-as-key smell, SonarCloud S6479).
export function buildPageWindow(current: number, total: number): readonly PageWindowEntry[] {
  const pages = new Set<number>([1, total]);
  for (let p = current - PAGE_WINDOW_DELTA; p <= current + PAGE_WINDOW_DELTA; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: PageWindowEntry[] = [];
  let previous = 0;
  for (const p of sorted) {
    if (previous !== 0 && p - previous > 1) {
      result.push({ type: 'ellipsis', key: `ellipsis-before-${p}` });
    }
    result.push({ type: 'page', value: p });
    previous = p;
  }
  return result;
}

const BASE_CLASS = 'rounded-md border px-3 py-1.5 text-sm';
const IDLE_CLASS = 'hover:bg-surface-panel';
const CURRENT_CLASS = 'border-primary bg-primary font-semibold text-primary-foreground';
const DISABLED_CLASS = 'pointer-events-none opacity-40';

interface PaginationProps {
  /** The current page, counted from 1. */
  readonly page: number;
  readonly totalPages: number;
  /** The `aria-label` of the `<nav>`, already translated. */
  readonly ariaLabel: string;
  readonly previousLabel: string;
  readonly nextLabel: string;
  /** A page that is a URL (a server-rendered list): every control is a link. */
  readonly hrefFor?: (page: number) => string;
  /** A page that is client state (a client-fetched list): every control is a button. */
  readonly onPageChange?: (page: number) => void;
}

interface ControlProps {
  readonly target: number;
  readonly className: string;
  readonly disabled?: boolean;
  readonly current?: boolean;
  readonly label?: string;
  readonly hrefFor?: (page: number) => string;
  readonly onPageChange?: (page: number) => void;
  readonly children: React.ReactNode;
}

// One control of the bar: a link when the page is a URL, a button when it is client state.
function Control({
  target,
  className,
  disabled,
  current,
  label,
  hrefFor,
  onPageChange,
  children,
}: Readonly<ControlProps>): React.JSX.Element {
  const common = {
    'aria-label': label,
    'aria-current': current ? ('page' as const) : undefined,
    className,
  };
  if (hrefFor) {
    // A disabled end of the bar is an anchor with no `href`: it is neither a tab stop nor a way
    // to `?page=0`, which `pointer-events-none` alone leaves open to Enter on a focused link.
    if (disabled) {
      return (
        <a role="link" aria-disabled="true" {...common}>
          {children}
        </a>
      );
    }
    return (
      <Link href={hrefFor(target)} {...common}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" disabled={disabled} onClick={() => onPageChange?.(target)} {...common}>
      {children}
    </button>
  );
}

// The numbered `‹ 1 2 3 … N ›` bar of the dashboard lists. Renders nothing for a single page. One
// of `hrefFor` (links) or `onPageChange` (buttons) says what a control does; the look is the same.
export function Pagination({
  page,
  totalPages,
  ariaLabel,
  previousLabel,
  nextLabel,
  hrefFor,
  onPageChange,
}: Readonly<PaginationProps>): React.JSX.Element | null {
  if (totalPages <= 1) return null;
  const wiring = { hrefFor, onPageChange };

  return (
    <nav className="flex flex-wrap items-center justify-center gap-2" aria-label={ariaLabel}>
      <Control
        {...wiring}
        target={page - 1}
        disabled={page <= 1}
        label={previousLabel}
        className={cn(BASE_CLASS, page <= 1 ? DISABLED_CLASS : IDLE_CLASS)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Control>
      {buildPageWindow(page, totalPages).map((entry) =>
        entry.type === 'ellipsis' ? (
          <span
            key={entry.key}
            aria-hidden="true"
            className="px-1.5 text-sm text-subtle-foreground"
          >
            …
          </span>
        ) : (
          <Control
            key={entry.value}
            {...wiring}
            target={entry.value}
            current={entry.value === page}
            className={cn(BASE_CLASS, entry.value === page ? CURRENT_CLASS : IDLE_CLASS)}
          >
            {entry.value}
          </Control>
        ),
      )}
      <Control
        {...wiring}
        target={page + 1}
        disabled={page >= totalPages}
        label={nextLabel}
        className={cn(BASE_CLASS, page >= totalPages ? DISABLED_CLASS : IDLE_CLASS)}
      >
        <ChevronRight className="h-4 w-4" />
      </Control>
    </nav>
  );
}
