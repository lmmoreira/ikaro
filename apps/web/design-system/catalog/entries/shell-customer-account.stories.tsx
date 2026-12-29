import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CustomerFrame, SamplePage } from '../shell-frames';
import { entry } from './shell-customer-account.entry';

const meta = {
  title: 'Shells/Customer account',
  parameters: {
    catalog: entry,
    catalogHtml: false,
    layout: 'fullscreen',
    nextjs: { navigation: { pathname: '/lava-rapido/my-account' } },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const Home: Story = { render: () => <CustomerFrame /> };

export const Bookings: Story = {
  parameters: { nextjs: { navigation: { pathname: '/lava-rapido/my-account/bookings' } } },
  render: () => (
    <CustomerFrame>
      <SamplePage title="Meus agendamentos" heading />
    </CustomerFrame>
  ),
};

export const Loyalty: Story = {
  parameters: { nextjs: { navigation: { pathname: '/lava-rapido/my-account/loyalty' } } },
  render: () => (
    <CustomerFrame>
      <SamplePage title="Fidelidade" heading />
    </CustomerFrame>
  ),
};

// A booking opened from the list: not a tab route, so no bottom bar.
export const DrillDown: Story = {
  parameters: {
    nextjs: { navigation: { pathname: '/lava-rapido/my-account/bookings/booking-1' } },
  },
  render: () => (
    <CustomerFrame>
      <SamplePage title="Detalhe do agendamento" heading />
    </CustomerFrame>
  ),
};
