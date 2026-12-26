import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { PillSelect, type PillSelectOption } from '@/shared/components/ui/pill-select';
import { entry } from './pill-select.entry';

const meta = {
  title: 'Components/Pill select',
  component: PillSelect,
  parameters: { catalog: entry },
} satisfies Meta<typeof PillSelect>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

type Layout = 'grid' | 'list' | 'featured';

const OPTIONS: readonly PillSelectOption<Layout>[] = [
  { value: 'grid', label: 'Grade' },
  { value: 'list', label: 'Lista' },
  { value: 'featured', label: 'Destaque' },
];

function Example({
  initial,
  options = OPTIONS,
  invalid = false,
}: {
  readonly initial: Layout;
  readonly options?: readonly PillSelectOption<Layout>[];
  readonly invalid?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState<Layout>(initial);
  return (
    <div data-catalog-frame="" className="max-w-sm">
      <PillSelect
        label="Layout da galeria"
        value={value}
        options={options}
        onChange={setValue}
        invalid={invalid}
        describedBy={invalid ? 'pill-select-error' : undefined}
      />
      {invalid && <FieldFeedback id="pill-select-error">Escolha um layout.</FieldFeedback>}
    </div>
  );
}

export const Default: Story = { render: () => <Example initial="grid" /> };

export const DisabledOption: Story = {
  render: () => (
    <Example
      initial="grid"
      options={[OPTIONS[0], OPTIONS[1], { value: 'featured', label: 'Destaque', disabled: true }]}
    />
  ),
};

export const SelectedAndDisabled: Story = {
  render: () => (
    <Example
      initial="featured"
      options={[OPTIONS[0], OPTIONS[1], { value: 'featured', label: 'Destaque', disabled: true }]}
    />
  ),
};

export const Invalid: Story = { render: () => <Example initial="grid" invalid /> };
