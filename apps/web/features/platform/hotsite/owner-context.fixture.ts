import type { LayoutOwnerContext } from './default-layout';

const TRIAL_SIGNUP_CTA_DEFAULT = {
  title: 'Teste grátis por 14 dias',
  ctaLabel: 'Testar grátis por 14 dias',
} as const;

export const NON_OWNER_CONTEXT: LayoutOwnerContext = {
  isPlatformOwner: false,
  trialSignupCtaDefault: TRIAL_SIGNUP_CTA_DEFAULT,
};

export const OWNER_CONTEXT: LayoutOwnerContext = {
  isPlatformOwner: true,
  trialSignupCtaDefault: TRIAL_SIGNUP_CTA_DEFAULT,
};
