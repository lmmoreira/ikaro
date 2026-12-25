import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { THEME, entry } from './foundation-shape-elevation.entry';

const meta = {
  title: 'Foundations/Shape and elevation',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const BORDERS = [
  { name: 'border-border', detail: 'A card edge or a divider.', className: 'border-border' },
  {
    name: 'border-input',
    detail: 'A field edge, 3:1 against the page.',
    className: 'border-input',
  },
  { name: 'border-border-strong', detail: 'A hovered edge.', className: 'border-border-strong' },
  { name: 'border-destructive', detail: 'An invalid field edge.', className: 'border-destructive' },
];

export const Default: Story = {
  render: () => (
    <div>
      <FoundationSection title="Radius">
        <FoundationRows
          rows={THEME.radii.map((step) => ({
            name: `rounded-${step.key}`,
            value: step.value,
            sample: (
              <span
                className="block h-8 w-8 border border-input bg-muted"
                style={{ borderRadius: step.value }}
              />
            ),
          }))}
        />
      </FoundationSection>
      <FoundationSection
        title="Shadow"
        note="shadow-sm is the resting lift of buttons, fields and cards; larger shadows are for what floats."
      >
        <FoundationRows
          rows={THEME.shadows.map((step) => ({
            name: `shadow-${step.key}`,
            value: step.value,
            sample: (
              <span
                className="block h-8 w-8 rounded-md bg-card"
                style={{ boxShadow: step.value }}
              />
            ),
          }))}
        />
      </FoundationSection>
    </div>
  ),
};

export const Borders: Story = {
  render: () => (
    <FoundationSection title="Borders">
      <FoundationRows
        rows={BORDERS.map((border) => ({
          name: border.name,
          detail: border.detail,
          sample: (
            <span className={`block h-8 w-8 rounded-md border-2 bg-card ${border.className}`} />
          ),
        }))}
      />
    </FoundationSection>
  ),
};

export const FocusRing: Story = {
  render: () => (
    <FoundationSection
      title="Focus ring"
      note="Drawn on keyboard focus only. The sample is not focusable; the controls of Components/Button show it live."
    >
      <FoundationRows
        rows={[
          {
            name: 'focus-visible:ring-1 focus-visible:ring-ring',
            detail:
              'A 1 px ring in --ring (ui/button.tsx), with a transparent outline that forced colors turns visible.',
            sample: <span className="block h-8 w-8 rounded-md bg-card ring-1 ring-ring" />,
          },
        ]}
      />
    </FoundationSection>
  ),
};
