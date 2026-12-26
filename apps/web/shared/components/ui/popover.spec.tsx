// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { Button } from '@/shared/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

describe('Popover', () => {
  it('opens the content when the trigger is clicked', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button">Abrir</Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Detalhes">Conteúdo</PopoverContent>
      </Popover>,
    );

    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    expect(screen.getByText('Conteúdo')).toBeInTheDocument();
  });

  it('gives the open content an accessible name, from aria-label or aria-labelledby', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <>
        <p id="field-label">Data</p>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button">Por rótulo</Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Detalhes">Conteúdo</PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button">Por referência</Button>
          </PopoverTrigger>
          <PopoverContent aria-labelledby="field-label">Outro</PopoverContent>
        </Popover>
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Por rótulo' }));
    expect(screen.getByRole('dialog', { name: 'Detalhes' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Por referência' }));
    expect(screen.getByRole('dialog', { name: 'Data' })).toBeInTheDocument();
  });

  it('draws with the popover tokens and a forced-colors-safe outline', async () => {
    const user = userEvent.setup();

    renderWithIntl(
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button">Abrir</Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Detalhes">Conteúdo</PopoverContent>
      </Popover>,
    );
    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    const content = screen.getByRole('dialog');
    expect(content).toHaveClass('bg-popover', 'text-popover-foreground', 'outline-hidden');
    expect(content.className).not.toMatch(/outline-none|gray-|white/);
  });

  // The type is the guard: a popover content with no name is a compile error, a menu is named by
  // its trigger.
  it('does not compile a content with no name', () => {
    // The type is checked by `tsc`: this line is the proof, and `@ts-expect-error` fails if the
    // union ever stops requiring a name.
    // @ts-expect-error a PopoverContent needs aria-label, aria-labelledby or role="menu"
    const unnamed = <PopoverContent>Sem nome</PopoverContent>;
    expect(unnamed).toBeDefined();
  });

  it('accepts the menu role as a name', () => {
    renderWithIntl(
      <Popover defaultOpen>
        <PopoverTrigger asChild>
          <Button type="button">Menu</Button>
        </PopoverTrigger>
        <PopoverContent role="menu">Itens</PopoverContent>
      </Popover>,
    );
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});
