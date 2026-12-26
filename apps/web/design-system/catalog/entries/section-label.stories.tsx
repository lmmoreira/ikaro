import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SectionLabel, type SectionLabelElement } from '@/shared/components/ui/section-label';
import { entry } from './section-label.entry';

const meta = {
  title: 'Components/Section label',
  component: SectionLabel,
  parameters: { catalog: entry },
} satisfies Meta<typeof SectionLabel>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const ELEMENTS: readonly SectionLabelElement[] = ['p', 'h2', 'h3', 'span', 'div'];

export const Tones: Story = {
  render: () => (
    <div className="space-y-2">
      <SectionLabel>Contato</SectionLabel>
      <SectionLabel tone="info">Etapa 2</SectionLabel>
    </div>
  ),
};

export const Elements: Story = {
  render: () => (
    <div className="space-y-2">
      {ELEMENTS.map((element) => (
        <SectionLabel key={element} as={element}>
          {element}
        </SectionLabel>
      ))}
      <fieldset>
        <SectionLabel as="legend">legend</SectionLabel>
      </fieldset>
      <dl>
        <SectionLabel as="dt">dt</SectionLabel>
        <dd className="text-sm">definition</dd>
      </dl>
    </div>
  ),
};
