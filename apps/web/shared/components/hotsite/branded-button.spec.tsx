// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { axe } from '@/axe-helper';
import { describe, expect, it, vi } from 'vitest';
import { BrandedButton } from './branded-button';

describe('BrandedButton', () => {
  it('is a primary button of type "button" painted with the tenant button tokens', () => {
    render(<BrandedButton>Confirmar vaga</BrandedButton>);
    const button = screen.getByRole('button', { name: 'Confirmar vaga' });
    expect(button).toHaveAttribute('type', 'button');
    // A class, not an inline style: an inline fill would beat the hover one.
    expect(button).toHaveClass('bg-[var(--ba-btn-bg)]', 'hover:bg-[var(--ba-btn-hover-bg)]');
    expect(button.style.backgroundColor).toBe('');
    expect(button.style.color).toBe('var(--ba-btn-text)');
  });

  it('paints the secondary variant as an outline in the page text colour', () => {
    render(<BrandedButton variant="secondary">Voltar</BrandedButton>);
    const button = screen.getByRole('button', { name: 'Voltar' });
    expect(button.style.color).toBe('var(--ba-text)');
    expect(button.style.borderColor).toBe('var(--ba-secondary)');
    expect(button.style.backgroundColor).toBe('');
  });

  it('keeps the caller type and layout classes, and does not click while disabled', () => {
    const onClick = vi.fn();
    render(
      <BrandedButton type="submit" className="w-full" disabled onClick={onClick}>
        Enviar
      </BrandedButton>,
    );
    const button = screen.getByRole('button', { name: 'Enviar' });
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveClass('w-full');
  });

  it('takes focus and has no accessibility violation', async () => {
    const { container } = render(<BrandedButton>Entrar</BrandedButton>);
    screen.getByRole('button').focus();
    expect(screen.getByRole('button')).toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();
  });
});
