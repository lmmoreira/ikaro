import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RecurringApprovalBanner } from '@/features/booking/components/dashboard/bookings/recurring/RecurringApprovalBanner';
import { RECURRING_SCHEDULE } from '../patterns/fixtures';
import * as form from './pattern-form-screen.stories';
import * as list from './pattern-list-screen.stories';
import { entry } from './pattern-screen-states.entry';

const meta = {
  title: 'Patterns/Screen states',
  parameters: { catalog: entry, catalogHtml: false, layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj;

// The named states a journey references. Each is the story of the pattern that owns it.
export const Loading: Story = list.Loading;
export const Empty: Story = list.Empty;
export const FilteredEmpty: Story = list.FilteredEmpty;
export const FetchError: Story = list.FetchError;
export const ValidationError: Story = form.CreateValidationError;
export const Submitting: Story = form.CreateSubmitting;
export const ServerError: Story = form.CreateServerError;
export const Saved: Story = form.SettingsSaved;

// Three of the dates the pattern allows were created: the banner says how many and for whom.
export const PartialSuccess: Story = {
  render: () => (
    <RecurringApprovalBanner
      outcome={{ kind: 'approved', created: 3 }}
      schedule={RECURRING_SCHEDULE}
      customerName="Ana Costa"
      isPending={false}
      holdExpired={false}
    />
  ),
};
