// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { DashboardListLoading } from './DashboardListLoading';

// The lists whose rows the server fetches: each route's page sits in a `(list)` group beside the
// `loading.tsx` that renders this component.
const SERVER_FED_LIST_ROUTES = ['services', 'team', 'leads'] as const;
const APP_DASHBOARD = join(process.cwd(), 'app', 'dashboard');

describe('DashboardListLoading', () => {
  it('draws the shared list skeleton with its loading text for assistive technology', () => {
    renderWithIntl(<DashboardListLoading />);

    const skeleton = screen.getByTestId('dashboard-list-loading');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Carregando...')).toHaveClass('sr-only');
    expect(skeleton.querySelectorAll('li[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it.each(SERVER_FED_LIST_ROUTES)(
    'is the loading screen of the %s list and of no other route in its section',
    (route) => {
      const group = join(APP_DASHBOARD, route, '(list)');

      expect(existsSync(join(group, 'page.tsx'))).toBe(true);
      expect(readFileSync(join(group, 'loading.tsx'), 'utf8')).toContain(
        '<DashboardListLoading />',
      );
      // A loading file one level up would also stand in for the create, edit and detail routes.
      expect(existsSync(join(APP_DASHBOARD, route, 'loading.tsx'))).toBe(false);
      expect(existsSync(join(APP_DASHBOARD, route, 'page.tsx'))).toBe(false);
    },
  );
});
