import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { BODY_FONT_STACK, SANS_STACK, THEME, entry } from './foundation-typography.entry';

const meta = {
  title: 'Foundations/Typography',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div>
      <FoundationSection
        title="Font stack"
        note="The family the body draws; the dashboard inherits it."
      >
        <FoundationRows
          rows={[
            { name: 'body font-family', value: BODY_FONT_STACK },
            {
              name: '--font-sans',
              detail: 'The system stack, pinned in globals.css.',
              value: SANS_STACK,
            },
          ]}
        />
      </FoundationSection>
      <FoundationSection title="Type scale" note="Size and line height of each text-* utility.">
        <FoundationRows
          rows={THEME.type.map((step) => ({
            name: `text-${step.key}`,
            detail: `${step.size} / ${step.lineHeight}`,
            sample: <span style={{ fontSize: step.size, lineHeight: step.lineHeight }}>Aa</span>,
          }))}
        />
      </FoundationSection>
    </div>
  ),
};

export const WeightsAndLeading: Story = {
  render: () => (
    <div>
      <FoundationSection title="Weights">
        <FoundationRows
          rows={THEME.fontWeights.map((weight) => ({
            name: `font-${weight.key}`,
            value: weight.value,
            sample: <span style={{ fontWeight: Number(weight.value) }}>Aa</span>,
          }))}
        />
      </FoundationSection>
      <FoundationSection title="Line heights">
        <FoundationRows
          rows={THEME.leadings.map((leading) => ({
            name: `leading-${leading.key}`,
            value: leading.value,
          }))}
        />
      </FoundationSection>
      <FoundationSection title="Letter spacing">
        <FoundationRows
          rows={THEME.trackings.map((tracking) => ({
            name: `tracking-${tracking.key}`,
            value: tracking.value,
          }))}
        />
      </FoundationSection>
    </div>
  ),
};

export const Truncation: Story = {
  render: () => (
    <FoundationSection
      title="Truncation"
      note="One line is cut with truncate on an element that can shrink (min-w-0). Several lines are cut with line-clamp-N on the same rule; the sample shows one line because the catalog's reflow check treats a box that hides overflow as clipped content."
    >
      <div className="rounded-lg border border-border bg-card p-3">
        <p className="w-56 max-w-full truncate text-sm text-foreground">
          Lavagem completa com cera e higienização interna
        </p>
      </div>
    </FoundationSection>
  ),
};
