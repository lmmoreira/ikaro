'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { StaffTenantOption } from '@ikaro/types';
import { switchStaffTenant } from '@/features/auth/api';
import { FeedbackMessage } from '@/shared/components/ui/feedback-message';
import { resolveApiErrorFeedback } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';

interface SelectStaffTenantClientProps {
  readonly initialOptions: StaffTenantOption[] | null;
}

export function SelectStaffTenantClient({
  initialOptions,
}: SelectStaffTenantClientProps): React.JSX.Element {
  const t = useTranslations('auth');
  const router = useRouter();
  const locale = useResolvedLocale();

  const loadFailed = initialOptions === null;
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState<string | null>(null);

  const select = async (staffId: string) => {
    setSelecting(staffId);
    setSwitchError(null);
    try {
      await switchStaffTenant(staffId);
      router.push('/dashboard');
    } catch (err) {
      setSelecting(null);
      setSwitchError(resolveApiErrorFeedback(err, locale).message);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-app px-6">
      <div className="w-full max-w-md rounded-xl bg-white p-9 shadow-sm">
        <h1 className="mb-1.5 text-xl font-bold text-gray-900">{t('selectTenantHeading')}</h1>
        <p className="mb-6 text-sm text-gray-500">{t('selectTenantSubtitle')}</p>

        {loadFailed && (
          <FeedbackMessage
            title={t('selectTenantError')}
            onRetry={() => router.refresh()}
            retryLabel={t('selectTenantRetry')}
            testId="page-feedback"
          />
        )}

        {switchError && (
          <div className="mb-4">
            <FeedbackMessage title={switchError} testId="page-feedback" />
          </div>
        )}

        {!loadFailed && (
          <ul className="flex flex-col gap-3">
            {(initialOptions ?? []).map((opt) => (
              <li key={opt.staffId}>
                <button
                  data-testid="staff-tenant-option"
                  onClick={() => void select(opt.staffId)}
                  disabled={selecting !== null}
                  className={`flex w-full items-center justify-between rounded-lg border border-gray-200 px-5 py-4 text-left transition-colors ${
                    selecting === opt.staffId ? 'bg-gray-100' : 'bg-white hover:bg-surface-app'
                  } ${selecting === null ? 'cursor-pointer' : 'cursor-wait'}`}
                >
                  <span className="font-medium text-gray-900">{opt.tenantName}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {!opt.operational && (
                      <span
                        data-testid="staff-tenant-suspended-badge"
                        className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                      >
                        {t('selectTenantSuspendedBadge')}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        opt.role === 'MANAGER'
                          ? 'bg-violet-100 text-violet-700'
                          : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {opt.role === 'MANAGER' ? t('roleManager') : t('roleStaff')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
