// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActionPane, NewRecurringScheduleLayout } from './NewRecurringScheduleLayout';

describe('NewRecurringScheduleLayout', () => {
  it('renders the content once and the action pane twice: after it on mobile, beside it on desktop', () => {
    render(
      <NewRecurringScheduleLayout testId="screen" pane={<button type="button">Go</button>}>
        <p>content</p>
      </NewRecurringScheduleLayout>,
    );

    expect(screen.getAllByText('content')).toHaveLength(1);
    const mobile = screen.getByTestId('action-pane-mobile');
    const desktop = screen.getByTestId('action-pane-desktop');
    expect(mobile.className).toContain('lg:hidden');
    expect(desktop.className).toContain('hidden');
    expect(within(mobile).getByRole('button', { name: 'Go' })).toBeInTheDocument();
    expect(within(desktop).getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  it('reserves room below the content for the tallest mobile bar (two stacked buttons and a result above them)', () => {
    render(
      <NewRecurringScheduleLayout testId="screen" pane={<button type="button">Go</button>}>
        <p>content</p>
      </NewRecurringScheduleLayout>,
    );

    expect(screen.getByTestId('screen')).toHaveClass('pb-56', 'lg:pb-0');
  });

  it('holds only its buttons: no caption line above them', () => {
    const { container } = render(
      <ActionPane>
        <button type="button">Go</button>
      </ActionPane>,
    );
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  it('stacks the pane buttons at full width instead of leaving them side by side', () => {
    render(
      <ActionPane>
        <button type="button">Create</button>
        <button type="button">Cancelar</button>
      </ActionPane>,
    );

    const stack = screen.getByRole('button', { name: 'Create' }).parentElement;
    expect(stack).toBe(screen.getByRole('button', { name: 'Cancelar' }).parentElement);
    expect(stack).toHaveClass('flex', 'flex-col', '[&>*]:w-full');
  });

  it('uses the shared action pane: a sticky desktop card and a fixed mobile bar', () => {
    render(
      <NewRecurringScheduleLayout testId="screen" pane={<button type="button">Go</button>}>
        <p>content</p>
      </NewRecurringScheduleLayout>,
    );

    expect(screen.getByTestId('action-pane-desktop').className).toContain('lg:sticky');
    expect(screen.getByTestId('action-pane-mobile').className).toContain('fixed');
  });

  it('shows a failure under the pane buttons, and nothing when there is none', () => {
    const { rerender } = render(
      <NewRecurringScheduleLayout testId="screen" pane={<button type="button">Go</button>}>
        <p>content</p>
      </NewRecurringScheduleLayout>,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(
      <NewRecurringScheduleLayout
        testId="screen"
        pane={<button type="button">Go</button>}
        feedback={{ variant: 'error', title: 'Falhou', testId: 'failure' }}
      >
        <p>content</p>
      </NewRecurringScheduleLayout>,
    );

    expect(within(screen.getByTestId('action-pane-desktop')).getByRole('alert')).toHaveTextContent(
      'Falhou',
    );
    expect(screen.getByTestId('failure')).toBeInTheDocument();
  });
});
