import { composeStories, setProjectAnnotations } from '@storybook/react';
import * as preview from './config/preview';

// Every story of the catalog, composed with the preview's decorators (providers) so a spec renders
// it as the catalog does. The jsdom smoke spec and the HTML generator both read this list.
export interface CatalogStory {
  /** Storybook's id, for example `components-button--default`. */
  readonly id: string;
  /**
   * The folder the entry's generated HTML lives in, and the file name inside it. A foundation story
   * (`foundations-colour--default`) has none: it generates no HTML.
   */
  readonly folder: string | undefined;
  readonly file: string;
  readonly Story: React.ComponentType;
}

setProjectAnnotations([preview]);

const modules = import.meta.glob<Parameters<typeof composeStories>[0]>('./entries/*.stories.tsx', {
  eager: true,
});

interface ComposedStory {
  readonly id: string;
  (props: Record<string, never>): React.ReactNode;
}

// `composeStories` types its result as `unknown` for a module of an open shape, so the shape the
// catalog relies on is checked here instead of asserted.
function isComposedStory(value: unknown): value is ComposedStory {
  return typeof value === 'function' && typeof (value as { id?: unknown }).id === 'string';
}

export function catalogStories(): CatalogStory[] {
  return Object.values(modules).flatMap((module) =>
    Object.values(composeStories(module))
      .filter(isComposedStory)
      .map((story) => {
        const [group, file] = story.id.split('--');
        return {
          id: story.id,
          folder: group.startsWith('components-') ? group.replace(/^components-/, '') : undefined,
          file,
          Story: () => story({}),
        };
      }),
  );
}
