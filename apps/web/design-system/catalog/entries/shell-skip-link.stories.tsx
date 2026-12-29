import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MAIN_CONTENT_ID, SkipLink } from '@/shared/components/SkipLink';
import { entry } from './shell-skip-link.entry';

const meta = {
  title: 'Shells/Skip link',
  component: SkipLink,
  parameters: { catalog: entry, catalogHtml: false },
} satisfies Meta<typeof SkipLink>;

export default meta;
type Story = StoryObj;

// The link is hidden until it takes focus, so the story hands it focus: that is the state a keyboard
// user sees on the first Tab. The `main` it lands in is the shell's, here a stand-in.
export const Focused: Story = {
  render: () => (
    <div data-catalog-frame="" className="relative h-40 translate-x-0 overflow-hidden">
      <SkipLink />
      <nav className="p-3 text-sm text-muted-foreground">Navegação repetida em toda página</nav>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="p-3 text-sm focus:outline-none">
        Conteúdo principal
      </main>
    </div>
  ),
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLAnchorElement>('a[href^="#"]')?.focus();
  },
};
