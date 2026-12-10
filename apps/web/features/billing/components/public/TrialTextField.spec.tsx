// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TrialTextField } from './TrialTextField';

describe('TrialTextField', () => {
  it('labels the input and reports what is typed', () => {
    const onChange = vi.fn();
    renderWithIntl(<TrialTextField id="f" label="Nome" value="" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Lava' } });

    expect(onChange).toHaveBeenCalledWith('Lava');
  });

  it('shows the hint while there is no error', () => {
    renderWithIntl(<TrialTextField id="f" label="Nome" value="" hint="Uma dica" />);

    expect(screen.getByText('Uma dica')).toBeInTheDocument();
  });

  it('replaces the hint with the error and marks the input invalid', () => {
    renderWithIntl(
      <TrialTextField
        id="f"
        label="Nome"
        value=""
        hint="Uma dica"
        error="Informe o nome."
        errorId="f-error"
        binding={{ 'aria-invalid': true, 'aria-describedby': 'f-error' }}
      />,
    );

    expect(screen.queryByText('Uma dica')).not.toBeInTheDocument();
    expect(screen.getByText('Informe o nome.')).toHaveAttribute('id', 'f-error');
    expect(screen.getByLabelText('Nome')).toHaveAttribute('aria-invalid', 'true');
  });

  it('can be read-only', () => {
    renderWithIntl(<TrialTextField id="f" label="Nome" value="Maria" readOnly />);

    expect(screen.getByLabelText('Nome')).toHaveAttribute('readonly');
  });
});
