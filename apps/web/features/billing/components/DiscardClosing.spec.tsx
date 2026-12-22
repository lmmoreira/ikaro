// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { DiscardClosing } from './DiscardClosing';

vi.mock('@/shared/lib/runtime-env/public-env', () => ({
  getPublicEnv: () => 'https://bff.example.test',
}));

const CLOSING = {
  purgeAt: '2026-12-23T14:30:00.000Z',
  currency: 'BRL',
  timezone: 'America/Sao_Paulo',
};

describe('DiscardClosing', () => {
  it('states the erase date from the response in the subscription zone, and that the discard can still be undone', () => {
    renderWithIntl(
      <DiscardClosing {...CLOSING} tenantName="Lavacar BeloAuto" tenantSlug="lavacar" />,
    );

    const when = screen.getByTestId('discard-closing-when');
    expect(when).toHaveTextContent('Lavacar BeloAuto');
    expect(when).toHaveTextContent('23/12/2026');
    expect(when).not.toHaveTextContent('não pode ser desfeito');
    expect(screen.getByTestId('discard-closing-undo')).toHaveTextContent(
      'ainda pode desfazer o descarte',
    );
    expect(screen.getByTestId('discard-closing')).toHaveTextContent('por até 7 dias');
  });

  it('offers only a sign-out link as the way on', () => {
    renderWithIntl(<DiscardClosing {...CLOSING} tenantName="Lavacar" tenantSlug="lavacar" />);

    expect(screen.getByTestId('discard-sign-out')).toHaveAttribute(
      'href',
      'https://bff.example.test/auth/logout?tenantSlug=lavacar',
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('words the date line without a name when the session carries none, in English too', () => {
    renderWithIntl(<DiscardClosing {...CLOSING} tenantName="" tenantSlug="lavacar" />, {
      locale: 'en',
    });

    expect(screen.getByTestId('discard-closing-when')).toHaveTextContent(
      'The data will be erased in the first daily run from',
    );
    expect(screen.getByTestId('discard-closing-undo')).toHaveTextContent('open Subscription');
  });

  it('never promises an e-mail (named)', () => {
    renderWithIntl(<DiscardClosing {...CLOSING} tenantName="Lavacar" tenantSlug="lavacar" />);

    expect(document.body.textContent).not.toMatch(/e-?mail/i);
  });
});
