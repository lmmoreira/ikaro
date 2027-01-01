// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from '@/axe-helper';
import { describe, expect, it, vi } from 'vitest';
import { BrandedChoiceChip } from './branded-choice-chip';

describe('BrandedChoiceChip', () => {
  it('says whether it is chosen through aria-pressed and swaps the secondary pair', () => {
    render(
      <>
        <BrandedChoiceChip selected>Pilates</BrandedChoiceChip>
        <BrandedChoiceChip>Yoga</BrandedChoiceChip>
      </>,
    );
    const chosen = screen.getByRole('button', { name: 'Pilates', pressed: true });
    const other = screen.getByRole('button', { name: 'Yoga', pressed: false });
    expect(chosen.style.color).toBe('var(--ba-secondary)');
    expect(chosen.style.backgroundColor).toBe(
      'var(--ba-secondary-accent, var(--ba-secondary-text))',
    );
    expect(other.style.backgroundColor).toBe('var(--ba-secondary)');
    expect(other.style.color).toBe('var(--ba-secondary-text)');
  });

  it('is chosen from the keyboard, and not while disabled', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <>
        <BrandedChoiceChip onClick={onClick}>Seg</BrandedChoiceChip>
        <BrandedChoiceChip onClick={onClick} disabled>
          Ter
        </BrandedChoiceChip>
      </>,
    );
    await user.tab();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Ter' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violation', async () => {
    const { container } = render(<BrandedChoiceChip selected>Todas</BrandedChoiceChip>);
    expect(await axe(container)).toHaveNoViolations();
  });
});
