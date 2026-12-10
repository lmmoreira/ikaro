import { within } from '@testing-library/react';
import { expect } from 'vitest';
import { badgeVariants, type BadgeTone } from '@/shared/components/ui/badge';

// What a page drew into the topbar's badge slot in a spec: its label, and the tone's colour classes (the size classes are the badge's own).
export function expectTopbarBadge(slot: HTMLElement, label: string, tone: BadgeTone): void {
  expect(slot).toHaveTextContent(label);
  expect(within(slot).getByTestId('topbar-status-badge')).toHaveClass(
    ...badgeVariants({ variant: tone })
      .split(' ')
      .filter((cls) => /^(bg-|text-(?!xs$))/.test(cls)),
  );
}
