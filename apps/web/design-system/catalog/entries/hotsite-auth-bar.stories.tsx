import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { HotsiteNavigationItem, NavigationModuleData } from '@ikaro/types';
import { HotsiteAuthBar } from '@/shells/hotsite/components/HotsiteAuthBar';
import { HotsiteAuthBarSignedOut } from '@/shells/hotsite/components/HotsiteAuthBarSignedOut';
import { BrandedFrame, presetStories } from '../branding';
import { SESSION_SLUGS, StubbedSession } from '../hotsite-stubs';
import { entry } from './hotsite-auth-bar.entry';

const meta = {
  title: 'Components/Hotsite auth bar',
  component: HotsiteAuthBar,
  parameters: { catalog: entry },
} satisfies Meta<typeof HotsiteAuthBar>;

export default meta;
// Every story renders its own markup, so none takes args.
type Story = StoryObj;

const NAVIGATION: HotsiteNavigationItem[] = [
  { label: 'Início', target: 'home' },
  { label: 'Serviços', target: 'service-list' },
  { label: 'Sobre', target: 'about' },
];

const CTA: NavigationModuleData['cta'] = { label: 'Agendar', target: 'booking-form' };

const TENANT_NAME = 'Lava Rápido';
const SLUG = 'lava-rapido';

function SignedOutBar({
  navigation = NAVIGATION,
  cta = CTA,
}: {
  readonly navigation?: HotsiteNavigationItem[];
  readonly cta?: NavigationModuleData['cta'];
}): React.JSX.Element {
  return (
    <HotsiteAuthBarSignedOut
      slug={SLUG}
      logoUrl=""
      tenantName={TENANT_NAME}
      navigation={navigation}
      navigationCta={cta}
    />
  );
}

function SessionBar({ slug }: { readonly slug: string }): React.JSX.Element {
  return (
    <HotsiteAuthBar
      slug={slug}
      logoUrl=""
      tenantName={TENANT_NAME}
      navigation={NAVIGATION}
      navigationCta={CTA}
    />
  );
}

// One bar per page: a page has a single `banner` landmark, so the gallery shows the fullest state
// under each branding; the signed-in bars are their own stories.
function AllStates(): React.JSX.Element {
  return <SignedOutBar />;
}

export const SignedOut: Story = {
  render: () => (
    <BrandedFrame>
      <SignedOutBar />
    </BrandedFrame>
  ),
};

export const NavigationOnly: Story = {
  render: () => (
    <BrandedFrame>
      <SignedOutBar cta={undefined} />
    </BrandedFrame>
  ),
};

export const WithoutNavigation: Story = {
  render: () => (
    <BrandedFrame>
      <SignedOutBar navigation={[]} cta={undefined} />
    </BrandedFrame>
  ),
};

// The session request never answers: the bar stays on its skeleton.
export const Loading: Story = {
  render: () => (
    <BrandedFrame>
      <StubbedSession>
        <SessionBar slug={SESSION_SLUGS.loading} />
      </StubbedSession>
    </BrandedFrame>
  ),
};

export const SignedInCustomer: Story = {
  parameters: { catalogHtml: false },
  render: () => (
    <BrandedFrame>
      <StubbedSession>
        <SessionBar slug={SESSION_SLUGS.customer} />
      </StubbedSession>
    </BrandedFrame>
  ),
};

export const SignedInStaff: Story = {
  parameters: { catalogHtml: false },
  render: () => (
    <BrandedFrame>
      <StubbedSession>
        <SessionBar slug={SESSION_SLUGS.staff} />
      </StubbedSession>
    </BrandedFrame>
  ),
};

const presets = presetStories(() => <AllStates />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
