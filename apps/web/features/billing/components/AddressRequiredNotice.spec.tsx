// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { makeBillingSummary } from '../test/billing-test-data';
import { AddressRequiredNotice } from './AddressRequiredNotice';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});

describe('AddressRequiredNotice', () => {
  it('says when the trial ends and that nothing else is required until then', () => {
    renderWithIntl(
      <AddressRequiredNotice
        f={f}
        summary={makeBillingSummary({
          status: 'TRIALING',
          trialEndsAt: '2026-11-04T03:00:00.000Z',
          addressRequired: true,
        })}
      />,
    );

    const notice = screen.getByTestId('billing-notice-address-required');
    expect(notice).toHaveTextContent('Informe o endereço completo da empresa');
    expect(notice).toHaveTextContent('04/11/2026');
    expect(notice).toHaveTextContent('Nada mais é exigido');
  });

  it('leaves the trial line out once the account is no longer in its trial', () => {
    renderWithIntl(<AddressRequiredNotice f={f} summary={makeBillingSummary()} />);

    expect(screen.getByTestId('billing-notice-address-required')).not.toHaveTextContent(
      'teste termina',
    );
  });

  it('has no button where the form is already in front of the manager', () => {
    renderWithIntl(<AddressRequiredNotice f={f} summary={makeBillingSummary()} />);

    expect(screen.queryByTestId('billing-address-required-action')).toBeNull();
  });

  it('offers a button that opens the Dados tab', async () => {
    const onFill = vi.fn();
    renderWithIntl(<AddressRequiredNotice f={f} summary={makeBillingSummary()} onFill={onFill} />);

    await userEvent.click(screen.getByTestId('billing-address-required-action'));

    expect(onFill).toHaveBeenCalledOnce();
  });

  it('has no accessibility violations with the button', async () => {
    const { container } = renderWithIntl(
      <AddressRequiredNotice f={f} summary={makeBillingSummary()} onFill={vi.fn()} />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it('is in English too', () => {
    renderWithIntl(<AddressRequiredNotice f={f} summary={makeBillingSummary()} />, {
      locale: 'en',
    });

    expect(screen.getByTestId('billing-notice-address-required')).toHaveTextContent(
      "Add your company's full address",
    );
  });
});
