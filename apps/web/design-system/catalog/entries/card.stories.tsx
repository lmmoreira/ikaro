import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Card, CardContent, CardHeader } from '@/shared/components/ui/card';
import { entry } from './card.entry';

const meta = {
  title: 'Components/Card',
  component: Card,
  parameters: { catalog: entry },
} satisfies Meta<typeof Card>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

export const Plain: Story = {
  render: () => (
    <Card className="max-w-sm">
      <CardContent className="p-5">Os horários são salvos para toda a semana.</CardContent>
    </Card>
  ),
};

export const WithHeader: Story = {
  render: () => (
    <Card className="max-w-sm">
      <CardHeader>
        <h2 className="text-sm font-semibold text-foreground">Horário de funcionamento</h2>
      </CardHeader>
      <CardContent>Segunda a sexta, das 8h às 18h.</CardContent>
    </Card>
  ),
};
