'use client';

import { useTranslations } from 'next-intl';
import type { TrialSignupCtaModuleData } from '@ikaro/types';
import { PillSelect } from '@/shared/components/ui/pill-select';
import {
  readPresentation,
  withPresentation,
} from '@/features/platform/hotsite/module-presentation';
import {
  TRIAL_SIGNUP_CTA_LIMITS,
  trialSignupCtaIssues,
  type TrialSignupCtaTextField,
} from '@/features/platform/hotsite/trial-signup-cta-issues';
import { ConfigTextField } from './ConfigTextField';
import { SectionPresentationFields } from './SectionPresentationFields';
import {
  readModuleData,
  writeModuleData,
  type ModuleConfigPanelProps,
} from './module-config-panel.types';

export function TrialSignupCtaConfigPanel({
  data,
  onChange,
}: ModuleConfigPanelProps): React.JSX.Element {
  const t = useTranslations('dashboard.hotsitePage.layout.panels.trialSignupCta');
  const cta = readModuleData<TrialSignupCtaModuleData>(data);
  const issues = trialSignupCtaIssues(data);

  function update(patch: Partial<TrialSignupCtaModuleData>): void {
    onChange(writeModuleData({ ...cta, ...patch }));
  }

  function errorFor(field: TrialSignupCtaTextField, value: string): string | undefined {
    const issue = issues.find((candidate) => candidate.field === field);
    if (issue?.field !== field) return undefined;
    return t(`errors.${field}.${issue.reason}`, {
      max: TRIAL_SIGNUP_CTA_LIMITS[field],
      count: value.length,
    });
  }

  return (
    <div className="space-y-5">
      <ConfigTextField
        id="trial-signup-cta-title"
        label={t('titleLabel')}
        value={cta.title ?? ''}
        hint={t('titleHint', { max: TRIAL_SIGNUP_CTA_LIMITS.title })}
        maxLength={TRIAL_SIGNUP_CTA_LIMITS.title}
        error={errorFor('title', cta.title ?? '')}
        onChange={(title) => update({ title })}
      />

      <ConfigTextField
        id="trial-signup-cta-subtitle"
        label={t('subtitleLabel')}
        value={cta.subtitle ?? ''}
        hint={t('subtitleHint', { max: TRIAL_SIGNUP_CTA_LIMITS.subtitle })}
        maxLength={TRIAL_SIGNUP_CTA_LIMITS.subtitle}
        error={errorFor('subtitle', cta.subtitle ?? '')}
        onChange={(subtitle) => update({ subtitle: subtitle === '' ? undefined : subtitle })}
      />

      <ConfigTextField
        id="trial-signup-cta-cta-label"
        label={t('ctaLabelLabel')}
        value={cta.ctaLabel ?? ''}
        hint={t('ctaLabelHint', { max: TRIAL_SIGNUP_CTA_LIMITS.ctaLabel })}
        maxLength={TRIAL_SIGNUP_CTA_LIMITS.ctaLabel}
        error={errorFor('ctaLabel', cta.ctaLabel ?? '')}
        onChange={(ctaLabel) => update({ ctaLabel })}
      />

      <PillSelect
        label={t('variantLabel')}
        value={cta.variant ?? 'centered'}
        onChange={(variant) => update({ variant })}
        testId="trial-signup-cta-variant"
        options={[
          { value: 'centered', label: t('variantCentered') },
          { value: 'left-aligned', label: t('variantLeftAligned') },
        ]}
      />

      <SectionPresentationFields
        moduleType="TRIAL_SIGNUP_CTA"
        value={readPresentation(data)}
        onChange={(presentation) => onChange(withPresentation(data, presentation))}
      />
    </div>
  );
}
