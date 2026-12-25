import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection, Swatch } from '../foundations/foundation-sheet';
import { HOTSITE, entry } from './foundation-hotsite-colour.entry';

const meta = {
  title: 'Foundations/Hotsite colour',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const isColour = (value: string): boolean => /^#[0-9a-f]{3,8}$/i.test(value);

export const Default: Story = {
  render: () => (
    <FoundationSection
      title="Hotsite colour tokens"
      note="The defaults of a new tenant, derived by applyBranding(). Used in the hotsite tree only."
    >
      <FoundationRows
        rows={HOTSITE.tokens.map((token) => ({
          name: token.name,
          value: token.value,
          sample: isColour(token.value) ? <Swatch colour={token.value} /> : undefined,
        }))}
      />
    </FoundationSection>
  ),
};

export const ShapeAndSpacing: Story = {
  render: () => (
    <div>
      <FoundationSection title="Hotsite radius" note="--ba-radius, one value per editor choice.">
        <FoundationRows
          rows={HOTSITE.radius.map((reading) => ({ name: reading.choice, value: reading.value }))}
        />
      </FoundationSection>
      <FoundationSection
        title="Hotsite section spacing"
        note="--ba-section-py, the vertical padding of a section."
      >
        <FoundationRows
          rows={HOTSITE.sectionSpacing.map((reading) => ({
            name: reading.choice,
            value: reading.value,
          }))}
        />
      </FoundationSection>
      <FoundationSection title="Hotsite shadow" note="--ba-shadow.">
        <FoundationRows
          rows={HOTSITE.shadow.map((reading) => ({ name: reading.choice, value: reading.value }))}
        />
      </FoundationSection>
    </div>
  ),
};

export const Fonts: Story = {
  render: () => (
    <FoundationSection
      title="Hotsite fonts"
      note="The families a tenant can choose and the variable each loads."
    >
      <FoundationRows
        rows={HOTSITE.fonts.map((font) => ({ name: font.family, value: font.variable }))}
      />
    </FoundationSection>
  ),
};
