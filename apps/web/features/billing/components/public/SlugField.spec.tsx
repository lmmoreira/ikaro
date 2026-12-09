// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import type { SlugAvailability } from '../../hooks/useSlugAvailability';
import { SlugField } from './SlugField';

function renderField(
  availability: SlugAvailability,
  overrides: { error?: string; value?: string } = {},
) {
  const onChange = vi.fn();
  const onSuggestion = vi.fn();
  renderWithIntl(
    <SlugField
      value={overrides.value ?? 'lavacar'}
      onChange={onChange}
      availability={availability}
      host="ikaro.app"
      error={overrides.error}
      errorId="slug-error"
      onSuggestion={onSuggestion}
    />,
  );
  return { onChange, onSuggestion };
}

const available: SlugAvailability = { check: { status: 'available' }, suggestions: [] };

describe('SlugField', () => {
  it('shows the host in front, the typed value and where the site will live', () => {
    const { onChange } = renderField(available);

    expect(screen.getByText('ikaro.app/')).toBeInTheDocument();
    expect(screen.getByText('Seu site ficará em: ikaro.app/lavacar')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('trial-slug'), { target: { value: 'novo' } });
    expect(onChange).toHaveBeenCalledWith('novo');
  });

  it.each([
    [{ status: 'checking' }, 'Verificando…'],
    [{ status: 'available' }, '✓ Endereço disponível'],
    [{ status: 'taken' }, 'Este endereço já está em uso. Escolha outro.'],
    [{ status: 'reserved' }, 'Este endereço é reservado. Escolha outro.'],
    [{ status: 'paused' }, 'Muitas verificações seguidas. Vamos continuar em instantes.'],
    [{ status: 'error' }, 'Não foi possível verificar o endereço agora.'],
  ] as const)('shows the %j verdict', (check, text) => {
    renderField({ check, suggestions: [] });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ['TOO_SHORT', 'Use pelo menos 3 caracteres.'],
    ['TOO_LONG', 'Use no máximo 30 caracteres.'],
    ['INVALID_CHARACTERS', 'Use apenas letras minúsculas, números e hífen.'],
    ['INVALID_HYPHEN', 'O hífen não pode ficar no início, no fim ou repetido.'],
  ] as const)('explains an invalid slug by its reason (%s)', (reason, text) => {
    renderField({ check: { status: 'invalid', reason }, suggestions: [] });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows nothing for an idle check', () => {
    renderField({ check: { status: 'idle' }, suggestions: [] }, { value: '' });

    expect(screen.queryByText('Verificando…')).not.toBeInTheDocument();
    expect(screen.queryByText(/Seu site ficará em/)).not.toBeInTheDocument();
  });

  it('offers the suggestions of a taken slug and picks one on click', () => {
    const { onSuggestion } = renderField({
      check: { status: 'taken' },
      suggestions: ['lavacar-1', 'lavacar-br'],
    });

    fireEvent.click(screen.getByRole('button', { name: 'lavacar-br' }));

    expect(screen.getByTestId('slug-suggestions')).toHaveTextContent('lavacar-1');
    expect(onSuggestion).toHaveBeenCalledWith('lavacar-br');
  });

  it('offers no suggestions for an available slug', () => {
    renderField({ check: { status: 'available' }, suggestions: ['lavacar-1'] });

    expect(screen.queryByTestId('slug-suggestions')).not.toBeInTheDocument();
  });

  it('announces the live status politely and describes the input by it', () => {
    renderField(available);

    const input = screen.getByTestId('trial-slug');
    const live = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent('✓ Endereço disponível');
  });

  it('lets a refusal of the submit replace the live status', () => {
    renderField(available, { error: 'Este endereço já está em uso. Escolha outro.' });

    expect(screen.getByText('Este endereço já está em uso. Escolha outro.')).toHaveAttribute(
      'id',
      'slug-error',
    );
    expect(screen.queryByText('✓ Endereço disponível')).not.toBeInTheDocument();
  });
});
