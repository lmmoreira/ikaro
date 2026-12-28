import type { CatalogEntry } from '../catalog-entry';
import { standardA11y } from '../a11y-checklist';

export const entry: CatalogEntry = {
  name: 'List screen',
  intent:
    'A dashboard screen that lists records in one card: the filter chips in the card header, divided rows, and under them the pagination when there is more than one page.',
  usage: [
    'Use it for every list of records in the dashboard: Resources, Services, Team, Accounts, Prices, Loyalty search and Lead submissions are all this pattern.',
    'The filter chips sit inside the card, in `ListCard`\u2019s `header`, never in a loose row above it; a second independent filter is a second row of chips in the same header.',
    'While the list loads the card shows `ListCardSkeleton`; when there is nothing to list it shows `ListCardEmpty` (a title, and a body, an icon or an action when the screen has them); a failed load shows `FeedbackMessage` with a retry in the card. A screen whose data arrives with the page (Services, Team, Lead submissions) shows the same skeleton from its route group\u2019s `(list)/loading.tsx`, which renders `DashboardListLoading`; a `loading.tsx` at the section root would also cover the create, edit and detail routes.',
    'A list with more than one page puts `Pagination` under the card: links for a server-rendered list (Lead submissions), buttons for a client-fetched one (Accounts).',
    'A row that several screens share is a feature component that stays in its feature and is cited, not copied (`ResourceRow` for the resource lists). A list a tenant\u2019s customer sees, such as the tenant switch\u2019s `TenantOptionRow`, is not this pattern: it draws with `--ba-*` and belongs to the tenant-branded set.',
    'Create is the `FloatingCreateButton` of the screen, not a button in the header. The customer account has its own empty look, `EmptyState`, because it lists inside a different shell.',
    'Copy follows docs/DESIGN_SYSTEM.md \u00a7 10: empty states open with "Nenhum/Nenhuma", a failed load opens with "N\u00e3o foi poss\u00edvel \u2026" and the retry button is "Tentar novamente"; counts, dates and money come from `shared/lib/formatting`.',
  ],
  variants: ['one filter row', 'two filter rows', 'with pagination', 'with floating create button'],
  states: [
    'populated',
    'loading',
    'empty',
    'filtered empty',
    'fetch error',
    'paged (links)',
    'zero submissions ever (with action)',
    'no match for the search (with action)',
  ],
  a11y: standardA11y({
    keyboard:
      'Tab visits the filter chips, then each row link, then the pagination and the create button, in reading order',
  }),
  codePaths: [
    'apps/web/features/booking/components/dashboard/resources/ResourceListPage.tsx',
    'apps/web/features/platform/components/leads/LeadFormSubmissionsList.tsx',
    'apps/web/shared/components/ui/list-card.tsx',
  ],
  owner: 'repository author',
  pattern: {
    builtSibling: 'apps/web/features/booking/components/dashboard/resources/ResourceListPage.tsx',
    composes: [
      'ListCard',
      'FilterChip',
      'Pagination',
      'FeedbackMessage',
      'FloatingCreateButton',
      'InitialsAvatar',
    ],
    prototypeSimulation:
      'journeys/manager/prototypes/resources draws the loading, empty and fetch-error states as separate screens (01b, 01c, 01d) and the filters in the same card; the product reaches each state from one screen and one query. A prototype also cannot page: it shows one page.',
  },
  deviations: [
    'Services, Team and Lead submissions receive their data with the page (a server fetch), so their loading state is the route\u2019s `loading.tsx` rather than a branch of the screen, and Services shows a load failure through its `loadFailed` prop, not a retry that refetches in place.',
    'Only Accounts and Lead submissions paginate; the other lists load everything the endpoint returns.',
    'Nothing fails CI when a list screen changes and this entry does not: `catalog-coverage` scans `shared/components/ui` and `shared/components/hotsite`, not feature files. Change the entry in the same commit as the screen.',
  ],
};
