// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteAdminContentResponse } from '@ikaro/types';
import type { EditorView, LeadFormConfigDraft } from './hotsite-editor-views';
import {
  applyModuleConfig,
  buildPreviewDraft,
  cancelModuleConfig,
  commitModuleBuffer,
  isDetailedModuleDirty,
  isModuleBufferDirty,
} from './hotsite-module-buffer';
import { isModuleDataApplicable } from '@/features/platform/hotsite/module-data-applicable';

function makeDraft(leadFormData: Record<string, unknown>): HotsiteAdminContentResponse {
  return {
    branding: {},
    layout: [{ type: 'LEAD_FORM', enabled: true, data: leadFormData }],
    seo: {},
    updatedAt: '2026-08-26T00:00:00.000Z',
    isPublished: false,
  } as unknown as HotsiteAdminContentResponse;
}

function makeLayoutDraft(
  layout: HotsiteAdminContentResponse['layout'],
): HotsiteAdminContentResponse {
  return {
    branding: {},
    layout,
    seo: {},
    updatedAt: '2026-10-24T00:00:00.000Z',
    isPublished: false,
  } as unknown as HotsiteAdminContentResponse;
}

describe('section presentation in the buffer', () => {
  const ABOUT = { title: 'T', body: 'B', imagePosition: 'left' };

  it('is dirty when only the presentation differs from the committed module', () => {
    const draft = makeLayoutDraft([
      { type: 'ABOUT', enabled: true, data: ABOUT, presentation: { surface: 'primary' } },
    ]);

    expect(
      isModuleBufferDirty(
        { type: 'ABOUT', localData: { ...ABOUT, presentation: { surface: 'secondary' } } },
        draft,
        null,
      ),
    ).toBe(true);
  });

  it('is clean when the buffer carries the committed presentation, wherever the key sits', () => {
    const draft = makeLayoutDraft([
      {
        type: 'ABOUT',
        enabled: true,
        data: ABOUT,
        presentation: { surface: 'primary', padding: 'none' },
      },
    ]);

    expect(
      isModuleBufferDirty(
        {
          type: 'ABOUT',
          localData: { presentation: { padding: 'none', surface: 'primary' }, ...ABOUT },
        },
        draft,
        null,
      ),
    ).toBe(false);
  });

  it('is dirty when a presentation is added to a module that had none', () => {
    const draft = makeLayoutDraft([{ type: 'ABOUT', enabled: true, data: ABOUT }]);

    expect(
      isModuleBufferDirty(
        { type: 'ABOUT', localData: { ...ABOUT, presentation: { padding: 'none' } } },
        draft,
        null,
      ),
    ).toBe(true);
  });

  it('shows the buffer’s presentation in the preview, not in the module data', () => {
    const draft = makeLayoutDraft([{ type: 'ABOUT', enabled: true, data: ABOUT }]);

    const preview = buildPreviewDraft(draft, {
      type: 'ABOUT',
      localData: { ...ABOUT, presentation: { surface: 'primary' } },
    });

    expect(preview.layout[0]).toEqual({
      type: 'ABOUT',
      enabled: true,
      data: ABOUT,
      presentation: { surface: 'primary' },
    });
  });

  it('commits the buffer unchanged, presentation included', () => {
    const onCommit = vi.fn();
    const localData = { ...ABOUT, presentation: { surface: 'primary' } };

    commitModuleBuffer({ type: 'ABOUT', localData }, vi.fn(), onCommit);

    expect(onCommit).toHaveBeenCalledWith('ABOUT', localData);
  });

  // Negative guarantee: a half-typed colour must never reach the draft (the backend would refuse
  // the save and the client would drop the module).
  it('does not commit a presentation that fails the schema', () => {
    const onCommit = vi.fn();

    const committed = commitModuleBuffer(
      {
        type: 'ABOUT',
        localData: { ...ABOUT, presentation: { surface: 'custom', customColor: '#12' } },
      },
      vi.fn(),
      onCommit,
    );

    expect(committed).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('NAVIGATION and CONTENT_BLOCK buffers', () => {
  const NAVIGATION = { items: [{ label: 'Fotos', target: 'gallery' }] };

  it('commits a complete NAVIGATION buffer with no special-casing beyond its data', () => {
    const onCommit = vi.fn();

    const committed = commitModuleBuffer(
      { type: 'NAVIGATION', localData: NAVIGATION },
      vi.fn(),
      onCommit,
    );

    expect(committed).toBe(true);
    expect(onCommit).toHaveBeenCalledWith('NAVIGATION', NAVIGATION);
  });

  // Negative guarantee: the module stays open and nothing reaches the draft.
  it.each([
    ['NAVIGATION', { items: [{ label: '', target: 'gallery' }] }],
    [
      'CONTENT_BLOCK',
      { variant: 'collage-callout', title: 'T', images: [{ url: '' }, { url: '' }] },
    ],
    ['CONTENT_BLOCK', { variant: 'trust-grid', title: 'T', items: [{ label: 'só um' }] }],
  ] as const)('does not commit an incomplete %s buffer', (type, localData) => {
    const onCommit = vi.fn();

    expect(commitModuleBuffer({ type, localData }, vi.fn(), onCommit)).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits a complete CONTENT_BLOCK buffer', () => {
    const onCommit = vi.fn();
    const localData = { variant: 'image-statement', title: 'Quem somos' };

    expect(commitModuleBuffer({ type: 'CONTENT_BLOCK', localData }, vi.fn(), onCommit)).toBe(true);
    expect(onCommit).toHaveBeenCalledWith('CONTENT_BLOCK', localData);
  });

  describe('TRIAL_SIGNUP_CTA buffers', () => {
    const CTA = { title: 'Teste grátis', ctaLabel: 'Testar' };

    it('commits a complete buffer, with its section presentation alongside', () => {
      const onCommit = vi.fn();
      const localData = { ...CTA, presentation: { surface: 'primary' } };

      expect(commitModuleBuffer({ type: 'TRIAL_SIGNUP_CTA', localData }, vi.fn(), onCommit)).toBe(
        true,
      );
      expect(onCommit).toHaveBeenCalledWith('TRIAL_SIGNUP_CTA', localData);
    });

    // Negative guarantee: the module stays open and nothing reaches the draft.
    it.each([
      ['an empty title', { ...CTA, title: '' }],
      ['a title over 80 characters', { ...CTA, title: 'x'.repeat(81) }],
      ['an empty button label', { ...CTA, ctaLabel: '' }],
      ['a button label over 30 characters', { ...CTA, ctaLabel: 'x'.repeat(31) }],
      ['a subtitle over 200 characters', { ...CTA, subtitle: 'x'.repeat(201) }],
    ])('does not commit a buffer with %s', (_name, localData) => {
      const onCommit = vi.fn();

      expect(isModuleDataApplicable('TRIAL_SIGNUP_CTA', localData)).toBe(false);
      expect(commitModuleBuffer({ type: 'TRIAL_SIGNUP_CTA', localData }, vi.fn(), onCommit)).toBe(
        false,
      );
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  it('is clean for an untouched NAVIGATION buffer and dirty once an item changes', () => {
    const draft = makeLayoutDraft([{ type: 'NAVIGATION', enabled: true, data: NAVIGATION }]);

    expect(isModuleBufferDirty({ type: 'NAVIGATION', localData: NAVIGATION }, draft, null)).toBe(
      false,
    );
    expect(
      isModuleBufferDirty(
        { type: 'NAVIGATION', localData: { items: [{ label: 'Outro', target: 'gallery' }] } },
        draft,
        null,
      ),
    ).toBe(true);
  });
});

describe('hotsite module buffer helpers', () => {
  it('does not commit an invalid lead-form configuration', () => {
    const onLeadFormConfig = vi.fn();
    const onCommit = vi.fn();
    const onClearBanner = vi.fn();
    const onClose = vi.fn();
    const view: EditorView = {
      view: 'module-config',
      type: 'LEAD_FORM',
      localData: {
        audienceMode: 'CUSTOMER_ONLY',
        questions: [{ id: 'q1', label: '', type: 'TEXT', required: false, order: 0 }],
      },
    };

    applyModuleConfig(view, onLeadFormConfig, onCommit, onClearBanner, onClose);

    expect(onLeadFormConfig).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(onClearBanner).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  describe('cancelModuleConfig — LEAD_FORM (found live, 2026-08-26: the confirm dialog was showing unconditionally)', () => {
    // committed (layout[].data alone) never carries audienceMode/questions by design — the panel's
    // own localData does, once its GET fetch resolves. Without merging a matching baseline in,
    // committed and localData could never be equal, so every open+back showed the discard-confirm
    // dialog even with zero edits.
    it('does not require confirmation when nothing was actually edited', () => {
      const layoutData = { title: 'Fale com a gente', ctaLabel: 'Quero conversar' };
      const leadFormBaseline = {
        audienceMode: 'CUSTOMER_ONLY' as const,
        questions: [{ id: 'q1', label: 'Nome', type: 'TEXT' as const, required: true, order: 0 }],
      };
      const view: EditorView = {
        view: 'module-config',
        type: 'LEAD_FORM',
        // Exactly what LeadFormConfigPanel's own GET-sync converges localData to: teaser fields
        // plus the fetched audienceMode/questions, each question also carrying hasSubmissions
        // (a read-only annotation the baseline above never has).
        localData: {
          ...layoutData,
          audienceMode: leadFormBaseline.audienceMode,
          questions: leadFormBaseline.questions.map((q) => ({ ...q, hasSubmissions: true })),
        },
      };
      const onConfirmRequired = vi.fn();
      const onCancel = vi.fn();

      cancelModuleConfig(
        view,
        makeDraft(layoutData),
        leadFormBaseline,
        onConfirmRequired,
        onCancel,
      );

      expect(onConfirmRequired).not.toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledOnce();
    });

    it('requires confirmation when a teaser field was actually edited', () => {
      const layoutData = { title: 'Fale com a gente', ctaLabel: 'Quero conversar' };
      const leadFormBaseline = { audienceMode: 'CUSTOMER_ONLY' as const, questions: [] };
      const view: EditorView = {
        view: 'module-config',
        type: 'LEAD_FORM',
        localData: { ...layoutData, title: 'Título editado', ...leadFormBaseline },
      };
      const onConfirmRequired = vi.fn();
      const onCancel = vi.fn();

      cancelModuleConfig(
        view,
        makeDraft(layoutData),
        leadFormBaseline,
        onConfirmRequired,
        onCancel,
      );

      expect(onConfirmRequired).toHaveBeenCalledOnce();
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('requires confirmation when audienceMode was actually edited', () => {
      const layoutData = { title: 'Fale com a gente', ctaLabel: 'Quero conversar' };
      const leadFormBaseline = { audienceMode: 'GUEST_AND_CUSTOMER' as const, questions: [] };
      const view: EditorView = {
        view: 'module-config',
        type: 'LEAD_FORM',
        localData: { ...layoutData, audienceMode: 'CUSTOMER_ONLY', questions: [] },
      };
      const onConfirmRequired = vi.fn();
      const onCancel = vi.fn();

      cancelModuleConfig(
        view,
        makeDraft(layoutData),
        leadFormBaseline,
        onConfirmRequired,
        onCancel,
      );

      expect(onConfirmRequired).toHaveBeenCalledOnce();
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('falls back to teaser-only comparison when no baseline is available yet (fetch still pending)', () => {
      const layoutData = { title: 'Fale com a gente', ctaLabel: 'Quero conversar' };
      const view: EditorView = {
        view: 'module-config',
        type: 'LEAD_FORM',
        localData: { ...layoutData },
      };
      const onConfirmRequired = vi.fn();
      const onCancel = vi.fn();

      cancelModuleConfig(view, makeDraft(layoutData), null, onConfirmRequired, onCancel);

      expect(onConfirmRequired).not.toHaveBeenCalled();
      expect(onCancel).toHaveBeenCalledOnce();
    });
  });

  describe('commitModuleBuffer', () => {
    const validConfig = {
      audienceMode: 'CUSTOMER_ONLY',
      questions: [{ id: 'q1', label: 'Nome', type: 'TEXT', required: true, order: 0 }],
    };

    it('commits an ordinary module buffer as it is', () => {
      const onLeadFormConfig = vi.fn();
      const onCommit = vi.fn();

      const committed = commitModuleBuffer(
        { type: 'CONTACT', localData: { title: 'Fale conosco' } },
        onLeadFormConfig,
        onCommit,
      );

      expect(committed).toBe(true);
      expect(onCommit).toHaveBeenCalledWith('CONTACT', { title: 'Fale conosco' });
      expect(onLeadFormConfig).not.toHaveBeenCalled();
    });

    it('never writes audienceMode/questions into the committed LEAD_FORM layout data', () => {
      const onLeadFormConfig = vi.fn();
      const onCommit = vi.fn();

      commitModuleBuffer(
        { type: 'LEAD_FORM', localData: { title: 'Olá', ...validConfig } },
        onLeadFormConfig,
        onCommit,
      );

      expect(onCommit).toHaveBeenCalledWith('LEAD_FORM', { title: 'Olá' });
      expect(onLeadFormConfig).toHaveBeenCalledWith(validConfig);
    });

    it('commits nothing for a LEAD_FORM buffer with an invalid question', () => {
      const onLeadFormConfig = vi.fn();
      const onCommit = vi.fn();

      const committed = commitModuleBuffer(
        {
          type: 'LEAD_FORM',
          localData: {
            audienceMode: 'CUSTOMER_ONLY',
            questions: [
              {
                id: 'q1',
                label: 'Serviço',
                type: 'SINGLE_CHOICE',
                required: true,
                order: 0,
                options: [''],
              },
            ],
          },
        },
        onLeadFormConfig,
        onCommit,
      );

      expect(committed).toBe(false);
      expect(onCommit).not.toHaveBeenCalled();
      expect(onLeadFormConfig).not.toHaveBeenCalled();
    });

    it('commits nothing for a LEAD_FORM buffer without a LeadFormConfig portion', () => {
      const onCommit = vi.fn();

      expect(
        commitModuleBuffer({ type: 'LEAD_FORM', localData: { title: 'Olá' } }, vi.fn(), onCommit),
      ).toBe(false);
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  describe('isModuleBufferDirty', () => {
    const draft = {
      branding: {},
      layout: [
        { type: 'CONTACT', enabled: true, data: { title: 'Fale conosco' } },
        { type: 'LEAD_FORM', enabled: true, data: { title: 'Olá' } },
      ],
      seo: {},
      updatedAt: '2026-08-26T00:00:00.000Z',
      isPublished: false,
    } as unknown as HotsiteAdminContentResponse;
    const baseline: LeadFormConfigDraft = { audienceMode: 'CUSTOMER_ONLY', questions: [] };

    it('is clean when the buffer equals the committed layout data', () => {
      expect(
        isModuleBufferDirty({ type: 'CONTACT', localData: { title: 'Fale conosco' } }, draft, null),
      ).toBe(false);
    });

    it('is dirty once a field differs from the committed layout data', () => {
      expect(
        isModuleBufferDirty({ type: 'CONTACT', localData: { title: 'Outro' } }, draft, null),
      ).toBe(true);
    });

    it('is clean for a LEAD_FORM buffer that only carries the baseline LeadFormConfig', () => {
      expect(
        isModuleBufferDirty(
          { type: 'LEAD_FORM', localData: { title: 'Olá', ...baseline } },
          draft,
          baseline,
        ),
      ).toBe(false);
    });

    it('is clean for a LEAD_FORM buffer whose LeadFormConfig portion has not loaded yet, even when the baseline has', () => {
      expect(
        isModuleBufferDirty({ type: 'LEAD_FORM', localData: { title: 'Olá' } }, draft, baseline),
      ).toBe(false);
    });

    it('is still dirty for a LEAD_FORM buffer without the portion when its teaser was edited', () => {
      expect(
        isModuleBufferDirty({ type: 'LEAD_FORM', localData: { title: 'Outro' } }, draft, baseline),
      ).toBe(true);
    });

    it('is dirty when a LEAD_FORM buffer changes the audience mode', () => {
      expect(
        isModuleBufferDirty(
          {
            type: 'LEAD_FORM',
            localData: { title: 'Olá', audienceMode: 'GUEST_AND_CUSTOMER', questions: [] },
          },
          draft,
          baseline,
        ),
      ).toBe(true);
    });
  });

  describe('buildPreviewDraft', () => {
    const draft = {
      branding: {},
      layout: [
        { type: 'CONTACT', enabled: true, data: { title: 'Antes' } },
        { type: 'HERO', enabled: true, data: { title: 'Hero' } },
      ],
      seo: {},
      updatedAt: '2026-08-26T00:00:00.000Z',
      isPublished: false,
    } as unknown as HotsiteAdminContentResponse;

    it('returns the draft itself when no module is open', () => {
      expect(buildPreviewDraft(draft, null)).toBe(draft);
    });

    it('merges the open buffer into its module without touching the others or the draft', () => {
      const preview = buildPreviewDraft(draft, { type: 'CONTACT', localData: { title: 'Depois' } });

      expect(preview.layout).toEqual([
        { type: 'CONTACT', enabled: true, data: { title: 'Depois' } },
        { type: 'HERO', enabled: true, data: { title: 'Hero' } },
      ]);
      expect(draft.layout[0]?.data).toEqual({ title: 'Antes' });
    });

    it('strips the LeadFormConfig portion from a LEAD_FORM buffer', () => {
      const withLeadForm = {
        ...draft,
        layout: [{ type: 'LEAD_FORM', enabled: true, data: {} }],
      } as unknown as HotsiteAdminContentResponse;

      const preview = buildPreviewDraft(withLeadForm, {
        type: 'LEAD_FORM',
        localData: { title: 'Olá', audienceMode: 'CUSTOMER_ONLY', questions: [{ id: 'q1' }] },
      });

      expect(preview.layout[0]?.data).toEqual({ title: 'Olá' });
    });
  });
});

describe('isDetailedModuleDirty', () => {
  const ABOUT = { title: 'T', body: 'B', imagePosition: 'left' };
  const draft = makeLayoutDraft([{ type: 'ABOUT', enabled: true, data: ABOUT }]);
  const edited = { ...ABOUT, title: 'Changed' };

  it('is dirty for an edited module-config screen', () => {
    const view: EditorView = { view: 'module-config', type: 'ABOUT', localData: edited };

    expect(isDetailedModuleDirty(view, draft, null)).toBe(true);
  });

  it('is dirty for the preview of an edited module, which retains the unapplied localData', () => {
    const view: EditorView = { view: 'module-config-preview', type: 'ABOUT', localData: edited };

    expect(isDetailedModuleDirty(view, draft, null)).toBe(true);
  });

  it('is clean for an untouched module-config screen and its preview', () => {
    expect(
      isDetailedModuleDirty(
        { view: 'module-config', type: 'ABOUT', localData: ABOUT },
        draft,
        null,
      ),
    ).toBe(false);
    expect(
      isDetailedModuleDirty(
        { view: 'module-config-preview', type: 'ABOUT', localData: ABOUT },
        draft,
        null,
      ),
    ).toBe(false);
  });

  it('is clean on the tabs and the page preview, which hold no module buffer', () => {
    expect(isDetailedModuleDirty({ view: 'tabs' }, draft, null)).toBe(false);
    expect(isDetailedModuleDirty({ view: 'preview' }, draft, null)).toBe(false);
  });
});
