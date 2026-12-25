// @vitest-environment jsdom
import React from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

describe('Select', () => {
  it('draws the unified invalid look and a forced-colors focus indicator on the trigger', () => {
    renderWithIntl(
      <Select>
        <SelectTrigger aria-label="Escolher" aria-invalid>
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">Um</SelectItem>
        </SelectContent>
      </Select>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Escolher' });
    expect(trigger).toHaveAttribute('aria-invalid', 'true');
    expect(trigger).toHaveClass(
      'aria-[invalid=true]:border-destructive',
      'aria-[invalid=true]:bg-destructive-tint',
      'focus:outline-hidden',
    );
    expect(trigger).not.toHaveClass('outline-none');
  });

  it('opens a listbox of options from the keyboard', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <Select>
        <SelectTrigger aria-label="Escolher">
          <SelectValue placeholder="Escolher" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="1">Um</SelectItem>
          <SelectItem value="2">Dois</SelectItem>
        </SelectContent>
      </Select>,
    );

    screen.getByRole('combobox', { name: 'Escolher' }).focus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Um',
      'Dois',
    ]);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('combobox', { name: 'Escolher' })).toHaveFocus();
  });

  it('renders the selected value and allows changing it', async () => {
    const user = userEvent.setup();

    function Example(): React.JSX.Element {
      const [value, setValue] = React.useState('1');
      return (
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger aria-label="Escolher número">
            <SelectValue placeholder="Escolher" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1">Um</SelectItem>
            <SelectItem value="2">Dois</SelectItem>
          </SelectContent>
        </Select>
      );
    }

    renderWithIntl(<Example />);

    await user.click(screen.getByRole('combobox', { name: 'Escolher número' }));
    await user.click(screen.getByRole('option', { name: 'Dois' }));

    expect(screen.getByRole('combobox', { name: 'Escolher número' })).toHaveTextContent('Dois');
  });
});
