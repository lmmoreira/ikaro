import Link from 'next/link';
import type React from 'react';
import type { TrialSignupCtaModuleData } from '@ikaro/types';
import { sectionHeadingStyle } from '@/features/platform/hotsite/module-styles';
import { textColumnWidthClass } from '@/features/platform/hotsite/section-presentation';
import { HotsiteSectionShell, type SectionPresentationProps } from './HotsiteSectionShell';

interface TrialSignupCtaModuleProps extends SectionPresentationProps {
  readonly data: TrialSignupCtaModuleData;
}

// The default band is painted with --ba-secondary, so its text takes the matching derived tokens
// (a tenant whose text colour is close to its secondary colour would otherwise lose the copy); an
// explicit section surface carries its own --ba-section-text, which wins.
const BAND_TEXT = 'var(--ba-section-text, var(--ba-secondary-text))';
const BAND_MUTED_TEXT = 'var(--ba-section-text, var(--ba-secondary-muted))';

const btnStyle: React.CSSProperties = {
  backgroundColor: 'var(--ba-btn-bg)',
  color: 'var(--ba-btn-text)',
  borderColor: 'var(--ba-btn-border)',
  borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
};

// The branded button tokens are drawn from the tenant's primary colour, so on an explicit section
// surface (a primary background, a custom colour) an outline or ghost button would vanish into it.
// There the button is the surface inverted: its own contrast-safe text colour as the fill.
const surfaceBtnStyle: React.CSSProperties = {
  backgroundColor: 'var(--ba-section-text)',
  color: 'var(--ba-section-bg)',
  borderColor: 'var(--ba-section-text)',
  borderRadius: 'var(--ba-btn-radius, var(--ba-radius))',
};

const BTN_CLASS = 'inline-block border-2 px-8 py-3 font-semibold transition-all hover:opacity-90';

export function TrialSignupCtaModule({
  data,
  presentation,
  sectionTokens,
}: TrialSignupCtaModuleProps): React.JSX.Element {
  const variant = data.variant ?? 'centered';
  const alignment = variant === 'left-aligned' ? 'text-left' : 'mx-auto text-center';

  return (
    <HotsiteSectionShell
      id="trial-signup"
      className="px-6 py-12"
      dataVariant={variant}
      legacyBackground="var(--ba-secondary)"
      flow
      presentation={presentation}
      sectionTokens={sectionTokens}
    >
      <div
        className={`${alignment} ${textColumnWidthClass(presentation?.contentWidth, 'max-w-2xl')}`}
      >
        <h2
          className="mb-3 text-2xl font-bold"
          style={{ ...sectionHeadingStyle, color: BAND_TEXT }}
        >
          {data.title}
        </h2>
        {data.subtitle && (
          <p
            className="mb-6"
            style={{ color: BAND_MUTED_TEXT }}
            data-testid="trial-signup-cta-subtitle"
          >
            {data.subtitle}
          </p>
        )}
        <Link
          href="/ikaro-trial"
          style={sectionTokens ? surfaceBtnStyle : btnStyle}
          className={sectionTokens ? BTN_CLASS : `${BTN_CLASS} hover:bg-[var(--ba-btn-hover-bg)]`}
          data-testid="trial-signup-cta-link"
        >
          {data.ctaLabel}
        </Link>
      </div>
    </HotsiteSectionShell>
  );
}
