import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { ChoiceCard } from '@/shared/components/ui/choice-card';
import { entry } from './choice-card.entry';

const meta = {
  title: 'Components/Choice card',
  component: ChoiceCard,
  parameters: { catalog: entry },
} satisfies Meta<typeof ChoiceCard>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Option({
  title,
  selected,
  disabled,
  onClick,
}: {
  readonly title: string;
  readonly selected: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
}): React.JSX.Element {
  return (
    <ChoiceCard selected={selected} disabled={disabled} onClick={onClick}>
      <span className="block text-sm font-semibold">{title}</span>
      <span className="mt-1 block text-xs text-muted-foreground">
        O cliente escolhe um horário.
      </span>
    </ChoiceCard>
  );
}

const OPTIONS = ['Hora marcada', 'Sessão'];

function OptionGroup(): React.JSX.Element {
  const [chosen, setChosen] = useState(OPTIONS[0]);
  return (
    <div className="grid max-w-md gap-3 sm:grid-cols-2">
      {OPTIONS.map((title) => (
        <Option
          key={title}
          title={title}
          selected={chosen === title}
          onClick={() => setChosen(title)}
        />
      ))}
    </div>
  );
}

export const Group: Story = { render: () => <OptionGroup /> };

export const Disabled: Story = {
  render: () => (
    <div className="grid max-w-md gap-3 sm:grid-cols-2">
      <Option title="Hora marcada" selected={false} disabled />
    </div>
  ),
};
