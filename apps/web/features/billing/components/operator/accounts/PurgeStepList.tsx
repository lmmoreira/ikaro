import { useTranslations } from 'next-intl';
import type { BillingOperatorPurgeJobDto } from '@ikaro/types';
import { purgeStepRows } from '../../../model/purge-steps';

// The nine steps of a purge job (UC-132, UC-149) in the order the page explains: the eight non-root
// participants, then the root step (Plataforma) that runs last. A participant this build does not know
// is shown by its raw code rather than dropped.
function stepStateOf(row: {
  readonly recorded: boolean;
  readonly failed: boolean;
}): 'done' | 'failed' | 'pending' {
  if (row.recorded) return 'done';
  return row.failed ? 'failed' : 'pending';
}

export function PurgeStepList({
  job,
}: Readonly<{ job: BillingOperatorPurgeJobDto }>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.accounts.purge');
  return (
    <ul className="divide-y divide-border text-sm" data-testid="purge-steps">
      {purgeStepRows(job).map((row) => {
        const state = stepStateOf(row);
        return (
          <li
            key={row.participant}
            className="flex items-center justify-between gap-3 py-2"
            data-testid="purge-step"
            data-participant={row.participant}
            data-state={state}
          >
            <span className="text-gray-600">
              {row.known ? t(`steps.${row.participant}`) : row.participant}
            </span>
            <span className={state === 'failed' ? 'font-medium text-red-600' : 'text-gray-900'}>
              {state === 'done' ? `✔ ${t('stepDone')}` : null}
              {state === 'failed' ? `✖ ${t('stepFailed')}` : null}
              {state === 'pending' ? `… ${t('stepPending')}` : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
