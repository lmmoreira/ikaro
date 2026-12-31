import type { BffRoutes } from '../catalog/patterns/bff-stub';

// What a tier (b) prototype journey is made of (TD78 Story 15a): real page components with fixtures,
// one definition per screen of the journey manifest. `render-screens.tsx` turns each into a static
// page under `prototypes/`.

export interface SpecScreen {
  /** The file name the journey manifest lists. */
  readonly file: string;
  readonly title: string;
  /** The generated dashboard frame the page sits in (`design-system/shells/shells.manifest.json`). */
  readonly frame: { readonly role: 'manager' | 'staff' | 'owner'; readonly route: string };
  readonly bff?: BffRoutes;
  /** The page content. Left out for a `gap` screen. */
  readonly element?: () => React.ReactElement;
  /** A component the screen needs that does not exist yet: the page says so instead of imitating it. */
  readonly gap?: string;
  /** What the user does to reach the state the screen shows. */
  readonly play?: (container: HTMLElement) => Promise<void>;
  /** Controls the static page simulates: a selector, and the screen a click opens. */
  readonly actions?: Readonly<Record<string, string>>;
}

export interface SpecJourney {
  /** The manifest the screens belong to, for example `manager/equipe`. */
  readonly id: string;
  /** Repository-relative output folder. */
  readonly directory: string;
  /** The production routes this journey's screens stand for. */
  readonly routes: Readonly<Record<string, string>>;
  readonly screens: readonly SpecScreen[];
}
