'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import type { BillingOperatorAdjustPreviewResponse, FeatureKey } from '@ikaro/types';
import { FeedbackMessage, type FeedbackModel } from '@/shared/components/ui/feedback-message';
import { extractProblemDetailShape } from '@/shared/lib/api/errors';
import { resolveErrorMessageFromApiError } from '@/shared/lib/i18n/resolve-error-message';
import { useResolvedLocale } from '@/shared/lib/i18n/use-resolved-locale';
import type { OperatorAdjustRequest } from '../../../api/operator';
import { useOperatorFormatters } from '../../../hooks/useOperatorFormatters';
import {
  useAdjustApply,
  useAdjustPreview,
  useOperatorPrices,
} from '../../../hooks/useOperatorPrices';
import {
  DEFAULT_ROUND_TO_MINOR,
  currencyOfCountry,
  parsePercent,
} from '../../../model/price-change';
import { PriceAdjustForm, type AdjustField, type AdjustValues } from './PriceAdjustForm';
import { PriceAdjustPreview } from './PriceAdjustPreview';

const LIST = '/dashboard/platform/prices';
const REASON_MAX = 500;

const EMPTY: AdjustValues = {
  percent: '',
  roundToMinor: DEFAULT_ROUND_TO_MINOR,
  effectiveFrom: '',
  reason: '',
  excluded: [],
};

interface PriceAdjustPageProps {
  readonly countryCode: string;
}

function invalidFields(values: AdjustValues): AdjustField[] {
  const fields: AdjustField[] = [];
  if (parsePercent(values.percent) === null) fields.push('percent');
  if (values.effectiveFrom === '') fields.push('effectiveFrom');
  if (values.reason.trim() === '' || values.reason.length > REASON_MAX) fields.push('reason');
  return fields;
}

// The percentage adjustment of every price of a country (UC-112): the form, then the dry-run preview,
// then the apply that carries the preview's hash. The three steps share one request body, so what is
// applied is exactly what was previewed.
export function PriceAdjustPage({
  countryCode,
}: Readonly<PriceAdjustPageProps>): React.JSX.Element {
  const t = useTranslations('dashboard.platform.prices.adjust');
  const router = useRouter();
  const locale = useResolvedLocale();
  const prices = useOperatorPrices(countryCode);
  const formatters = useOperatorFormatters(
    prices.data?.currency ?? currencyOfCountry(countryCode) ?? 'BRL',
    countryCode,
  );
  const previewMutation = useAdjustPreview();
  const applyMutation = useAdjustApply();
  const [values, setValues] = useState<AdjustValues>(EMPTY);
  const [invalid, setInvalid] = useState<readonly AdjustField[]>([]);
  const [preview, setPreview] = useState<BillingOperatorAdjustPreviewResponse | null>(null);
  // The exact request the preview was run with: the preview screen and the apply use this one, never the
  // form's current fields.
  const [previewed, setPreviewed] = useState<OperatorAdjustRequest | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  const request = useMemo<OperatorAdjustRequest | null>(() => {
    const percent = parsePercent(values.percent);
    if (percent === null) return null;
    return {
      countryCode,
      percent,
      roundToMinor: values.roundToMinor,
      effectiveFrom: values.effectiveFrom,
      reason: values.reason.trim(),
      exclude: values.excluded.map((key) => {
        const [featureKey, tier] = key.split(':');
        return { featureKey: featureKey as FeatureKey, tier: tier ?? 'STANDARD' };
      }),
    };
  }, [countryCode, values]);

  const paneError = (title: string, body: string): FeedbackModel => ({
    variant: 'error',
    title,
    body,
    testId: 'adjust-feedback',
  });

  async function runPreview(): Promise<void> {
    setFailure(null);
    const bad = invalidFields(values);
    setInvalid(bad);
    if (bad.length > 0 || request === null) return;
    try {
      const result = await previewMutation.mutateAsync(request);
      setPreviewed(request);
      setPreview(result);
    } catch (error) {
      setFailure(error);
    }
  }

  async function apply(): Promise<void> {
    if (preview === null || previewed === null) return;
    setFailure(null);
    try {
      const done = await applyMutation.mutateAsync({
        ...previewed,
        expectedPreviewHash: preview.previewHash,
      });
      const query = new URLSearchParams({
        done: 'adjust',
        country: countryCode,
        versions: String(done.versions),
        tenants: String(done.affectedTenants),
        date: preview.effectiveFrom,
      });
      router.push(`${LIST}?${query.toString()}`);
    } catch (error) {
      setFailure(error);
    }
  }

  const failureBody = failure === null ? null : resolveErrorMessageFromApiError(failure, locale);
  // The prices moved since the preview: the apply changed nothing, so the way out is a new preview.
  const batchChanged = extractProblemDetailShape(failure)?.code === 'BILLING_PRICE_BATCH_CHANGED';

  if (preview !== null) {
    const feedback: FeedbackModel | null =
      failureBody === null
        ? null
        : {
            ...paneError(
              batchChanged ? t('preview.changedTitle') : t('preview.failureTitle'),
              failureBody,
            ),
            ...(batchChanged
              ? {
                  onRetry: () => {
                    setPreview(null);
                    setPreviewed(null);
                    setFailure(null);
                  },
                  retryLabel: t('preview.regenerate'),
                }
              : {}),
          };
    return (
      <PriceAdjustPreview
        preview={preview}
        countryCode={countryCode}
        percent={previewed?.percent ?? 0}
        roundToMinor={previewed?.roundToMinor ?? values.roundToMinor}
        formatters={formatters}
        onApply={() => void apply()}
        onBack={() => {
          setPreview(null);
          setPreviewed(null);
          setFailure(null);
        }}
        pending={applyMutation.isPending}
        feedback={feedback}
      />
    );
  }

  // The exclusions come from the price list: without it the form would hide them and still preview
  // (and apply) a change to every price, so the form waits for the list and offers a retry.
  if (prices.isError) {
    return (
      <FeedbackMessage
        title={t('loadErrorTitle')}
        onRetry={() => void prices.refetch()}
        retryLabel={t('retry')}
        testId="adjust-load-error"
      >
        {t('loadErrorBody')}
      </FeedbackMessage>
    );
  }
  if (prices.data === undefined) {
    return (
      <div
        aria-busy="true"
        data-testid="adjust-skeleton"
        className="h-72 animate-pulse rounded-lg bg-gray-100"
      />
    );
  }

  let feedback: FeedbackModel | null = null;
  if (invalid.length > 0) feedback = paneError(t('failureTitle'), t('invalid'));
  else if (failureBody !== null) feedback = paneError(t('failureTitle'), failureBody);
  return (
    <PriceAdjustForm
      countryCode={countryCode}
      prices={prices.data.items}
      values={values}
      onChange={setValues}
      onSubmit={() => void runPreview()}
      invalid={invalid}
      pending={previewMutation.isPending}
      feedback={feedback}
      formatters={formatters}
    />
  );
}
