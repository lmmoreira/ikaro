// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { ConfirmLoadError, ConfirmSkeleton } from './ConfirmPageStates';

describe('ConfirmSkeleton', () => {
  it('is a busy region under the id the page gives it', () => {
    renderWithIntl(<ConfirmSkeleton testId="skel" />, { locale: 'pt-BR' });

    expect(screen.getByTestId('skel').getAttribute('aria-busy')).toBe('true');
  });
});

describe('ConfirmLoadError', () => {
  it('offers a retry that calls back', async () => {
    const onRetry = vi.fn();
    renderWithIntl(<ConfirmLoadError testId="load-error" onRetry={onRetry} />, { locale: 'pt-BR' });

    expect(screen.getByTestId('load-error')).toBeTruthy();
    await userEvent.click(screen.getByRole('button'));

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('has no axe violations', async () => {
    const { container } = renderWithIntl(
      <ConfirmLoadError testId="load-error" onRetry={vi.fn()} />,
      {
        locale: 'pt-BR',
      },
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
