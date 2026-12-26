import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FontPicker, type FontPickerOption } from '@/shared/components/ui/font-picker';
import { entry } from './font-picker.entry';

const meta = {
  title: 'Components/Font picker',
  component: FontPicker,
  parameters: { catalog: entry },
} satisfies Meta<typeof FontPicker>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const OPTIONS: readonly FontPickerOption[] = [
  { name: 'Inter', cssValue: 'Inter, sans-serif' },
  { name: 'Lora', cssValue: 'Lora, serif' },
  { name: 'Poppins', cssValue: 'Poppins, sans-serif' },
];

function Example({ open }: { readonly open: boolean }): React.JSX.Element {
  const [value, setValue] = useState('Inter');
  return (
    <div data-catalog-frame="" className="max-w-xs pb-56">
      <FontPicker
        id={open ? 'font-picker-open' : 'font-picker-closed'}
        label="Fonte dos títulos"
        value={value}
        options={OPTIONS}
        onChange={setValue}
        searchPlaceholder="Buscar fonte"
        emptyLabel="Nenhuma fonte encontrada."
        defaultOpen={open}
      />
    </div>
  );
}

export const Closed: Story = { render: () => <Example open={false} /> };

export const Open: Story = { render: () => <Example open /> };
