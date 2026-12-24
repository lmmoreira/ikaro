import { composeStories, setProjectAnnotations } from '@storybook/react';
import * as preview from './config/preview';

// Every story of the catalog, composed with the preview's decorators (providers) so a spec renders
// it as the catalog does. The jsdom smoke spec and the HTML generator both read this list.
export interface CatalogStory {
  /** Storybook's id, for example `components-button--default`. */
  readonly id: string;
  /** The folder the entry's generated HTML lives in, and the file name inside it. */
  readonly folder: string;
  readonly file: string;
  readonly Story: React.ComponentType;
}

setProjectAnnotations([preview]);

const modules = import.meta.glob<Record<string, unknown>>('./entries/*.stories.tsx', {
  eager: true,
});

export function catalogStories(): CatalogStory[] {
  return Object.values(modules).flatMap((module) =>
    Object.values(composeStories(module as Parameters<typeof composeStories>[0])).map((story) => {
      const composed = story as unknown as { id: string } & React.ComponentType;
      const [group, file] = composed.id.split('--');
      return {
        id: composed.id,
        folder: group.replace(/^components-/, ''),
        file,
        Story: composed,
      };
    }),
  );
}
