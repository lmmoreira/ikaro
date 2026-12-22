import { expect, type Locator } from '@playwright/test';

/**
 * A detail or recap row shows the item picked for a requirement beside the requirement's label
 * ("Equipamento · <label>"). Two rows of the same type are told apart only by that pair, so the
 * check finds the row by the item (a resource's own name, data and not translated copy) and
 * asserts the label as the row's content: a swap of the two names between the rows fails it,
 * which a check of the whole card for each text separately would not.
 */
export async function expectLabelledRow(
  scope: Locator,
  itemName: string,
  rowLabel: string,
): Promise<void> {
  await expect(scope.getByText(itemName).locator('xpath=..')).toContainText(rowLabel);
}
