// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { SettingsGeneralSection } from './SettingsGeneralSection';
import { settingsFeedback } from './settings-field-feedback.fixture';

describe('SettingsGeneralSection', () => {
  it('renders the name field and the read-only slug', () => {
    renderWithIntl(
      <SettingsGeneralSection
        slug="beloauto"
        name="BeloAuto"
        feedback={settingsFeedback()}
        onNameChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId('settings-name')).toHaveValue('BeloAuto');
    const slugInput = screen.getByTestId('settings-slug-input');
    expect(slugInput).toHaveValue('beloauto');
    expect(slugInput).toBeDisabled();
    expect(slugInput).toHaveClass('bg-gray-100', 'text-muted-foreground');
    expect(slugInput).not.toHaveClass('text-gray-500');
  });

  it('calls onNameChange when the name field changes', async () => {
    const user = userEvent.setup();
    const onNameChange = vi.fn();
    renderWithIntl(
      <SettingsGeneralSection
        slug="beloauto"
        name="BeloAuto"
        feedback={settingsFeedback()}
        onNameChange={onNameChange}
      />,
    );

    await user.type(screen.getByTestId('settings-name'), 'X');
    expect(onNameChange).toHaveBeenCalledWith('BeloAutoX');
  });

  it('renders the name error when present', () => {
    renderWithIntl(
      <SettingsGeneralSection
        slug="beloauto"
        name="BeloAuto"
        feedback={settingsFeedback({ name: 'Nome inválido' })}
        onNameChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Nome inválido')).toBeInTheDocument();
  });
});
