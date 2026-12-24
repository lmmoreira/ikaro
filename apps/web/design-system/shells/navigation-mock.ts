// `next/navigation` for a shell rendered outside the app. The active nav item and the topbar title
// come from `usePathname()`, so the generator sets the path before it renders each variant. A spec
// installs it with `vi.mock('next/navigation', async () => (await import('./navigation-mock')).navigationMock)`.
let pathname = '/';

export function setPathname(next: string): void {
  pathname = next;
}

const noop = (): void => undefined;

interface RouterStub {
  readonly push: () => void;
  readonly replace: () => void;
  readonly back: () => void;
  readonly prefetch: () => void;
  readonly refresh: () => void;
}

export const navigationMock: {
  readonly usePathname: () => string;
  readonly useRouter: () => RouterStub;
  readonly useSearchParams: () => URLSearchParams;
  readonly useParams: () => Record<string, string>;
} = {
  usePathname: () => pathname,
  useRouter: () => ({ push: noop, replace: noop, back: noop, prefetch: noop, refresh: noop }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
};
