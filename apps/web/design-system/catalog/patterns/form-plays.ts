import { waitFor, within } from '@testing-library/dom';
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

// Types a new name into the settings form, which turns it dirty.
export async function typeTenantName(canvasElement: HTMLElement, name: string): Promise<void> {
  const field = await within(canvasElement).findByLabelText('Nome do estabelecimento *');
  await userEvent.clear(field);
  await userEvent.type(field, name);
  releaseFocus();
}

// Saves the settings form and waits for the pane to carry the outcome (or for the button to be
// disabled while the request is still pending).
export async function saveSettingsForm(
  canvasElement: HTMLElement,
  outcome: 'feedback' | 'pending',
): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByTestId('settings-submit-desktop'));
  if (outcome === 'feedback') await canvas.findByTestId('form-feedback');
  else
    await waitFor(() => {
      if (!(canvas.getByTestId('settings-submit-desktop') as HTMLButtonElement).disabled)
        throw new Error('the settings form is not submitting');
    });
  releaseFocus();
}

// Renames the tenant in the settings form and saves, so the form reaches the outcome its stubbed
// transport answers with.
export async function renameTenantAndSave(canvasElement: HTMLElement, name: string): Promise<void> {
  const canvas = within(canvasElement);
  const field = await canvas.findByLabelText('Nome do estabelecimento *');
  await userEvent.clear(field);
  await userEvent.type(field, name);
  await userEvent.click(await canvas.findByTestId('settings-submit-desktop'));
  // The form answers asynchronously and moves focus to the field that failed; the keyboard is
  // released only after that, so the story ends at the top of the page like every other one.
  await canvas.findByTestId('form-feedback');
  await canvas.findByText('Estabelecimento n\u00e3o encontrado.');
  await waitFor(() => {
    if (document.activeElement !== field) throw new Error('focus has not reached the failed field');
  });
  releaseFocus();
}
