import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FieldFeedback } from '@/shared/components/ui/field-feedback';
import { PillMultiSelect } from '@/shared/components/ui/pill-multi-select';
import type { PillSelectOption } from '@/shared/components/ui/pill-select';
import { entry } from './pill-multi-select.entry';

const meta = {
  title: 'Components/Pill multi select',
  component: PillMultiSelect,
  parameters: { catalog: entry },
} satisfies Meta<typeof PillMultiSelect>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

type Day = 'mon' | 'tue' | 'wed' | 'thu';

const OPTIONS: readonly PillSelectOption<Day>[] = [
  { value: 'mon', label: 'Segunda' },
  { value: 'tue', label: 'Terça' },
  { value: 'wed', label: 'Quarta' },
  { value: 'thu', label: 'Quinta', disabled: true },
];

function Example({
  initial,
  invalid = false,
}: {
  readonly initial: readonly Day[];
  readonly invalid?: boolean;
}): React.JSX.Element {
  const [values, setValues] = useState<Day[]>([...initial]);
  return (
    <div data-catalog-frame="" className="max-w-sm">
      <PillMultiSelect
        label="Dias da semana"
        values={values}
        options={OPTIONS}
        onChange={setValues}
        invalid={invalid}
        describedBy={invalid ? 'pill-multi-error' : undefined}
      />
      {invalid && <FieldFeedback id="pill-multi-error">Escolha ao menos um dia.</FieldFeedback>}
    </div>
  );
}

export const None: Story = { render: () => <Example initial={[]} /> };

export const Some: Story = { render: () => <Example initial={['mon', 'wed']} /> };

export const SelectedAndDisabled: Story = {
  render: () => <Example initial={['mon', 'thu']} />,
};

export const Invalid: Story = { render: () => <Example initial={[]} invalid /> };
