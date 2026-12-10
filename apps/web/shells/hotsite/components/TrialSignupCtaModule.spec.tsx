// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { axe } from '@/axe-helper';
import { describe, expect, it } from 'vitest';
import type { TrialSignupCtaModuleData } from '@ikaro/types';
import { TrialSignupCtaModule } from './TrialSignupCtaModule';

function makeData(overrides?: Partial<TrialSignupCtaModuleData>): TrialSignupCtaModuleData {
  return {
    title: 'Teste grátis por 14 dias',
    ctaLabel: 'Testar grátis por 14 dias',
    ...overrides,
  };
}

const TOKENS = {
  '--ba-section-bg': '#112233',
  '--ba-section-text': '#ffffff',
  '--ba-section-card-bg': '#223344',
  '--ba-section-divider': '#334455',
} as const;

function sectionOf(container: HTMLElement): HTMLElement {
  const section = container.querySelector<HTMLElement>('section#trial-signup');
  if (!section) throw new Error('section#trial-signup not rendered');
  return section;
}

describe('TrialSignupCtaModule', () => {
  it('renders the title and a link to /ikaro-trial with the saved label', () => {
    render(<TrialSignupCtaModule data={makeData()} />);

    expect(screen.getByRole('heading', { name: 'Teste grátis por 14 dias' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Testar grátis por 14 dias' })).toHaveAttribute(
      'href',
      '/ikaro-trial',
    );
  });

  it('renders the subtitle only when one is provided', () => {
    const { rerender } = render(<TrialSignupCtaModule data={makeData()} />);
    expect(screen.queryByTestId('trial-signup-cta-subtitle')).not.toBeInTheDocument();

    rerender(<TrialSignupCtaModule data={makeData({ subtitle: 'Sem cartão de crédito' })} />);
    expect(screen.getByTestId('trial-signup-cta-subtitle')).toHaveTextContent(
      'Sem cartão de crédito',
    );
  });

  it('centres the text by default and left-aligns it on the left-aligned variant', () => {
    const { container, rerender } = render(<TrialSignupCtaModule data={makeData()} />);
    expect(sectionOf(container)).toHaveAttribute('data-variant', 'centered');
    expect(screen.getByRole('heading').parentElement).toHaveClass('text-center');

    rerender(<TrialSignupCtaModule data={makeData({ variant: 'left-aligned' })} />);
    expect(sectionOf(container)).toHaveAttribute('data-variant', 'left-aligned');
    expect(screen.getByRole('heading').parentElement).toHaveClass('text-left');
  });

  it('paints the secondary band while no section surface is set, and never the page background', () => {
    const { container } = render(<TrialSignupCtaModule data={makeData()} />);

    const section = sectionOf(container);
    expect(section.style.backgroundColor).toBe('var(--ba-secondary)');
    expect(section.outerHTML).not.toContain('--ba-background');
  });

  it('follows the section surface tokens once presentation.surface is set', () => {
    const { container } = render(
      <TrialSignupCtaModule
        data={makeData()}
        presentation={{ surface: 'primary' }}
        sectionTokens={TOKENS}
      />,
    );

    const section = sectionOf(container);
    expect(section.style.backgroundColor).toBe('var(--ba-section-bg)');
    expect(section.style.getPropertyValue('--ba-section-bg')).toBe('#112233');
    expect(section.outerHTML).not.toContain('--ba-background');
  });

  it('draws the button from the branded tokens on the default band', () => {
    render(<TrialSignupCtaModule data={makeData()} />);

    const link = screen.getByTestId('trial-signup-cta-link');
    expect(link.style.backgroundColor).toBe('var(--ba-btn-bg)');
    expect(link.style.color).toBe('var(--ba-btn-text)');
  });

  // An outline or ghost branded button is primary-coloured: on a primary section surface it would
  // disappear, so an explicit surface gets the surface inverted instead.
  it('draws the button from the surface tokens, inverted, once a section surface is set', () => {
    render(
      <TrialSignupCtaModule
        data={makeData()}
        presentation={{ surface: 'primary' }}
        sectionTokens={TOKENS}
      />,
    );

    const link = screen.getByTestId('trial-signup-cta-link');
    expect(link.style.backgroundColor).toBe('var(--ba-section-text)');
    expect(link.style.color).toBe('var(--ba-section-bg)');
    expect(link.style.borderColor).toBe('var(--ba-section-text)');
    expect(link.className).not.toContain('--ba-btn-hover-bg');
  });

  it('keeps the copy readable on the default secondary band: derived tokens, no opacity', () => {
    render(<TrialSignupCtaModule data={makeData({ subtitle: 'Sem cartão' })} />);

    expect(screen.getByRole('heading').style.color).toBe(
      'var(--ba-section-text, var(--ba-secondary-text))',
    );
    const subtitle = screen.getByTestId('trial-signup-cta-subtitle');
    expect(subtitle.style.color).toBe('var(--ba-section-text, var(--ba-secondary-muted))');
    expect(subtitle).not.toHaveClass('opacity-80');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <TrialSignupCtaModule data={makeData({ subtitle: 'Sem cartão de crédito' })} />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
