import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { FooterModuleData, HotsiteBusinessInfoResponse } from '@ikaro/types';
import { Footer } from '@/shells/hotsite/components/Footer';
import { BrandedFrame, presetStories } from '../branding';
import { PinnedClock } from '../hotsite-stubs';
import { entry } from './footer.entry';

const meta = {
  title: 'Components/Footer',
  component: Footer,
  parameters: { catalog: entry },
} satisfies Meta<typeof Footer>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const BUSINESS: HotsiteBusinessInfoResponse = {
  phone: '+5511999990000',
  email: 'oi@lavarapido.example',
  address: null,
  socialLinks: { whatsapp: '(11) 99999-0000', instagram: null, facebook: null },
};

const BUSINESS_WITHOUT_WHATSAPP: HotsiteBusinessInfoResponse = {
  ...BUSINESS,
  socialLinks: null,
};

function Band({
  data,
  business = BUSINESS,
}: {
  readonly data: FooterModuleData;
  readonly business?: HotsiteBusinessInfoResponse;
}): React.JSX.Element {
  return (
    <Footer
      slug="lava-rapido"
      tenantName="Lava Rápido"
      logoUrl=""
      data={data}
      business={business}
    />
  );
}

// One band per page: a page has a single `contentinfo` landmark, so the gallery shows the fullest
// state under each branding.
function AllStates(): React.JSX.Element {
  return (
    <PinnedClock>
      <Band
        data={{ tagline: 'Seu carro brilhando', copyrightNote: 'Todos os direitos reservados.' }}
      />
    </PinnedClock>
  );
}

export const WithTaglineAndWhatsapp: Story = {
  render: () => (
    <BrandedFrame>
      <PinnedClock>
        <Band
          data={{ tagline: 'Seu carro brilhando', copyrightNote: 'Todos os direitos reservados.' }}
        />
      </PinnedClock>
    </BrandedFrame>
  ),
};

export const WithoutWhatsapp: Story = {
  render: () => (
    <BrandedFrame>
      <PinnedClock>
        <Band data={{ tagline: 'Seu carro brilhando', showWhatsapp: false }} business={BUSINESS} />
      </PinnedClock>
    </BrandedFrame>
  ),
};

export const NameOnly: Story = {
  render: () => (
    <BrandedFrame>
      <PinnedClock>
        <Band data={{}} business={BUSINESS_WITHOUT_WHATSAPP} />
      </PinnedClock>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
