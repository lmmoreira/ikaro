import type React from 'react';
import type { StoryObj } from '@storybook/nextjs-vite';
import type { HotsiteBrandingResponse } from '@ikaro/types';
import { FONT_VARIABLES } from '@/features/platform/hotsite/font-config';
import { applyBranding } from '../../features/platform/hotsite/apply-branding';
import { DEFAULT_HOTSITE_BRANDING } from '../../features/platform/hotsite/default-branding';

// The tenant branding a branded entry is shown under (TD78 Story 10). Every value goes through the
// real `applyBranding()`, so the tokens a story reads are the ones a tenant's page gets. The default
// is what a new tenant starts with; the two custom presets are what a tenant can choose in the
// editor (colours, radius, button style, spacing, shadow, heading weight and case). A custom
// palette is picked so its text pairs reach 4.5:1 (`branding.spec.ts` measures it): applyBranding
// does not guarantee that for every palette a tenant could type.
export interface BrandingPreset {
  /** The story name suffix and the label the entry prints. */
  readonly name: string;
  readonly branding: HotsiteBrandingResponse;
}

export const DEFAULT_PRESET: BrandingPreset = {
  name: 'Default',
  branding: DEFAULT_HOTSITE_BRANDING,
};

export const CUSTOM_PRESETS: readonly BrandingPreset[] = [
  {
    name: 'Forest, square, outline buttons',
    branding: {
      ...DEFAULT_HOTSITE_BRANDING,
      primaryColor: '#166534',
      secondaryColor: '#ECFDF5',
      backgroundColor: '#FFFFFF',
      textColor: '#052E16',
      headingFontFamily: 'Playfair Display',
      bodyFontFamily: 'Inter',
      borderRadius: 'sharp',
      buttonRadius: 'sharp',
      buttonStyle: 'outline',
      spacing: 'compact',
      shadowStyle: 'none',
      headingWeight: 800,
      headingTransform: 'uppercase',
    },
  },
  {
    name: 'Sunset, pill, filled buttons',
    branding: {
      ...DEFAULT_HOTSITE_BRANDING,
      primaryColor: '#C2410C',
      secondaryColor: '#FFF7ED',
      backgroundColor: '#FFFBF5',
      textColor: '#431407',
      headingFontFamily: 'Poppins',
      bodyFontFamily: 'Poppins',
      borderRadius: 'pill',
      buttonRadius: 'pill',
      buttonStyle: 'filled',
      spacing: 'spacious',
      shadowStyle: 'strong',
      headingWeight: 600,
    },
  },
];

export const ALL_PRESETS: readonly BrandingPreset[] = [DEFAULT_PRESET, ...CUSTOM_PRESETS];

// The tenant layout's root: the tokens `applyBranding()` returns, the page colours and the body
// font. It is the catalog's own frame (`data-catalog-frame`), so the generated HTML drops it and the
// prototype stylesheet supplies the default branding instead (`design-system/tokens/hotsite-defaults.css`).
// Layout is inline so the frame never reads a dashboard token or a Tailwind class.
export function BrandedFrame({
  preset = DEFAULT_PRESET,
  children,
}: {
  readonly preset?: BrandingPreset;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-catalog-frame=""
      // The font variables the tenant layout puts on its root: `--ba-body-font` is `var(--font-inter)`,
      // which resolves only where that variable is declared.
      className={FONT_VARIABLES.join(' ')}
      data-branding={preset.name}
      style={{
        ...applyBranding(preset.branding),
        backgroundColor: 'var(--ba-background)',
        color: 'var(--ba-text)',
        fontFamily: 'var(--ba-body-font)',
        padding: '1.5rem',
      }}
    >
      {children}
    </div>
  );
}

type Story = StoryObj;

// One story that shows every state of a component under one custom preset. A custom branding is
// gallery-only: its wrapper carries the tenant's hex values, which the generated HTML forbids.
export function presetStories(renderAllStates: () => React.ReactNode): Record<string, Story> {
  return Object.fromEntries(
    CUSTOM_PRESETS.map((preset) => [
      preset.name,
      {
        name: `Branding: ${preset.name}`,
        parameters: { catalogHtml: false },
        render: () => <BrandedFrame preset={preset}>{renderAllStates()}</BrandedFrame>,
      } satisfies Story,
    ]),
  );
}
