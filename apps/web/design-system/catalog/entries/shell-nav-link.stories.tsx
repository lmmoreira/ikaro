import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ShellNavLink } from '@/shared/components/ShellNavLink';
import { entry } from './shell-nav-link.entry';

const meta = {
  title: 'Shells/Nav link',
  component: ShellNavLink,
  parameters: { catalog: entry, catalogHtml: false },
} satisfies Meta<typeof ShellNavLink>;

export default meta;
type Story = StoryObj;

const ITEM = 'rounded-md px-3 py-2 text-sm font-medium text-foreground';

export const Link: Story = {
  render: () => (
    <div data-catalog-frame="" className="p-4">
      <ShellNavLink href="/dashboard/services" className={`${ITEM} hover:bg-muted`}>
        Serviços
      </ShellNavLink>
    </div>
  ),
};

// A suspended account's entry: no `href`, no handler, not a tab stop.
export const Disabled: Story = {
  render: () => (
    <div data-catalog-frame="" className="p-4">
      <ShellNavLink disabled href="/dashboard/services" className={`${ITEM} text-muted-foreground`}>
        Serviços
      </ShellNavLink>
    </div>
  ),
};
