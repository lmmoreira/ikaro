import { createContext } from 'react';

// The banners the manager hid since the page was loaded, as `${tenantId}:${kind}`. A set in React
// state above every dashboard section layout: each section remounts the shell, so state inside the
// shell would come back on every section change, and nothing is stored, so a reload brings it back.
export interface BannerDismissalValue {
  readonly dismissed: ReadonlySet<string>;
  readonly dismiss: (key: string) => void;
}

export const BannerDismissalContext = createContext<BannerDismissalValue | null>(null);
