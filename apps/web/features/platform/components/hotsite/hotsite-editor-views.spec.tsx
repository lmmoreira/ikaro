// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteAdminContentResponse } from '@ikaro/types';
import {
  buildModuleBuffer,
  configureModule,
  extractLeadFormConfig,
  hasInvalidLeadFormQuestion,
  mergeLocalDataIntoLayout,
  executeUnpublish,
  ModuleConfigView,
  stripLeadFormConfig,
} from './hotsite-editor-views';
import { LockedModulePanelsProvider } from './locked-module-panels-context';

function makeDraft(leadFormData: Record<string, unknown>): HotsiteAdminContentResponse {
  return {
    branding: {},
    layout: [{ type: 'LEAD_FORM', enabled: true, data: leadFormData }],
    seo: {},
    updatedAt: '2026-08-26T00:00:00.000Z',
    isPublished: false,
  } as unknown as HotsiteAdminContentResponse;
}

describe('hotsite editor lead-form view helpers', () => {
  it('strips submission metadata before building the editable config', () => {
    const config = extractLeadFormConfig({
      audienceMode: 'CUSTOMER_ONLY',
      questions: [
        { id: 'q1', label: 'Nome', type: 'TEXT', required: true, order: 0, hasSubmissions: true },
      ],
    });
    expect(config?.questions[0]).not.toHaveProperty('hasSubmissions');
  });

  it('returns null for an unknown audienceMode', () => {
    expect(extractLeadFormConfig({ audienceMode: 'EVERYONE', questions: [] })).toBeNull();
  });

  it('returns null when questions is missing', () => {
    expect(extractLeadFormConfig({ audienceMode: 'CUSTOMER_ONLY' })).toBeNull();
  });

  it('rejects incomplete choice questions', () => {
    expect(
      hasInvalidLeadFormQuestion({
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
      }),
    ).toBe(true);
  });

  it('strips audienceMode and questions while preserving teaser fields', () => {
    const stripped = stripLeadFormConfig({
      title: 'Fale com a gente',
      ctaLabel: 'Quero conversar',
      audienceMode: 'CUSTOMER_ONLY',
      questions: [{ id: 'q1', label: 'Nome', type: 'TEXT', required: true, order: 0 }],
    });
    expect(stripped).toEqual({ title: 'Fale com a gente', ctaLabel: 'Quero conversar' });
  });
});

describe('mergeLocalDataIntoLayout', () => {
  const LAYOUT = [
    { type: 'ABOUT', enabled: true, data: { title: 'A' }, presentation: { surface: 'primary' } },
    { type: 'GALLERY', enabled: false, data: {} },
  ] as unknown as HotsiteAdminContentResponse['layout'];

  it('splits the folded presentation back onto the module entry', () => {
    const merged = mergeLocalDataIntoLayout(LAYOUT, 'ABOUT', {
      title: 'B',
      presentation: { padding: 'none' },
    });

    expect(merged[0]).toEqual({
      type: 'ABOUT',
      enabled: true,
      data: { title: 'B' },
      presentation: { padding: 'none' },
    });
  });

  // Negative guarantee: the reserved key must never leak into layout[].data, where the strict
  // schemas would reject it.
  it('never leaves the reserved key inside data', () => {
    const merged = mergeLocalDataIntoLayout(LAYOUT, 'ABOUT', {
      title: 'B',
      presentation: { padding: 'none' },
    });

    expect(merged[0].data).not.toHaveProperty('presentation');
  });

  it('removes the module’s presentation when the buffer no longer carries one', () => {
    const merged = mergeLocalDataIntoLayout(LAYOUT, 'ABOUT', { title: 'B' });

    expect(merged[0]).toEqual({ type: 'ABOUT', enabled: true, data: { title: 'B' } });
    expect(merged[0]).not.toHaveProperty('presentation');
  });

  it('leaves the other modules as they were', () => {
    const merged = mergeLocalDataIntoLayout(LAYOUT, 'ABOUT', { title: 'B' });

    expect(merged[1]).toBe(LAYOUT[1]);
  });
});

describe('module buffer helpers', () => {
  const LEAD_FORM_CONFIG = {
    audienceMode: 'CUSTOMER_ONLY' as const,
    questions: [],
  };

  it("builds a module's buffer from its layout data", () => {
    const draft = {
      layout: [{ type: 'ABOUT', enabled: true, data: { title: 'Sobre nós' } }],
    } as unknown as HotsiteAdminContentResponse;

    expect(buildModuleBuffer(draft, 'ABOUT', null)).toEqual({ title: 'Sobre nós' });
  });

  it('builds an empty buffer for a module the draft does not carry', () => {
    expect(buildModuleBuffer(makeDraft({}), 'ABOUT', null)).toEqual({});
  });

  it('folds the held LeadFormConfig portion into a LEAD_FORM buffer only', () => {
    const draft = makeDraft({ title: 'Receba uma proposta' });

    expect(buildModuleBuffer(draft, 'LEAD_FORM', LEAD_FORM_CONFIG)).toEqual({
      title: 'Receba uma proposta',
      ...LEAD_FORM_CONFIG,
    });
    expect(buildModuleBuffer(draft, 'LEAD_FORM', null)).toEqual({ title: 'Receba uma proposta' });
  });

  it('folds the module’s section presentation into its buffer', () => {
    const draft = {
      layout: [
        {
          type: 'ABOUT',
          enabled: true,
          data: { title: 'Sobre nós' },
          presentation: { surface: 'primary' },
        },
      ],
    } as unknown as HotsiteAdminContentResponse;

    expect(buildModuleBuffer(draft, 'ABOUT', null)).toEqual({
      title: 'Sobre nós',
      presentation: { surface: 'primary' },
    });
  });

  it('opens the module-config view on the same buffer', () => {
    const onConfigure = vi.fn();

    configureModule(makeDraft({ title: 'x' }), 'LEAD_FORM', LEAD_FORM_CONFIG, onConfigure);

    expect(onConfigure).toHaveBeenCalledWith({
      view: 'module-config',
      type: 'LEAD_FORM',
      localData: { title: 'x', ...LEAD_FORM_CONFIG },
    });
  });
});

describe('executeUnpublish', () => {
  it('drops the previous result, then reports success, without scrolling the page', async () => {
    const scrollTo = vi.spyOn(globalThis, 'scrollTo').mockImplementation(() => {});
    const onBanner = vi.fn();

    await executeUnpublish({ mutateAsync: vi.fn().mockResolvedValue({}) }, 'pt-BR', onBanner);

    expect(onBanner.mock.calls).toEqual([[null], [{ kind: 'unpublish', status: 'success' }]]);
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it('reports a failure with the resolved message, without scrolling the page', async () => {
    const scrollTo = vi.spyOn(globalThis, 'scrollTo').mockImplementation(() => {});
    const onBanner = vi.fn();

    await executeUnpublish(
      { mutateAsync: vi.fn().mockRejectedValue(new Error('boom')) },
      'pt-BR',
      onBanner,
    );

    expect(onBanner).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'unpublish', status: 'error' }),
    );
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });
});

describe('ModuleConfigView for a module the plan does not hold', () => {
  it('shows the locked card alone: no Apply, Preview or Cancel pane beside it', () => {
    renderWithIntl(
      <LockedModulePanelsProvider value={{ LEAD_FORM: <p data-testid="locked-card">locked</p> }}>
        <ModuleConfigView
          type="LEAD_FORM"
          layout={makeDraft({}).layout}
          localData={{}}
          onBack={vi.fn()}
          onApply={vi.fn()}
          onPreview={vi.fn()}
          onChange={vi.fn()}
        />
      </LockedModulePanelsProvider>,
    );

    expect(screen.getByTestId('locked-card')).toBeInTheDocument();
    expect(screen.queryByTestId('action-pane-desktop')).not.toBeInTheDocument();
    expect(screen.queryByTestId('module-config-apply-desktop')).not.toBeInTheDocument();
    expect(screen.queryByTestId('module-config-draft-note')).not.toBeInTheDocument();
  });
});
