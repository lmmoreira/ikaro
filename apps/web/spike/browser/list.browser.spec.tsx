import { render } from 'vitest-browser-react';
import { describe, expect, it, vi } from 'vitest';
import type { ResourceResponse } from '@ikaro/types';
import { ResourceListPage } from '@/features/booking/components/dashboard/resources/ResourceListPage';
import { Providers, makeClient, TENANT_ID } from '../harness';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/resources',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

const RESOURCES: ResourceResponse[] = [
  {
    id: 'loc-1',
    type: 'LOCATION',
    refId: null,
    name: 'Localização Principal',
    workingHours: null,
    turnoverMinutes: 0,
    maxCapacity: null,
    isActive: true,
  },
  {
    id: 'staff-1',
    type: 'STAFF',
    refId: 's-1',
    name: 'Camila Duarte',
    workingHours: null,
    turnoverMinutes: 15,
    maxCapacity: null,
    isActive: true,
  },
];

describe('vitest browser mode pilot', () => {
  it('list screen screenshot', async () => {
    const client = makeClient([[['resources', TENANT_ID, undefined], { items: RESOURCES }]]);
    const screen = await render(
      <Providers client={client}>
        <div className="p-4 bg-surface-app">
          <ResourceListPage />
        </div>
      </Providers>,
    );
    await expect.element(screen.getByText('Camila Duarte')).toBeVisible();
    await expect(screen.baseElement).toMatchScreenshot('list-screen');
  });
});
