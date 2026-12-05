// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { createBillingFormatters } from '../model/billing-format';
import { ConfirmPlanPrompt } from './ConfirmPlanPrompt';

const f = createBillingFormatters({
  locale: 'pt-BR',
  dateFormat: 'DD/MM/YYYY',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
});

describe('ConfirmPlanPrompt', () => {
  it('says the first charge waits for the confirmation and when it is confirmed for them', async () => {
    const { container } = renderWithIntl(<ConfirmPlanPrompt fallbackAt="2026-11-01" f={f} />);

    const prompt = screen.getByTestId('billing-plan-confirm-prompt');
    expect(prompt).toHaveTextContent('Confirme seu plano para gerarmos a primeira cobrança');
    expect(prompt).toHaveTextContent('todos os recursos estão liberados');
    expect(prompt).toHaveTextContent('Se você não confirmar até 01/11/2026');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('leaves the fallback sentence out when there is no fallback day', () => {
    renderWithIntl(<ConfirmPlanPrompt fallbackAt={null} f={f} />);

    expect(screen.getByTestId('billing-plan-confirm-prompt')).not.toHaveTextContent(
      'Se você não confirmar',
    );
  });

  it('speaks English with the English locale', () => {
    renderWithIntl(<ConfirmPlanPrompt fallbackAt="2026-11-01" f={f} />, { locale: 'en' });

    expect(screen.getByTestId('billing-plan-confirm-prompt')).toHaveTextContent(
      'Confirm your plan so we can issue the first charge',
    );
  });
});
