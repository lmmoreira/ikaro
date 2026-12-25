import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import * as lucide from 'lucide-react';
import { FoundationRows, FoundationSection } from '../foundations/foundation-sheet';
import { ICONS, ICON_SIZES, INLINE_SVG_FILES, entry } from './foundation-iconography.entry';

const meta = {
  title: 'Foundations/Iconography',
  parameters: { catalog: entry },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const library = lucide as unknown as Record<
  string,
  React.ComponentType<{ className?: string; style?: React.CSSProperties }>
>;

export const Default: Story = {
  render: () => (
    <FoundationSection title="Icons in use" note="Every lucide-react icon the app imports.">
      <FoundationRows
        rows={ICONS.map((icon) => {
          const Icon = library[icon.name];
          return {
            name: icon.name,
            detail: icon.use,
            sample: Icon ? <Icon className="h-4 w-4 text-foreground" /> : undefined,
          };
        })}
      />
    </FoundationSection>
  ),
};

export const Sizes: Story = {
  render: () => {
    const Icon = library.Search;
    return (
      <FoundationSection title="Icon sizes" note="Drawn with h-N w-N.">
        <FoundationRows
          rows={ICON_SIZES.map((item) => ({
            name: item.size,
            detail: item.use,
            sample: (
              <Icon className="text-foreground" style={{ width: item.size, height: item.size }} />
            ),
          }))}
        />
      </FoundationSection>
    );
  },
};

export const InlineSvg: Story = {
  render: () => (
    <FoundationSection
      title="Inline SVG"
      note="Files that draw an inline <svg> where lucide-react has no icon."
    >
      <FoundationRows rows={INLINE_SVG_FILES.map((file) => ({ name: file }))} />
    </FoundationSection>
  ),
};
