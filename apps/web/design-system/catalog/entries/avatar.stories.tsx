import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/components/ui/avatar';
import { entry } from './avatar.entry';

const meta = {
  title: 'Components/Avatar',
  component: Avatar,
  parameters: { catalog: entry },
} satisfies Meta<typeof Avatar>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Fallback: Story = {
  render: () => (
    <Avatar>
      <AvatarImage src="" alt="" />
      <AvatarFallback>MS</AvatarFallback>
    </Avatar>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Avatar className="size-6">
        <AvatarFallback>MS</AvatarFallback>
      </Avatar>
      <Avatar>
        <AvatarFallback>MS</AvatarFallback>
      </Avatar>
      <Avatar className="h-10 w-10">
        <AvatarFallback>MS</AvatarFallback>
      </Avatar>
    </div>
  ),
};
