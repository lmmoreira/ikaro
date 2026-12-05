// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { FeatureGate } from './FeatureGate';

describe('FeatureGate', () => {
  it('renders the children when the route feature is entitled', () => {
    renderWithIntl(
      <FeatureGate canBuy talkToUsHref={null} feature="LOYALTY" lockedFeatures={['CHATBOT']}>
        <p>loyalty page</p>
      </FeatureGate>,
    );

    expect(screen.getByText('loyalty page')).toBeInTheDocument();
    expect(screen.queryByTestId('locked-feature-card')).not.toBeInTheDocument();
  });

  it('renders the locked page instead of the children when the route feature is locked', () => {
    renderWithIntl(
      <FeatureGate
        canBuy
        talkToUsHref={null}
        feature="LOYALTY"
        lockedFeatures={['LOYALTY', 'CHATBOT']}
      >
        <p>loyalty page</p>
      </FeatureGate>,
    );

    expect(screen.queryByText('loyalty page')).not.toBeInTheDocument();
    expect(screen.getByTestId('locked-feature-card')).toHaveAttribute('data-feature', 'LOYALTY');
  });

  it('renders the children when nothing is locked (a failed access lookup fails open)', () => {
    renderWithIntl(
      <FeatureGate canBuy talkToUsHref={null} feature="LOYALTY" lockedFeatures={[]}>
        <p>loyalty page</p>
      </FeatureGate>,
    );

    expect(screen.getByText('loyalty page')).toBeInTheDocument();
  });

  it('renders the children for an ungated route even when features are locked', () => {
    renderWithIntl(
      <FeatureGate
        canBuy
        talkToUsHref={null}
        feature={null}
        lockedFeatures={['LOYALTY', 'CHATBOT']}
      >
        <p>entry page</p>
      </FeatureGate>,
    );

    expect(screen.getByText('entry page')).toBeInTheDocument();
  });

  it('hands the buy actions to the locked page of a manager, with "Falar com a gente" when there is a destination', () => {
    renderWithIntl(
      <FeatureGate
        feature="LOYALTY"
        lockedFeatures={['LOYALTY']}
        canBuy
        talkToUsHref="/ikaro/booking"
      >
        <p>loyalty page</p>
      </FeatureGate>,
    );

    expect(screen.getByRole('link', { name: 'Contratar este recurso' })).toHaveAttribute(
      'href',
      '/dashboard/billing?tab=plano',
    );
    expect(screen.getByRole('link', { name: 'Ver minha assinatura' })).toHaveAttribute(
      'href',
      '/dashboard/billing',
    );
    expect(screen.getByRole('link', { name: 'Falar com a gente' })).toHaveAttribute(
      'href',
      '/ikaro/booking',
    );
  });

  it('keeps the plain locked page for staff', () => {
    renderWithIntl(
      <FeatureGate
        feature="LOYALTY"
        lockedFeatures={['LOYALTY']}
        canBuy={false}
        talkToUsHref="/ikaro/booking"
      >
        <p>loyalty page</p>
      </FeatureGate>,
    );

    expect(screen.getByTestId('locked-feature-card')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
