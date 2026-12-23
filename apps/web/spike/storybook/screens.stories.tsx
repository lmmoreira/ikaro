import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ResourceResponse } from '@ikaro/types';
import { ResourceListPage } from '@/features/booking/components/dashboard/resources/ResourceListPage';
import { Button } from '@/shared/components/ui/button';
import { makeClient, TENANT_ID } from '../harness';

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
const meta: Meta = { title: 'Spike/Screens' };
export default meta;
export const ListScreen: StoryObj = {
  render: () => (
    <QueryClientProvider
      client={makeClient([[['resources', TENANT_ID, undefined], { items: RESOURCES }]])}
    >
      <div className="bg-surface-app p-4">
        <ResourceListPage />
      </div>
    </QueryClientProvider>
  ),
};
export const ButtonVariants: StoryObj = {
  render: () => (
    <div className="flex gap-2 p-4">
      <Button>Salvar</Button>
      <Button variant="outline">Cancelar</Button>
    </div>
  ),
};
