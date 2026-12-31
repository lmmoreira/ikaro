// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TopbarCreateButton } from './TopbarCreateButton';

describe('TopbarCreateButton', () => {
  it('links to the create page with the label behind a plus, hidden below lg', () => {
    render(<TopbarCreateButton href="/dashboard/team/invite" label="Convidar membro" />);
    const link = screen.getByRole('link', { name: '+ Convidar membro' });
    expect(link).toHaveAttribute('href', '/dashboard/team/invite');
    expect(link).toHaveClass('hidden', 'lg:inline-flex');
  });
});
