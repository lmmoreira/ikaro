// @vitest-environment jsdom
import enMessages from '@ikaro/i18n/locales/en/web.json';
import ptBRMessages from '@ikaro/i18n/locales/pt-BR/web.json';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import {
  CustomerTopbarStatusProvider,
  useCustomerTopbarStatus,
} from './customer-topbar-status-context';
import { useCustomerBackToBookings, useCustomerTopbarBack } from './use-customer-topbar-back';

interface PageProps {
  readonly href: string;
  readonly label: string;
}

function Page({ href, label }: PageProps): null {
  useCustomerTopbarBack(href, label);
  return null;
}

function Probe(): React.JSX.Element {
  const status = useCustomerTopbarStatus();
  return (
    <p data-testid="probe">
      {status?.backHrefOverride ?? 'href-none'}|{status?.backLabelOverride ?? 'label-none'}
    </p>
  );
}

function renderPage(page: React.JSX.Element | null) {
  const tree = (node: React.JSX.Element | null) => (
    <CustomerTopbarStatusProvider>
      <Probe />
      {node}
    </CustomerTopbarStatusProvider>
  );
  const view = render(tree(page));
  return { rerenderPage: (node: React.JSX.Element | null) => view.rerender(tree(node)) };
}

describe('useCustomerTopbarBack', () => {
  it('sets the back href and label', () => {
    renderPage(<Page href="/lavacar-bh/my-account/bookings" label="Agendamentos" />);

    expect(screen.getByTestId('probe')).toHaveTextContent(
      '/lavacar-bh/my-account/bookings|Agendamentos',
    );
  });

  it('clears both when the page unmounts', () => {
    const { rerenderPage } = renderPage(
      <Page href="/lavacar-bh/my-account/bookings" label="Agendamentos" />,
    );

    rerenderPage(null);

    expect(screen.getByTestId('probe')).toHaveTextContent('href-none|label-none');
  });

  it('replaces the back when the href changes', () => {
    const { rerenderPage } = renderPage(<Page href="/a" label="A" />);

    rerenderPage(<Page href="/b" label="B" />);

    expect(screen.getByTestId('probe')).toHaveTextContent('/b|B');
  });

  it('replaces the label when only the label changes', () => {
    const { rerenderPage } = renderPage(<Page href="/a" label="Bookings" />);

    rerenderPage(<Page href="/a" label="Agendamentos" />);

    expect(screen.getByTestId('probe')).toHaveTextContent('/a|Agendamentos');
  });

  it('does nothing outside the customer shell provider', () => {
    const { container } = render(<Page href="/a" label="A" />);

    expect(container).toBeEmptyDOMElement();
  });
});

function BackToBookingsPage(): null {
  useCustomerBackToBookings('lavacar-bh');
  return null;
}

describe('useCustomerBackToBookings', () => {
  it.each([
    ['pt-BR', ptBRMessages, 'Agendamentos'],
    ['en', enMessages, 'Bookings'],
  ])('points to the tenant bookings tab, labelled in %s', (locale, messages, label) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <CustomerTopbarStatusProvider>
          <Probe />
          <BackToBookingsPage />
        </CustomerTopbarStatusProvider>
      </NextIntlClientProvider>,
    );

    expect(screen.getByTestId('probe')).toHaveTextContent(
      `/lavacar-bh/my-account/bookings|${label}`,
    );
  });
});
