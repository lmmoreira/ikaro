import { fireEvent, screen, within } from '@testing-library/react';

/**
 * Picks a day of the month the calendar opens on (the month of the field's value, or of its
 * minimum): opens the popover from the field's trigger and clicks that day. For the operator
 * forms' specs, so a test chooses a date the way a user does.
 */
export function pickOperatorDay(testId: string, day: number): void {
  fireEvent.click(screen.getByTestId(testId));
  const calendar = screen.getByRole('grid');
  fireEvent.click(
    within(calendar).getByRole('button', { name: new RegExp(String.raw`(^|\D)${day}(\D|$)`) }),
  );
}
