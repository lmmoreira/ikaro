import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { LeadFormModuleData } from '@ikaro/types';
import { LeadFormModule } from '@/shells/hotsite/components/LeadFormModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './lead-form-module.entry';

const meta = {
  title: 'Components/Lead form module',
  component: LeadFormModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof LeadFormModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

// A tiny inline SVG, so the catalog needs no network.
const PHOTO =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='500'%3E%3Crect width='800' height='500' fill='%2394a3b8'/%3E%3Ccircle cx='400' cy='250' r='120' fill='white' fill-opacity='0.4'/%3E%3C/svg%3E";

function data(overrides: Partial<LeadFormModuleData> = {}): LeadFormModuleData {
  return {
    variant: 'centered',
    eyebrow: 'Sem compromisso',
    title: 'Quer um orçamento para a sua frota?',
    subtitle: 'Responda algumas perguntas e retornamos no mesmo dia.',
    ctaLabel: 'Pedir orçamento',
    bgStyle: 'primary',
    ...overrides,
  };
}

function LeadForm({
  overrides,
}: {
  readonly overrides?: Partial<LeadFormModuleData>;
}): React.JSX.Element {
  return <LeadFormModule data={data(overrides)} slug="lava-rapido" />;
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <LeadForm />
      <LeadForm overrides={{ variant: 'left-aligned', backgroundImageUrl: PHOTO }} />
      <LeadForm overrides={{ bgStyle: 'background' }} />
    </div>
  );
}

export const Centered: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm />
    </BrandedFrame>
  ),
};

export const CenteredOnPageBackground: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm overrides={{ bgStyle: 'background' }} />
    </BrandedFrame>
  ),
};

export const LeftAligned: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm overrides={{ variant: 'left-aligned' }} />
    </BrandedFrame>
  ),
};

export const LeftAlignedWithPhoto: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm overrides={{ variant: 'left-aligned', backgroundImageUrl: PHOTO }} />
    </BrandedFrame>
  ),
};

export const Immersive: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm overrides={{ variant: 'immersive', backgroundImageUrl: PHOTO }} />
    </BrandedFrame>
  ),
};

export const WithoutSubtitle: Story = {
  render: () => (
    <BrandedFrame>
      <LeadForm overrides={{ subtitle: undefined }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
