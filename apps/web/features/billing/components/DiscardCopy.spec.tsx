// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { DiscardCopy } from './DiscardCopy';

describe('DiscardCopy', () => {
  it.each([
    ['pt-BR', 'O que será apagado', 'O que fica', 'irreversível', 'por até 7 dias'],
    ['en', 'What will be erased', 'What stays', 'irreversible', 'for up to 7 days'],
  ])(
    'states what is erased, what stays and the 7-day copies in %s',
    (locale, erased, kept, irreversible, residual) => {
      renderWithIntl(<DiscardCopy tenantName="Lavacar BeloAuto" tenantSlug="lavacar-beloauto" />, {
        locale,
      });

      expect(screen.getByRole('heading', { name: erased })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: kept })).toBeInTheDocument();
      expect(screen.getByTestId('discard-timing')).toHaveTextContent(irreversible);
      expect(screen.getByTestId('discard-timing')).toHaveTextContent(residual);
      expect(screen.getByTestId('discard-erased')).toHaveTextContent('Lavacar BeloAuto');
      expect(screen.getByTestId('discard-after')).toHaveTextContent('lavacar-beloauto');
    },
  );

  it.each([
    ['pt-BR', 'cancela a exclusão', 'bloqueio original'],
    ['en', 'cancels the deletion', 'original block'],
  ])(
    'says the discard can be undone until the deletion starts, and that it does not restart the wait, in %s',
    (locale, undo, original) => {
      renderWithIntl(<DiscardCopy tenantName="Lavacar" tenantSlug="lavacar" />, { locale });

      expect(screen.getByTestId('discard-undo')).toHaveTextContent(undo);
      expect(screen.getByTestId('discard-timing')).toHaveTextContent(original);
    },
  );

  it('never promises an e-mail (named)', () => {
    renderWithIntl(<DiscardCopy tenantName="Lavacar BeloAuto" tenantSlug="lavacar" />);

    expect(document.body.textContent).not.toMatch(/e-?mail/i);
  });

  it('words the first line without a name when the session carries none', () => {
    renderWithIntl(<DiscardCopy tenantName="" tenantSlug="lavacar" />);

    expect(screen.getByTestId('discard-erased')).toHaveTextContent('O negócio e o hotsite');
  });
});
