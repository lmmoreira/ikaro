import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Card, CardContent } from '@/shared/components/ui/card';
import { LabeledSection } from '@/shared/components/ui/labeled-section';
import { entry } from './labeled-section.entry';

const meta = {
  title: 'Components/Labeled section',
  component: LabeledSection,
  parameters: { catalog: entry },
} satisfies Meta<typeof LabeledSection>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div className="max-w-sm">
      <LabeledSection title="Contato">
        <Card>
          <CardContent className="p-4 text-sm">maria@exemplo.com</CardContent>
        </Card>
      </LabeledSection>
    </div>
  ),
};
