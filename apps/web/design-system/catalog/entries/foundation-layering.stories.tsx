import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { LAYERS, entry } from './foundation-layering.entry';

const meta = {
  title: 'Foundations/Layering',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <FoundationSection
      title="Layers"
      note="Lowest first. The value is the z-index class the source uses."
    >
      <FoundationRows
        rows={LAYERS.map((layer) => ({ name: `z-${layer.z}: ${layer.layer}`, detail: layer.use }))}
      />
    </FoundationSection>
  ),
};
