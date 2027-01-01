import type { BffRoutes } from '../catalog/patterns/bff-stub';
import type { HotsiteTenantKey } from '../shells/hotsite-frame';

// What a tier (b) prototype journey is made of (TD78 Story 15a): real page components with fixtures,
// one definition per screen of the journey manifest. `render-screens.tsx` turns each into a static
// page under `prototypes/`.

/** The generated frame a page sits in (`design-system/shells/shells.manifest.json`). */
export type SpecFrame =
  | { readonly role: 'manager' | 'staff' | 'owner'; readonly route: string }
  | {
      readonly session: 'signed-out' | 'customer';
      readonly tenant?: HotsiteTenantKey;
      readonly route: string;
    };

export interface SpecScreen {
  /** The file name the journey manifest lists. */
  readonly file: string;
  readonly title: string;
  readonly frame: SpecFrame;
  readonly bff?: BffRoutes;
  /** The page content. Left out when nothing of the screen can be drawn yet. */
  readonly element?: () => React.ReactElement;
  /** A component the screen needs that does not exist yet: the page says so, above any content. */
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
