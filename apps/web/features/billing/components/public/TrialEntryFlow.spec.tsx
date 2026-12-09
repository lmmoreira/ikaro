// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignupSessionResponse } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import type { SignupSessionState } from '../../hooks/useSignupSession';
import { TrialEntryFlow } from './TrialEntryFlow';

const useSignupSession = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useSignupSession', () => ({ useSignupSession }));
vi.mock('./TrialSignupForm', () => ({
  TrialSignupForm: ({ session }: { session: SignupSessionResponse }) => (
    <div data-testid="signup-form-mock">{session.termsVersion}</div>
  ),
}));

const session: SignupSessionResponse = {
  email: 'maria@example.com',
  name: 'Maria',
  trialAvailable: true,
  termsVersion: '2026-11',
};

function renderFlow(state: SignupSessionState) {
  useSignupSession.mockReturnValue(state);
  return renderWithIntl(
    <TrialEntryFlow brandName="Ikaro" homeHref="/ikaro" talkToUsHref="/ikaro/booking" />,
  );
}

beforeEach(() => {
  useSignupSession.mockReset();
});

describe('TrialEntryFlow', () => {
  it('paints the owner background itself in every state', () => {
    const { container } = renderFlow({ status: 'google' });

    expect((container.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'var(--ba-background)',
    );
  });

  it('shows a busy line while the session is read', () => {
    renderFlow({ status: 'loading' });

    expect(screen.getByTestId('trial-session-loading')).toHaveAttribute('aria-busy', 'true');
  });

  it('shows the Google step when there is no session', () => {
    renderFlow({ status: 'google' });

    expect(screen.getByTestId('trial-google-step')).toBeInTheDocument();
    expect(screen.queryByTestId('signup-form-mock')).not.toBeInTheDocument();
  });

  it('shows a retry state, never the Google step, when the session read failed', () => {
    const retry = vi.fn();
    renderFlow({ status: 'error', retry });

    expect(screen.getByTestId('trial-session-error')).toBeInTheDocument();
    expect(screen.queryByTestId('trial-google-step')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('shows the signup form when the trial is available', () => {
    renderFlow({ status: 'ready', session });

    expect(screen.getByTestId('signup-form-mock')).toHaveTextContent('2026-11');
  });

  it('shows the trial-already-used notice, with the existing account, when it is not', () => {
    renderFlow({
      status: 'ready',
      session: { ...session, trialAvailable: false, existingTenantSlug: 'lavacar' },
    });

    expect(screen.getByTestId('trial-already-used')).toBeInTheDocument();
    expect(screen.getByTestId('trial-sign-in-existing')).toBeInTheDocument();
    expect(screen.queryByTestId('signup-form-mock')).not.toBeInTheDocument();
  });

  it('shows the notice without a sign-in link when there is no existing tenant', () => {
    renderFlow({ status: 'ready', session: { ...session, trialAvailable: false } });

    expect(screen.queryByTestId('trial-sign-in-existing')).not.toBeInTheDocument();
    expect(screen.getByTestId('trial-contact-us')).toBeInTheDocument();
  });
});
