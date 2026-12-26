// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { PurgeSkeleton } from './PurgeSkeleton';

describe('PurgeSkeleton', () => {
  it('marks the area busy while the job is read', () => {
    renderWithIntl(<PurgeSkeleton />);
    expect(screen.getByTestId('purge-skeleton')).toHaveAttribute('aria-busy', 'true');
  });

  it('has no axe violations', async () => {
    const { container } = renderWithIntl(<PurgeSkeleton />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
