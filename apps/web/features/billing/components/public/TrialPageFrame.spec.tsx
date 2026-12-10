// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import { renderWithIntl } from '@/test-utils';
import { TrialActionRow, TrialButton, TrialPageFrame } from './TrialPageFrame';

describe('TrialPageFrame', () => {
  it('paints the owner background itself and carries the brand and the sign-in link', () => {
    const { container } = renderWithIntl(
      <TrialPageFrame brandName="Ikaro" homeHref="/ikaro">
        <p>conteúdo</p>
      </TrialPageFrame>,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.style.backgroundColor).toBe('var(--ba-background)');
    expect(screen.getByTestId('trial-brand-name')).toHaveTextContent('Ikaro');
    expect(screen.getByRole('link', { name: /Ikaro/ })).toHaveAttribute('href', '/ikaro');
    expect(screen.getByTestId('trial-sign-in')).toHaveAttribute('href', '/dashboard/login');
    expect(screen.getByText('conteúdo')).toBeInTheDocument();
  });

  it('renders in both locales', () => {
    renderWithIntl(
      <TrialPageFrame brandName="Ikaro" homeHref="/ikaro">
        x
      </TrialPageFrame>,
      { locale: 'en' },
    );

    expect(screen.getByTestId('trial-sign-in')).toHaveTextContent('Sign in');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderWithIntl(
      <TrialPageFrame brandName="Ikaro" homeHref="/ikaro">
        <h1>Título</h1>
      </TrialPageFrame>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('TrialButton and TrialActionRow', () => {
  it('draws a primary action in the button tokens and a secondary one on the field border', () => {
    renderWithIntl(
      <TrialActionRow>
        <TrialButton testId="primary">Ir</TrialButton>
        <TrialButton testId="secondary" variant="secondary">
          Voltar
        </TrialButton>
      </TrialActionRow>,
    );

    expect(screen.getByTestId('primary').style.backgroundColor).toBe('var(--ba-btn-bg)');
    expect(screen.getByTestId('secondary').style.borderColor).toBe('var(--ba-field-border)');
  });

  it('gives every action the same size and centres the row', () => {
    const { container } = renderWithIntl(
      <TrialActionRow>
        <TrialButton testId="a">A</TrialButton>
        <TrialButton testId="b" variant="secondary">
          B
        </TrialButton>
      </TrialActionRow>,
    );

    expect(container.firstElementChild).toHaveClass('justify-center', 'flex-wrap');
    expect(screen.getByTestId('a').className).toBe(screen.getByTestId('b').className);
  });

  it('renders a link for an href and a plain anchor for an external one', () => {
    renderWithIntl(
      <>
        <TrialButton testId="internal" href="/ikaro-trial/signup">
          Entrar
        </TrialButton>
        <TrialButton testId="external" href="/v1/auth/google?type=signup" external>
          Google
        </TrialButton>
      </>,
    );

    expect(screen.getByTestId('internal')).toHaveAttribute('href', '/ikaro-trial/signup');
    expect(screen.getByTestId('external')).toHaveAttribute('href', '/v1/auth/google?type=signup');
  });

  it('calls onClick and respects disabled', () => {
    const onClick = vi.fn();
    renderWithIntl(
      <>
        <TrialButton testId="on" onClick={onClick}>
          On
        </TrialButton>
        <TrialButton testId="off" disabled onClick={onClick}>
          Off
        </TrialButton>
      </>,
    );

    fireEvent.click(screen.getByTestId('on'));
    fireEvent.click(screen.getByTestId('off'));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
