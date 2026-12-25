import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { SPACING_STEPS, THEME, entry } from './foundation-spacing-layout.entry';

const meta = {
  title: 'Foundations/Spacing and layout',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <FoundationSection
      title="Spacing"
      note={`One unit is ${THEME.spacingUnit}; a utility multiplies it.`}
    >
      <FoundationRows
        rows={SPACING_STEPS.map((step) => ({
          name: `p-${step}`,
          value: `${step} x ${THEME.spacingUnit}`,
          sample: (
            <span
              className="block h-3 rounded-sm bg-primary"
              style={{ width: `calc(${THEME.spacingUnit} * ${step})` }}
            />
          ),
        }))}
      />
    </FoundationSection>
  ),
};

export const Breakpoints: Story = {
  render: () => (
    <div>
      <FoundationSection title="Breakpoints" note="A prefix applies from this width up.">
        <FoundationRows
          rows={THEME.breakpoints.map((step) => ({
            name: `${step.key}:`,
            value: `min-width ${step.value}`,
          }))}
        />
      </FoundationSection>
      <FoundationSection title="Container widths" note="max-w-* caps a column.">
        <FoundationRows
          rows={THEME.containers.map((step) => ({ name: `max-w-${step.key}`, value: step.value }))}
        />
      </FoundationSection>
    </div>
  ),
};
