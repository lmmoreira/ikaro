import { within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';

// The few interactions a pattern story performs to reach a state a screen has only after the user
// acts (TD78 Story 11). They run in Storybook's canvas (the `play` of a story) and in the jsdom
// spec, so each uses the screen's own test ids and the visible control, never a private hook.

// Picks the ROOM type of the resource form, which turns the form dirty and shows the name field.
export async function pickRoomType(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  const options = await canvas.findAllByTestId('resource-identity-type-option');
  const room = options.find((option) => option.dataset.type === 'ROOM');
  if (room === undefined) throw new Error('the resource form has no ROOM type option');
  await userEvent.click(room);
  releaseFocus();
}

export async function typeResourceName(canvasElement: HTMLElement, name: string): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.type(await canvas.findByTestId('resource-identity-name-input'), name);
  releaseFocus();
}

export async function saveResourceForm(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByTestId('resource-create-save-desktop'));
  releaseFocus();
}

// Ends a play with the keyboard back at the top of the page, as it is for a user who just arrived. A
// click leaves focus on the control it pressed, and a browser starts the next Tab from the node last
// focused even after it is blurred, so the top of the page is focused and released instead.
export function releaseFocus(): void {
  const { body } = document;
  const hadTabIndex = body.hasAttribute('tabindex');
  body.tabIndex = -1;
  body.focus({ preventScroll: true });
  body.blur();
  if (!hadTabIndex) body.removeAttribute('tabindex');
}
