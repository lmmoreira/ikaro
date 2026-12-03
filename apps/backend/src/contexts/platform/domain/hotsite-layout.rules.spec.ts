import { PlatformErrorCode } from '@ikaro/types';
import {
  HotsiteModuleDuplicateError,
  HotsiteModuleOwnerOnlyError,
  HotsiteNavigationNotFirstError,
  HotsiteNavigationTargetNotEnabledError,
  HotsitePresentationBackgroundNotAllowedError,
  HotsitePresentationNotAllowedError,
} from './errors/platform-domain.error';
import { HotsiteModule, HotsiteModulePresentation } from './hotsite-config.types';
import { assertValidLayoutStructure } from './hotsite-layout.rules';

const navigation = (
  targets: ('home' | 'service-list' | 'gallery' | 'testimonials' | 'about' | 'contact')[],
  enabled = true,
): HotsiteModule => ({
  type: 'NAVIGATION',
  enabled,
  data: { items: targets.map((target) => ({ label: target, target })) },
});

const trialCta = (enabled = true, presentation?: Record<string, unknown>): HotsiteModule =>
  ({
    type: 'TRIAL_SIGNUP_CTA',
    enabled,
    data: { title: 'Teste grátis', ctaLabel: 'Começar' },
    ...(presentation ? { presentation } : {}),
  }) as HotsiteModule;

const hero = (presentation?: HotsiteModulePresentation): HotsiteModule => ({
  type: 'HERO',
  enabled: true,
  data: { variant: 'centered', title: 'T', ctaLabel: 'Go', ctaTarget: 'booking-form' },
  ...(presentation ? { presentation } : {}),
});

const gallery = (enabled = true, presentation?: HotsiteModulePresentation): HotsiteModule => ({
  type: 'GALLERY',
  enabled,
  data: { images: [], layout: 'grid', maxVisible: 6 },
  ...(presentation ? { presentation } : {}),
});

const contact = (enabled = true): HotsiteModule => ({
  type: 'CONTACT',
  enabled,
  data: {
    showAddress: true,
    showPhone: true,
    showWhatsapp: true,
    showEmail: true,
    showMap: true,
  },
});

// An ordinary tenant: owner-only modules are covered by their own describe block below.
const NON_OWNER = { isPlatformOwner: false };
const OWNER = { isPlatformOwner: true };

describe('assertValidLayoutStructure', () => {
  it('accepts a legacy layout with no NAVIGATION and no presentation', () => {
    expect(() =>
      assertValidLayoutStructure([hero(), gallery(), contact()], NON_OWNER),
    ).not.toThrow();
  });

  it('accepts an empty layout', () => {
    expect(() => assertValidLayoutStructure([], NON_OWNER)).not.toThrow();
  });

  describe('one entry per module type', () => {
    it('rejects a second entry of the same type with PLATFORM_HOTSITE_MODULE_DUPLICATE', () => {
      const act = () => assertValidLayoutStructure([hero(), gallery(), hero()], NON_OWNER);
      expect(act).toThrow(HotsiteModuleDuplicateError);
      expect(act).toThrow(
        expect.objectContaining({ code: PlatformErrorCode.HOTSITE_MODULE_DUPLICATE }),
      );
    });
  });

  describe('NAVIGATION is always first', () => {
    it('accepts NAVIGATION at index 0', () => {
      expect(() =>
        assertValidLayoutStructure([navigation(['gallery']), hero(), gallery()], NON_OWNER),
      ).not.toThrow();
    });

    it('rejects NAVIGATION anywhere else with PLATFORM_HOTSITE_NAVIGATION_NOT_FIRST', () => {
      const act = () =>
        assertValidLayoutStructure([hero(), navigation(['gallery']), gallery()], NON_OWNER);
      expect(act).toThrow(HotsiteNavigationNotFirstError);
      expect(act).toThrow(
        expect.objectContaining({ code: PlatformErrorCode.HOTSITE_NAVIGATION_NOT_FIRST }),
      );
    });

    it('rejects a disabled NAVIGATION that is not first as well', () => {
      expect(() =>
        assertValidLayoutStructure([hero(), navigation([], false), gallery()], NON_OWNER),
      ).toThrow(HotsiteNavigationNotFirstError);
    });
  });

  describe('navigation targets must be enabled modules', () => {
    it('accepts targets that are all enabled in the same layout', () => {
      expect(() =>
        assertValidLayoutStructure(
          [navigation(['gallery', 'contact']), hero(), gallery(), contact()],
          NON_OWNER,
        ),
      ).not.toThrow();
    });

    it('accepts a Home link with no other module in the layout', () => {
      expect(() =>
        assertValidLayoutStructure([navigation(['home']), hero()], NON_OWNER),
      ).not.toThrow();
    });

    it('rejects a target whose module is disabled', () => {
      const act = () =>
        assertValidLayoutStructure([navigation(['gallery']), hero(), gallery(false)], NON_OWNER);
      expect(act).toThrow(HotsiteNavigationTargetNotEnabledError);
      expect(act).toThrow(
        expect.objectContaining({ code: PlatformErrorCode.HOTSITE_NAVIGATION_TARGET_NOT_ENABLED }),
      );
    });

    it('rejects a target whose module is absent from the layout', () => {
      expect(() => assertValidLayoutStructure([navigation(['about']), hero()], NON_OWNER)).toThrow(
        HotsiteNavigationTargetNotEnabledError,
      );
    });

    it('does not check the targets of a disabled NAVIGATION', () => {
      expect(() =>
        assertValidLayoutStructure([navigation(['about'], false), hero()], NON_OWNER),
      ).not.toThrow();
    });

    it('rejects a lead-form header CTA when LEAD_FORM is not enabled', () => {
      const withCta: HotsiteModule = {
        type: 'NAVIGATION',
        enabled: true,
        data: { items: [], cta: { label: 'Começar', target: 'lead-form' } },
      };
      expect(() => assertValidLayoutStructure([withCta, hero()], NON_OWNER)).toThrow(
        HotsiteNavigationTargetNotEnabledError,
      );
      const leadForm: HotsiteModule = {
        type: 'LEAD_FORM',
        enabled: true,
        data: { variant: 'centered', title: 'T', ctaLabel: 'Go' },
      } as HotsiteModule;
      expect(() =>
        assertValidLayoutStructure([withCta, hero(), leadForm], NON_OWNER),
      ).not.toThrow();
    });

    it('accepts a booking header CTA without any other module', () => {
      const withCta: HotsiteModule = {
        type: 'NAVIGATION',
        enabled: true,
        data: { items: [], cta: { label: 'Agendar', target: 'booking-form' } },
      };
      expect(() => assertValidLayoutStructure([withCta, hero()], NON_OWNER)).not.toThrow();
    });

    it('accepts an enabled NAVIGATION with no items', () => {
      expect(() => assertValidLayoutStructure([navigation([]), hero()], NON_OWNER)).not.toThrow();
    });
  });

  describe('presentation is only accepted on some module types', () => {
    it.each(['NAVIGATION', 'CHATBOT'] as const)('rejects presentation on %s', (type) => {
      const module = {
        type,
        enabled: true,
        data: type === 'NAVIGATION' ? { items: [] } : {},
        presentation: { surface: 'primary' },
      } as HotsiteModule;
      const act = () => assertValidLayoutStructure([module], NON_OWNER);
      expect(act).toThrow(HotsitePresentationNotAllowedError);
      expect(act).toThrow(
        expect.objectContaining({ code: PlatformErrorCode.HOTSITE_PRESENTATION_NOT_ALLOWED }),
      );
    });

    it('accepts a footer surface and rejects other footer presentation fields', () => {
      const footer = (presentation: HotsiteModule['presentation']): HotsiteModule => ({
        type: 'FOOTER',
        enabled: true,
        data: {},
        presentation,
      });
      expect(() =>
        assertValidLayoutStructure([footer({ surface: 'primary' })], NON_OWNER),
      ).not.toThrow();
      expect(() =>
        assertValidLayoutStructure(
          [footer({ surface: 'primary', padding: 'spacious' })],
          NON_OWNER,
        ),
      ).toThrow(HotsitePresentationNotAllowedError);
    });

    it('accepts presentation on a module that supports it', () => {
      expect(() =>
        assertValidLayoutStructure([hero({ surface: 'primary', contentWidth: 'wide' })], NON_OWNER),
      ).not.toThrow();
    });
  });

  describe('presentation.background is only accepted where the module has no background of its own', () => {
    const background = { imageUrl: 'tenants/t/hotsite/section-background/a.jpg' };

    it.each(['HERO', 'BOOKING_CTA', 'LEAD_FORM'] as const)(
      'rejects presentation.background on %s',
      (type) => {
        const data =
          type === 'HERO'
            ? { variant: 'centered', title: 'T', ctaLabel: 'Go', ctaTarget: 'booking-form' }
            : { title: 'T', ctaLabel: 'Go' };
        const module = { type, enabled: true, data, presentation: { background } } as HotsiteModule;
        const act = () => assertValidLayoutStructure([module], NON_OWNER);
        expect(act).toThrow(HotsitePresentationBackgroundNotAllowedError);
        expect(act).toThrow(
          expect.objectContaining({
            code: PlatformErrorCode.HOTSITE_PRESENTATION_BACKGROUND_NOT_ALLOWED,
          }),
        );
      },
    );

    it('still accepts a HERO presentation without a background, overlay included', () => {
      expect(() =>
        assertValidLayoutStructure(
          [hero({ overlay: { type: 'solid', color: '#000000', opacity: 0.4 } })],
          NON_OWNER,
        ),
      ).not.toThrow();
    });

    it('accepts presentation.background on a module with no background of its own', () => {
      expect(() =>
        assertValidLayoutStructure([gallery(true, { background })], NON_OWNER),
      ).not.toThrow();
    });
  });

  describe('owner-only modules (UC-131)', () => {
    it('accepts TRIAL_SIGNUP_CTA for the platform-owner tenant', () => {
      expect(() => assertValidLayoutStructure([hero(), trialCta()], OWNER)).not.toThrow();
    });

    it('rejects it for any other tenant with PLATFORM_HOTSITE_MODULE_OWNER_ONLY', () => {
      const act = () => assertValidLayoutStructure([hero(), trialCta()], NON_OWNER);
      expect(act).toThrow(HotsiteModuleOwnerOnlyError);
      expect(act).toThrow(
        expect.objectContaining({
          code: PlatformErrorCode.HOTSITE_MODULE_OWNER_ONLY,
          field: 'layout',
        }),
      );
    });

    it('rejects it for another tenant even when the entry is disabled (a hidden entry is still held)', () => {
      expect(() => assertValidLayoutStructure([hero(), trialCta(false)], NON_OWNER)).toThrow(
        HotsiteModuleOwnerOnlyError,
      );
    });

    it('still allows one entry per type for the owner', () => {
      expect(() => assertValidLayoutStructure([trialCta(), trialCta()], OWNER)).toThrow(
        HotsiteModuleDuplicateError,
      );
    });

    it('does not affect a layout that has no owner-only module', () => {
      expect(() => assertValidLayoutStructure([hero(), gallery()], NON_OWNER)).not.toThrow();
    });

    describe('its presentation is the section surface only', () => {
      it('accepts surface and customColor', () => {
        expect(() =>
          assertValidLayoutStructure(
            [trialCta(true, { surface: 'custom', customColor: '#112233' })],
            OWNER,
          ),
        ).not.toThrow();
      });

      it.each([
        ['contentWidth', { contentWidth: 'wide' }],
        ['minHeight', { minHeight: 'lg' }],
        ['padding', { padding: 'compact' }],
        ['overlay', { overlay: { type: 'solid', color: '#000000', opacity: 0.4 } }],
        ['background', { background: { imageUrl: 'tenants/t/x.webp' } }],
      ])('rejects %s', (_name, presentation) => {
        expect(() => assertValidLayoutStructure([trialCta(true, presentation)], OWNER)).toThrow(
          HotsitePresentationNotAllowedError,
        );
      });

      it('leaves the footer rule as it was: surface accepted, anything else rejected', () => {
        const footer = (presentation: Record<string, unknown>): HotsiteModule =>
          ({ type: 'FOOTER', enabled: true, data: {}, presentation }) as HotsiteModule;

        expect(() =>
          assertValidLayoutStructure([footer({ surface: 'primary' })], NON_OWNER),
        ).not.toThrow();
        expect(() =>
          assertValidLayoutStructure([footer({ padding: 'compact' })], NON_OWNER),
        ).toThrow(HotsitePresentationNotAllowedError);
      });
    });
  });
});
