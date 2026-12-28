import Link from 'next/link';
import { Search } from 'lucide-react';
import type { useTranslations } from 'next-intl';
import type { CustomerSearchListResponse } from '@ikaro/types';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { cn } from '@/shared/utils/cn';
import { InitialsAvatar, avatarToneAt } from '@/shared/components/ui/initials-avatar';
import {
  ListCard,
  ListCardEmpty,
  ListCardRows,
  ListCardSkeleton,
} from '@/shared/components/ui/list-card';

function LoyaltySearchEmptyState({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}): React.JSX.Element {
  return (
    <ListCard>
      <ListCardEmpty
        icon={<Search className="h-5 w-5" aria-hidden="true" />}
        title={title}
        body={body}
      />
    </ListCard>
  );
}

function CustomerRow({
  customer,
  index,
  pointsBadge,
}: {
  readonly customer: CustomerSearchListResponse['items'][number];
  readonly index: number;
  readonly pointsBadge: (count: number) => string;
}): React.JSX.Element {
  return (
    <Link
      href={`/dashboard/loyalty/${customer.customerId}`}
      className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-panel"
    >
      <InitialsAvatar name={customer.name} tone={avatarToneAt(index)} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900">{customer.name}</p>
        <p className="truncate text-sm text-gray-500">{customer.email}</p>
      </div>

      <Badge
        className={cn(
          'shrink-0 border-0 px-3 py-1 text-xs font-bold',
          customer.currentPoints > 0
            ? 'bg-blue-100 text-blue-700'
            : 'bg-gray-100 text-muted-foreground',
        )}
      >
        {pointsBadge(customer.currentPoints)}
      </Badge>
    </Link>
  );
}

export function LoyaltySearchResults({
  customers,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  retryLabel,
  loadingLabel,
  isRecent,
  pointsBadge,
  t,
}: {
  readonly customers: CustomerSearchListResponse['items'];
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly errorMessage: string | null;
  readonly onRetry: () => void;
  readonly retryLabel: string;
  readonly loadingLabel: string;
  readonly isRecent: boolean;
  readonly pointsBadge: (count: number) => string;
  readonly t: ReturnType<typeof useTranslations>;
}): React.JSX.Element {
  if (isLoading) {
    return (
      <ListCard>
        <ListCardSkeleton label={loadingLabel} />
      </ListCard>
    );
  }

  if (isError) {
    return (
      <Card className="p-5 shadow-none">
        <FeedbackMessage
          title={t('searchErrorTitle')}
          onRetry={onRetry}
          retryLabel={retryLabel}
          testId="page-feedback"
        >
          {errorMessage}
        </FeedbackMessage>
      </Card>
    );
  }

  if (customers.length > 0) {
    return (
      <ListCard>
        <ListCardRows>
          {customers.map((customer, index) => (
            <CustomerRow
              key={customer.customerId}
              customer={customer}
              index={index}
              pointsBadge={pointsBadge}
            />
          ))}
        </ListCardRows>
      </ListCard>
    );
  }

  if (isRecent) {
    return <LoyaltySearchEmptyState title={t('noCustomersTitle')} body={t('noCustomersBody')} />;
  }

  return <LoyaltySearchEmptyState title={t('noResultsTitle')} body={t('noResultsBody')} />;
}
