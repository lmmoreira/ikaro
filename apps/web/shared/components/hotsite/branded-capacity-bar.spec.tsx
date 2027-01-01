// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { axe } from '@/axe-helper';
import { describe, expect, it } from 'vitest';
import { BrandedCapacityBar } from './branded-capacity-bar';

function fillOf(container: HTMLElement): string {
  return (container.querySelector('[aria-hidden="true"] > span') as HTMLElement).style.width;
}

describe('BrandedCapacityBar', () => {
  it('says how full it is in words and hides the bar from assistive technology', async () => {
    const { container } = render(
      <BrandedCapacityBar reserved={2} capacity={4} label="2 de 4 vagas ocupadas" />,
    );
    expect(screen.getByText('2 de 4 vagas ocupadas')).toBeInTheDocument();
    expect(fillOf(container)).toBe('50%');
    const fill = container.querySelector('[aria-hidden="true"] > span') as HTMLElement;
    expect(fill.style.backgroundColor).toBe('var(--ba-secondary-accent, var(--ba-primary))');
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each([
    [0, 4, '0%'],
    [4, 4, '100%'],
    [6, 4, '100%'],
    [-1, 4, '0%'],
    [1, 0, '0%'],
  ])('fills %i of %i as %s', (reserved, capacity, width) => {
    const { container } = render(
      <BrandedCapacityBar reserved={reserved} capacity={capacity} label="x" />,
    );
    expect(fillOf(container)).toBe(width);
  });
});
