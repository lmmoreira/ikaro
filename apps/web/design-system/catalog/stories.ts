import { composeStories, setProjectAnnotations } from '@storybook/react';
import * as preview from './config/preview';

// Every story of the catalog, composed with the preview's decorators (providers) so a spec renders
// it as the catalog does. The jsdom smoke spec and the HTML generator both read this list.
export interface CatalogStory {
  /** Storybook's id, for example `components-button--default`. */
  readonly id: string;
  /**
   * The folder the entry's generated HTML lives in, and the file name inside it. A foundation story
   * (`foundations-colour--default`) has none: it generates no HTML, and neither does a story with
   * the parameter `catalogHtml: false`.
   */
  readonly folder: string | undefined;
  readonly file: string;
  readonly Story: React.ComponentType;
  /** The route the screen sits on (`parameters.nextjs.navigation.pathname`), which the topbar title and back link read. */
  readonly pathname: string | undefined;
  /** The interactions the story performs after it renders (a pattern reaches its state by them). */
  readonly play: ((canvasElement: HTMLElement) => Promise<void>) | undefined;
}

setProjectAnnotations([preview]);

const modules = import.meta.glob<Parameters<typeof composeStories>[0]>('./entries/*.stories.tsx', {
  eager: true,
});

interface ComposedStory {
  readonly id: string;
  readonly parameters?: {
    readonly catalogHtml?: boolean;
    readonly nextjs?: { readonly navigation?: { readonly pathname?: string } };
  };
  readonly play?: (context: { readonly canvasElement: HTMLElement }) => Promise<void> | void;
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
          // A story that sets `catalogHtml: false` is shown in the gallery only: its look comes
          // from a library's own injected stylesheet, which a static copy cannot carry.
          folder:
            group.startsWith('components-') && story.parameters?.catalogHtml !== false
              ? group.replace(/^components-/, '')
              : undefined,
          file,
          Story: () => story({}),
          pathname: story.parameters?.nextjs?.navigation?.pathname,
          play:
            story.play === undefined
              ? undefined
              : async (canvasElement) => {
                  await story.play?.({ canvasElement });
                },
        };
      }),
  );
}
