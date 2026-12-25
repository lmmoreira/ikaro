import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ColourGroup } from '../foundations/colour';
import {
  FoundationRows,
  FoundationSection,
  Swatch,
  type FoundationRow,
} from '../foundations/foundation-sheet';
import { ABSENT_COLOUR_ROLES, COLOUR_ROWS, entry } from './foundation-colour.entry';

const meta = {
  title: 'Foundations/Colour',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const GROUPS: readonly ColourGroup[] = [
  'brand',
  'neutral',
  'surface',
  'border and focus',
  'semantic',
  'sidebar',
];

function originText(origin: (typeof COLOUR_ROWS)[number]['origin']): string {
  if (origin.kind === 'palette') return `Tailwind ${origin.step}`;
  if (origin.kind === 'tuned') return `tuned from ${origin.nearest} for contrast`;
  return 'literal, not a palette step';
}

export const Default: Story = {
  render: () => (
    <div>
      {GROUPS.map((group) => {
        const rows: FoundationRow[] = COLOUR_ROWS.filter((row) => row.group === group).map(
          (row) => ({
            name: row.token,
            detail: `${row.use} Origin: ${originText(row.origin)}. Utility: ${row.utility}.`,
            value: row.value,
            sample: <Swatch colour={`var(${row.token})`} />,
          }),
        );
        return (
          <FoundationSection
            key={group}
            title={`Colour: ${group}`}
            note="Used in the dashboard, the customer account and the feature screens; never in the tenant hotsite."
          >
            <FoundationRows rows={rows} />
          </FoundationSection>
        );
      })}
    </div>
  ),
};

export const MissingRoles: Story = {
  render: () => (
    <FoundationSection
      title="Roles that do not exist"
      note="No token, so no screen uses one; asking for a new role is a design decision."
    >
      <FoundationRows
        rows={ABSENT_COLOUR_ROLES.map((text) => ({
          name: text.split(':')[0],
          detail: text.split(': ')[1],
        }))}
      />
    </FoundationSection>
  ),
};
