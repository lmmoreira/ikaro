import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HotsiteFrame } from '../../shells/hotsite-frame';
import { BrandedFrame, presetStories } from '../branding';
import { SESSION_SLUGS, StubbedSession } from '../hotsite-stubs';
import { entry } from './shell-hotsite.entry';

const meta = {
  title: 'Shells/Hotsite',
  parameters: { catalog: entry, catalogHtml: false, layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj;

function Page(): React.JSX.Element {
  return (
    <p
      className="p-6 text-sm"
      style={{ color: 'var(--ba-text)', backgroundColor: 'var(--ba-background)' }}
    >
      O conteúdo da página do site entra aqui, entre a barra e o rodapé.
    </p>
  );
}

function Frame({ slug }: { readonly slug: string }): React.JSX.Element {
  return (
    <StubbedSession>
      <HotsiteFrame slug={slug}>
        <Page />
      </HotsiteFrame>
    </StubbedSession>
  );
}

function Branded({ slug }: { readonly slug: string }): React.JSX.Element {
  return (
    <BrandedFrame>
      <Frame slug={slug} />
    </BrandedFrame>
  );
}

// The session request never answers: the bar stays on its skeleton.
export const Loading: Story = { render: () => <Branded slug={SESSION_SLUGS.loading} /> };

export const SignedOut: Story = { render: () => <Branded slug={SESSION_SLUGS.signedOut} /> };

export const SignedInCustomer: Story = { render: () => <Branded slug={SESSION_SLUGS.customer} /> };

export const SignedInStaff: Story = { render: () => <Branded slug={SESSION_SLUGS.staff} /> };

const presets = presetStories(() => <Frame slug={SESSION_SLUGS.signedOut} />);
export const ForestSquareOutlineButtons: Story = presets['Forest, square, outline buttons'];
export const SunsetPillFilledButtons: Story = presets['Sunset, pill, filled buttons'];
