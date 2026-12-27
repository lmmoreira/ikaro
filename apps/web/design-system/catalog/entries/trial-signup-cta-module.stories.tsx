import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { TrialSignupCtaModuleData } from '@ikaro/types';
import { TrialSignupCtaModule } from '@/shells/hotsite/components/TrialSignupCtaModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './trial-signup-cta-module.entry';

const meta = {
  title: 'Components/Trial signup CTA module',
  component: TrialSignupCtaModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof TrialSignupCtaModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

function data(overrides: Partial<TrialSignupCtaModuleData> = {}): TrialSignupCtaModuleData {
  return {
    variant: 'centered',
    title: 'Teste o Ikaro grátis por 14 dias',
    subtitle: 'Agenda, fidelidade e hotsite no mesmo lugar, sem cartão de crédito.',
    ctaLabel: 'Começar teste grátis',
    ...overrides,
  };
}

function Cta({
  overrides,
}: {
  readonly overrides?: Partial<TrialSignupCtaModuleData>;
}): React.JSX.Element {
  return <TrialSignupCtaModule data={data(overrides)} />;
}

function AllVariants(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Cta />
      <Cta overrides={{ variant: 'left-aligned' }} />
      <Cta overrides={{ subtitle: undefined }} />
    </div>
  );
}

export const Centered: Story = {
  render: () => (
    <BrandedFrame>
      <Cta />
    </BrandedFrame>
  ),
};

export const LeftAligned: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ variant: 'left-aligned' }} />
    </BrandedFrame>
  ),
};

export const WithoutSubtitle: Story = {
  render: () => (
    <BrandedFrame>
      <Cta overrides={{ subtitle: undefined }} />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllVariants />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
