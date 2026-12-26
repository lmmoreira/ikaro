// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildPageWindow, Pagination } from './pagination';

const LABELS = { ariaLabel: 'Pages', previousLabel: 'Previous', nextLabel: 'Next' };

describe('buildPageWindow', () => {
  it('lists every page when there are few', () => {
    expect(buildPageWindow(1, 3).map((e) => (e.type === 'page' ? e.value : '…'))).toEqual([
      1, 2, 3,
    ]);
  });

  it('keeps first, last and two around the current page, with an ellipsis for each gap', () => {
    const entries = buildPageWindow(10, 20).map((e) => (e.type === 'page' ? e.value : '…'));

    expect(entries).toEqual([1, '…', 8, 9, 10, 11, 12, '…', 20]);
  });

  it('is bounded no matter how many pages exist', () => {
    expect(buildPageWindow(500, 1000).length).toBeLessThanOrEqual(9);
  });

  it('gives each ellipsis its own key', () => {
    const keys = buildPageWindow(10, 20)
      .filter((e) => e.type === 'ellipsis')
      .map((e) => e.key);

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('Pagination', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(<Pagination page={1} totalPages={1} {...LABELS} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('as links: the current page is marked, every control has its URL, the first page has no previous', () => {
    render(
      <Pagination
        page={1}
        totalPages={3}
        {...LABELS}
        hrefFor={(target) => `/list?page=${target}`}
      />,
    );

    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeInTheDocument();
    expect(screen.getByText('1')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('2')).toHaveAttribute('href', '/list?page=2');
    expect(screen.getByLabelText('Previous')).toHaveAttribute('aria-disabled', 'true');
    // No destination: Enter on a focused disabled link cannot reach `?page=0`.
    expect(screen.getByLabelText('Previous')).not.toHaveAttribute('href');
    expect(screen.getByLabelText('Next')).toHaveAttribute('href', '/list?page=2');
  });

  it('as buttons: a click reports the page, and the boundary controls are disabled', () => {
    const onPageChange = vi.fn();
    render(<Pagination page={3} totalPages={3} {...LABELS} onPageChange={onPageChange} />);

    fireEvent.click(screen.getByText('2'));
    fireEvent.click(screen.getByLabelText('Previous'));

    expect(onPageChange).toHaveBeenNthCalledWith(1, 2);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 2);
    expect(screen.getByLabelText('Next')).toBeDisabled();
    expect(screen.getByText('3')).toHaveAttribute('aria-current', 'page');
  });
});
