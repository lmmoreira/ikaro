// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InitialsAvatar, avatarToneAt } from './initials-avatar';

describe('InitialsAvatar', () => {
  it('shows at most two initials of the name, decoratively', () => {
    const { container } = render(<InitialsAvatar name="Casa da Filó" />);

    const avatar = container.querySelector('[data-slot="initials-avatar"]');
    expect(avatar).toHaveTextContent('CF');
    expect(avatar).toHaveAttribute('aria-hidden', 'true');
  });

  it('applies the tone, slate by default', () => {
    render(
      <>
        <InitialsAvatar name="Ana" tone="emerald" />
        <InitialsAvatar name="Bia" />
      </>,
    );

    expect(screen.getByText('A')).toHaveClass('bg-tone-emerald-tint', 'text-tone-emerald-ink');
    expect(screen.getByText('B')).toHaveClass('bg-tone-slate-tint');
  });

  it('NEGATIVE: a missing name shows a question mark, not an empty circle', () => {
    render(<InitialsAvatar name={null} />);

    expect(screen.getByText('?')).toBeInTheDocument();
  });

  it('cycles the five tones by position', () => {
    expect(avatarToneAt(0)).toBe('blue');
    expect(avatarToneAt(4)).toBe('rose');
    expect(avatarToneAt(5)).toBe('blue');
    expect(avatarToneAt(1)).not.toBe(avatarToneAt(0));
  });
});
