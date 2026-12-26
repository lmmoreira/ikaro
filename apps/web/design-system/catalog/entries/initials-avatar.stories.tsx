import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AVATAR_TONES, InitialsAvatar } from '@/shared/components/ui/initials-avatar';
import { entry } from './initials-avatar.entry';

const meta = {
  title: 'Components/Initials avatar',
  component: InitialsAvatar,
  parameters: { catalog: entry },
} satisfies Meta<typeof InitialsAvatar>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const TONES = Object.keys(AVATAR_TONES) as (keyof typeof AVATAR_TONES)[];

export const Tones: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      {TONES.map((tone) => (
        <InitialsAvatar key={tone} name="Maria Souza" tone={tone} />
      ))}
    </div>
  ),
};

export const NoName: Story = {
  render: () => <InitialsAvatar name={null} />,
};

export const LongName: Story = {
  render: () => <InitialsAvatar name="Ana Beatriz Carvalho de Souza" tone="blue" />,
};
