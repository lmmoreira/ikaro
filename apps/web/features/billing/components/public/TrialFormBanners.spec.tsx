// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TrialFormBanners } from './TrialFormBanners';

function renderBanners(props: Partial<React.ComponentProps<typeof TrialFormBanners>> = {}) {
  const onDismiss = vi.fn();
  renderWithIntl(
    <TrialFormBanners
      error={null}
      phase="idle"
      waitSeconds={0}
      onDismiss={onDismiss}
      talkToUsHref="/ikaro/booking"
      {...props}
    />,
  );
  return { onDismiss };
}

describe('TrialFormBanners', () => {
  it('shows nothing while the form is idle and has no error', () => {
    renderBanners();

    expect(screen.queryByTestId('trial-form-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-unavailable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-rate-limited')).not.toBeInTheDocument();
    expect(screen.queryByTestId('trial-failed')).not.toBeInTheDocument();
  });

  it('shows the form error', () => {
    renderBanners({ error: 'Corrija os campos destacados.' });

    expect(screen.getByTestId('trial-form-banner')).toHaveTextContent(
      'Corrija os campos destacados.',
    );
  });

  it('stays generic on an ambiguous trial refusal: no discard guidance, no slug (UC-127 A3)', () => {
    renderBanners({ phase: 'trial-unavailable' });

    const banner = screen.getByTestId('trial-unavailable');
    expect(banner).not.toHaveTextContent(/Descartar|descartar/);
    expect(banner.innerHTML).not.toContain('tenantSlug');
  });

  it('names both causes of the trial refusal and offers to talk to us (the 409)', () => {
    renderBanners({ phase: 'trial-unavailable' });

    const banner = screen.getByTestId('trial-unavailable');
    expect(banner).toHaveTextContent('Não foi possível iniciar o teste com estes dados.');
    expect(banner).toHaveTextContent('para este CPF ou CNPJ, ou para a sua conta Google');
    expect(screen.getByRole('link', { name: 'fale com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );
  });

  it('ends the trial refusal at the tax id check when there is no owner page to link to', () => {
    renderBanners({ phase: 'trial-unavailable', talkToUsHref: null });

    expect(screen.getByTestId('trial-unavailable')).not.toHaveTextContent('Se estiver correto');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the rate-limit wait, with the seconds when it has them', () => {
    renderBanners({ phase: 'rate-limited', waitSeconds: 30 });

    expect(screen.getByTestId('trial-rate-limited')).toHaveTextContent('30');
  });

  it('lets the visitor close the "could not finish" notice to try again', () => {
    const { onDismiss } = renderBanners({ phase: 'failed' });

    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(onDismiss).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'fale com a gente' })).toBeInTheDocument();
  });
});
