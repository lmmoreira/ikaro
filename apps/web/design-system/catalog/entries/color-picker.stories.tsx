import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { ColorPicker } from '@/shared/components/ui/color-picker';
import { entry } from './color-picker.entry';

const meta = {
  title: 'Components/Color picker',
  component: ColorPicker,
  parameters: { catalog: entry },
} satisfies Meta<typeof ColorPicker>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function Example({
  initial,
  error,
  hint,
  open = false,
}: {
  readonly initial: string;
  readonly error?: string;
  readonly hint?: string;
  readonly open?: boolean;
}): React.JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <div data-catalog-frame="" className="max-w-xs pb-72">
      <ColorPicker
        id="color-picker-example"
        label="Cor principal"
        value={value}
        onChange={setValue}
        placeholder="#2563eb"
        error={error}
        hint={hint}
        defaultOpen={open}
      />
    </div>
  );
}

export const Valid: Story = {
  render: () => <Example initial="#2563eb" hint="Usada nos botões do site." />,
};

export const InvalidHex: Story = {
  render: () => <Example initial="#2563" error="Informe uma cor no formato #RRGGBB." />,
};

export const Empty: Story = { render: () => <Example initial="" /> };

// The saturation and hue picker is drawn by react-colorful's own stylesheet, which the library
// injects at run time: a static copy would show an unstyled box, so this state is gallery only.
export const Open: Story = {
  render: () => <Example initial="#2563eb" open />,
  parameters: { catalogHtml: false },
};
