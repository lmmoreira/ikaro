import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ContactModuleData, HotsiteBusinessInfoResponse } from '@ikaro/types';
import { ContactModule } from '@/shells/hotsite/components/ContactModule';
import { BrandedFrame, presetStories } from '../branding';
import { entry } from './contact-module.entry';

const meta = {
  title: 'Components/Contact module',
  component: ContactModule,
  parameters: { catalog: entry },
} satisfies Meta<typeof ContactModule>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const BUSINESS: HotsiteBusinessInfoResponse = {
  phone: '(11) 98765-4321',
  email: 'contato@lavarapido.com.br',
  address: {
    street: 'Av. Paulista',
    number: '1000',
    complement: 'Loja 2',
    neighborhood: 'Bela Vista',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '01310-100',
  },
  socialLinks: {
    whatsapp: '5511987654321',
    instagram: 'https://instagram.com/lavarapido',
    facebook: 'https://facebook.com/lavarapido',
  },
};

// The map embeds a remote page, so no story turns it on.
function data(overrides: Partial<ContactModuleData> = {}): ContactModuleData {
  return {
    eyebrow: 'Fale com a gente',
    title: 'Onde nos encontrar',
    showAddress: true,
    showPhone: true,
    showWhatsapp: true,
    showEmail: true,
    showMap: false,
    displayStyle: 'list',
    ...overrides,
  };
}

function Contact({
  overrides,
  business = BUSINESS,
}: {
  readonly overrides?: Partial<ContactModuleData>;
  readonly business?: HotsiteBusinessInfoResponse;
}): React.JSX.Element {
  return <ContactModule data={data(overrides)} business={business} slug="lava-rapido" />;
}

function AllStyles(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Contact />
      <Contact overrides={{ displayStyle: 'icon-cards' }} />
    </div>
  );
}

export const List: Story = {
  render: () => (
    <BrandedFrame>
      <Contact />
    </BrandedFrame>
  ),
};

export const IconCards: Story = {
  render: () => (
    <BrandedFrame>
      <Contact overrides={{ displayStyle: 'icon-cards' }} />
    </BrandedFrame>
  ),
};

export const CustomWhatsappLabel: Story = {
  render: () => (
    <BrandedFrame>
      <Contact overrides={{ displayStyle: 'icon-cards', whatsappCtaLabel: 'Chamar no WhatsApp' }} />
    </BrandedFrame>
  ),
};

export const OnlyPhoneAndWhatsapp: Story = {
  render: () => (
    <BrandedFrame>
      <Contact
        overrides={{
          showAddress: false,
          showEmail: false,
          showInstagram: false,
          showFacebook: false,
        }}
      />
    </BrandedFrame>
  ),
};

export const MissingBusinessDetailsAreHidden: Story = {
  render: () => (
    <BrandedFrame>
      <Contact
        overrides={{ displayStyle: 'icon-cards' }}
        business={{ phone: null, email: BUSINESS.email, address: null, socialLinks: null }}
      />
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStyles />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
