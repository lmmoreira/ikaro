import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { ANIMATIONS, DURATIONS, THEME, TRANSITIONS, entry } from './foundation-motion.entry';

const meta = {
  title: 'Foundations/Motion',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div>
      <FoundationSection title="Defaults" note="What a bare transition utility uses.">
        <FoundationRows
          rows={[
            { name: 'default duration', value: THEME.defaultDuration },
            { name: 'default easing', value: THEME.defaultEase },
          ]}
        />
      </FoundationSection>
      <FoundationSection title="Durations in use">
        <FoundationRows rows={DURATIONS.map((item) => ({ name: item.name, detail: item.use }))} />
      </FoundationSection>
      <FoundationSection title="Transitions in use">
        <FoundationRows rows={TRANSITIONS.map((item) => ({ name: item.name, detail: item.use }))} />
      </FoundationSection>
    </div>
  ),
};

export const EasingsAndAnimations: Story = {
  render: () => (
    <div>
      <FoundationSection title="Easings">
        <FoundationRows
          rows={THEME.eases.map((step) => ({ name: `ease-${step.key}`, value: step.value }))}
        />
      </FoundationSection>
      <FoundationSection title="Animations in use">
        <FoundationRows rows={ANIMATIONS.map((item) => ({ name: item.name, detail: item.use }))} />
      </FoundationSection>
    </div>
  ),
};
