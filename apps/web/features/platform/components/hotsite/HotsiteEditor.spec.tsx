// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HotsiteAdminContentResponse, HotsiteManifestResponse } from '@ikaro/types';
import { finishDialogExit, holdDialogExit } from '@/shared/lib/dialog/dialog-exit.fixture';
import {
  makeTestQueryClient,
  NavigationGuardHarness,
  renderWithIntl,
  SHELL_NAV_PROBE_HREF,
} from '@/test-utils';
import {
  DashboardTopbarStatusProvider,
  useDashboardTopbarStatus,
} from '@/shells/dashboard/components/topbar-status-context';
import {
  updateHotsiteConfig,
  publishHotsite,
  unpublishHotsite,
  getLeadFormConfig,
  listHotsiteTemplates,
  applyHotsiteTemplate,
} from '@/features/platform/api/tenant-settings';
import { fetchManifestClient } from '@/features/platform/api';
import { fetchServicesClient } from '@/features/platform/hotsite/api/services';
import { ApiError } from '@/shared/lib/api/errors';
import { materializeLayout } from '@/features/platform/hotsite/default-layout';
import { HotsiteEditor } from './HotsiteEditor';
import { LockedModulePanelsProvider } from './locked-module-panels-context';
import { makeTemplateSummaries } from './templates-controller.fixture';
import { NON_OWNER_CONTEXT } from '@/features/platform/hotsite/owner-context.fixture';

const routerPush = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => '/dashboard/hotsite',
}));

vi.mock('@/features/platform/api/tenant-settings', () => ({
  getHotsiteConfig: vi.fn(),
  updateHotsiteConfig: vi.fn(),
  publishHotsite: vi.fn(),
  unpublishHotsite: vi.fn(),
  generateHotsiteImageSignedUrl: vi.fn(),
  deleteHotsiteImage: vi.fn(),
  featureBookingPhoto: vi.fn(),
  getLeadFormConfig: vi.fn(),
  updateLeadFormConfig: vi.fn(),
  listHotsiteTemplates: vi.fn(),
  applyHotsiteTemplate: vi.fn(),
}));

vi.mock('@/providers/tenant-provider', () => ({
  useTenant: () => ({ tenantId: 'tenant-a-id', tenantSlug: 'tenant-a' }),
}));

vi.mock('@/features/booking/api/booking', () => ({
  listBookings: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 50 }),
  getBooking: vi.fn(),
}));

// Only needed so the Preview view (opened either from the tabs or from module-config) can
// actually render its module content instead of getting stuck on its own load-error state — the
// existing pre-M18-S08 tests never inspected that content, only the always-rendered sidebar, so
// they don't depend on these resolving any particular way.
vi.mock('@/features/platform/api', () => ({ fetchManifestClient: vi.fn() }));
vi.mock('@/features/platform/hotsite/api/services', () => ({ fetchServicesClient: vi.fn() }));

const mockUpdateHotsiteConfig = vi.mocked(updateHotsiteConfig);
const mockPublishHotsite = vi.mocked(publishHotsite);
const mockUnpublishHotsite = vi.mocked(unpublishHotsite);
const mockFetchManifestClient = vi.mocked(fetchManifestClient);
const mockFetchServicesClient = vi.mocked(fetchServicesClient);
const mockGetLeadFormConfig = vi.mocked(getLeadFormConfig);
const mockListHotsiteTemplates = vi.mocked(listHotsiteTemplates);
const mockApplyHotsiteTemplate = vi.mocked(applyHotsiteTemplate);

const INITIAL: HotsiteAdminContentResponse = {
  branding: {
    primaryColor: '#2563eb',
    secondaryColor: '#eff6ff',
    backgroundColor: '#ffffff',
    textColor: '#111827',
    headingFontFamily: 'Inter',
    bodyFontFamily: 'Inter',
    logoUrl: '',
    borderRadius: 'rounded',
    buttonStyle: 'filled',
    spacing: 'comfortable',
    shadowStyle: 'subtle',
  },
  layout: [],
  seo: { title: null, description: null, ogImageUrl: '' },
  isPublished: true,
  updatedAt: '2026-07-01T00:00:00.000Z',
  isPlatformOwner: false,
};

const MANIFEST: HotsiteManifestResponse = {
  tenant: { id: 'tenant-a-id', name: 'Tenant A', slug: 'tenant-a' },
  branding: INITIAL.branding,
  layout: [],
  seo: INITIAL.seo,
  isPublished: true,
  business: { phone: null, email: null, address: null, socialLinks: null },
  localization: {
    language: 'pt-BR',
    currency: 'BRL',
    timezone: 'America/Sao_Paulo',
    phonePrefix: '+55',
    dateFormat: 'DD/MM/YYYY',
    timeFormat: '24h',
    numberFormat: '1.234,56',
    firstDayOfWeek: 0,
    address: {
      postalLabel: 'CEP',
      postalPlaceholder: '00000-000',
      stateLabel: 'UF',
      requireNeighborhood: true,
      neighborhoodLabel: 'Bairro',
      streetLabel: 'Rua',
      numberLabel: 'Número',
      complementLabel: 'Complemento',
      cityLabel: 'Cidade',
      lookupService: 'viacep',
    },
  },
  booking: { maxBookingAdvanceDays: 90 },
};

function TopbarOverrideProbe(): React.JSX.Element {
  const status = useDashboardTopbarStatus();
  return (
    <div>
      <p data-testid="probe-page-title">{status?.pageTitleOverride ?? 'none'}</p>
      <p data-testid="probe-back-label">{status?.backLabelOverride ?? 'none'}</p>
      <p data-testid="probe-onback">{status?.onBackOverride ? 'set' : 'none'}</p>
      {status?.onBackOverride && (
        <button type="button" data-testid="probe-trigger-back" onClick={status.onBackOverride}>
          back
        </button>
      )}
    </div>
  );
}

function withQueryClient(children: React.ReactNode): React.ReactElement {
  const queryClient = makeTestQueryClient();
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function renderVisualEditor(initial: HotsiteAdminContentResponse = INITIAL) {
  return renderWithIntl(withQueryClient(<HotsiteEditor initial={initial} />));
}

function renderEditorWithTopbarProbe(initial: HotsiteAdminContentResponse = INITIAL) {
  return renderWithIntl(
    withQueryClient(
      <DashboardTopbarStatusProvider>
        <TopbarOverrideProbe />
        <HotsiteEditor initial={initial} />
      </DashboardTopbarStatusProvider>,
    ),
  );
}

function visualCommand(command: string): HTMLElement {
  const match = screen
    .getAllByTestId('visual-command')
    .find((element) => element.dataset.command === command);
  if (!match) throw new Error(`No visual command "${command}"`);
  return match;
}

// The editor now opens in the visual editor; every case below that exercises the retained tabbed
// editor (tabs, Preview, module-config drill-down, Manifesto) enters it through "Editar em detalhes".
function renderDetailedEditor(initial: HotsiteAdminContentResponse = INITIAL) {
  const rendered = renderVisualEditor(initial);
  fireEvent.click(visualCommand('detail'));
  return rendered;
}

function renderDetailedEditorWithTopbarProbe() {
  const rendered = renderEditorWithTopbarProbe();
  fireEvent.click(visualCommand('detail'));
  return rendered;
}

describe('HotsiteEditor', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockUpdateHotsiteConfig.mockReset();
    mockPublishHotsite.mockReset();
    mockUnpublishHotsite.mockReset();
    mockFetchManifestClient.mockReset().mockResolvedValue(MANIFEST);
    mockFetchServicesClient.mockReset().mockResolvedValue([]);
    mockListHotsiteTemplates.mockReset().mockResolvedValue(makeTemplateSummaries());
    mockApplyHotsiteTemplate.mockReset();
    mockGetLeadFormConfig.mockReset().mockResolvedValue({
      title: '',
      ctaLabel: '',
      audienceMode: 'GUEST_AND_CUSTOMER',
      questions: [],
    });
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('loads with 5 tabs, Templates first, Branding active by default and Manifesto last', () => {
    renderDetailedEditor();

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Templates',
      'Branding',
      'Layout',
      'SEO',
      'Manifesto',
    ]);
    expect(screen.getByRole('tab', { name: 'Branding' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Layout' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'SEO' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Manifesto' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
    expect(screen.getByTestId('hotsite-primary-color')).toBeInTheDocument();
  });

  it('switches to Layout without triggering a network request, showing all 8 auto-materialized modules', async () => {
    const user = userEvent.setup();
    renderDetailedEditor();

    await user.click(screen.getByRole('tab', { name: 'Layout' }));

    expect(screen.getByRole('tab', { name: 'Layout' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('layout-tab-list')).toBeInTheDocument();
    const layoutRows = screen.getAllByTestId('layout-row');
    expect(layoutRows.find((el) => el.dataset.moduleType === 'HERO')).toBeInTheDocument();
    expect(layoutRows.find((el) => el.dataset.moduleType === 'FOOTER')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('switches to SEO showing the SeoTab fields bound to the draft', async () => {
    const user = userEvent.setup();
    renderDetailedEditor();

    await user.click(screen.getByRole('tab', { name: 'SEO' }));

    expect(screen.getByTestId('hotsite-seo-title')).toBeInTheDocument();
    expect(screen.getByTestId('hotsite-seo-description')).toBeInTheDocument();
  });

  it('renders Publicar alterações, Preview, and the unpublish action enabled by default', () => {
    renderDetailedEditor();

    expect(screen.getByTestId('hotsite-publish-desktop')).toBeEnabled();
    expect(screen.getByTestId('hotsite-publish-mobile')).toBeEnabled();
    expect(screen.getByTestId('hotsite-preview-desktop')).toBeEnabled();
    expect(screen.getByTestId('hotsite-preview-mobile')).toBeEnabled();
    expect(screen.getByTestId('hotsite-unpublish-button')).toBeEnabled();
  });

  describe('Visual editor (default view)', () => {
    const HERO_ENABLED: HotsiteAdminContentResponse = {
      ...INITIAL,
      layout: [
        {
          type: 'HERO',
          enabled: true,
          data: {
            variant: 'centered',
            title: 'Seu carro impecável',
            ctaLabel: 'Agendar agora',
            ctaTarget: 'booking-form',
          },
        },
      ],
    };

    it('opens in the visual editor, not the tabbed editor', () => {
      renderVisualEditor();

      expect(screen.getByTestId('visual-editor')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('goes to the tabbed editor via Editar em detalhes and back via the topbar without a reload', async () => {
      const user = userEvent.setup();
      renderEditorWithTopbarProbe();
      expect(screen.getByTestId('probe-onback')).toHaveTextContent('none');

      await user.click(visualCommand('detail'));
      expect(screen.getByRole('tablist')).toBeInTheDocument();
      expect(screen.getByTestId('probe-back-label')).toHaveTextContent('Voltar à edição visual');

      await user.click(screen.getByTestId('probe-trigger-back'));
      expect(screen.getByTestId('visual-editor')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.getByTestId('probe-onback')).toHaveTextContent('none');
    });

    it('keeps one shared draft across the visual -> detailed -> visual -> detailed round trip', async () => {
      const user = userEvent.setup();
      renderEditorWithTopbarProbe();
      await user.click(visualCommand('detail'));
      fireEvent.change(screen.getByTestId('hotsite-primary-color'), {
        target: { value: '#123456' },
      });

      await user.click(screen.getByTestId('probe-trigger-back'));
      await user.click(visualCommand('detail'));

      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#123456');
    });

    it('keeps the selected section across the round trip through the detailed editor', async () => {
      const user = userEvent.setup();
      renderEditorWithTopbarProbe(HERO_ENABLED);

      await user.click(await screen.findByTestId('preview-section-select', {}, { timeout: 5000 }));
      expect(screen.getByTestId('visual-preview-status')).toHaveTextContent('selecionado: Hero');

      await user.click(visualCommand('detail'));
      await user.click(screen.getByTestId('probe-trigger-back'));

      expect(screen.getByTestId('visual-preview-status')).toHaveTextContent('selecionado: Hero');
    });

    it('publishes from the visual editor, staying in it and showing the success banner', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderVisualEditor();

      await user.click(visualCommand('publish'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });
      expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1);
      expect(mockPublishHotsite).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('visual-editor')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('stays in the visual editor and shows the error banner when publishing fails', async () => {
      mockUpdateHotsiteConfig.mockRejectedValue(
        new ApiError(422, 'Invalid', { code: 'PLATFORM_HOTSITE_NO_ENABLED_MODULES' }),
      );
      const user = userEvent.setup();
      renderVisualEditor();

      await user.click(visualCommand('publish'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-error-banner')).toBeInTheDocument();
      });
      expect(mockPublishHotsite).not.toHaveBeenCalled();
      expect(screen.getByTestId('visual-editor')).toBeInTheDocument();
    });

    it('reports a publish error that names a field as a form-level message, marking no input', async () => {
      mockUpdateHotsiteConfig.mockRejectedValue(
        new ApiError(422, 'Invalid', {
          code: 'PLATFORM_HOTSITE_NO_ENABLED_MODULES',
          field: 'primaryColor',
        }),
      );
      const user = userEvent.setup();
      renderVisualEditor();
      await user.click(visualCommand('branding'));
      const primaryColor = screen.getByTestId('hotsite-primary-color');
      await user.clear(primaryColor);
      await user.type(primaryColor, '#123456');

      await user.click(visualCommand('publish'));

      expect(await screen.findByTestId('hotsite-action-error-banner')).toBeInTheDocument();
      expect(screen.getByTestId('hotsite-primary-color')).not.toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#123456');
    });

    it('drops the previous result as a new publish starts, then focuses the new one', async () => {
      mockUpdateHotsiteConfig.mockRejectedValueOnce(
        new ApiError(422, 'Invalid', { code: 'PLATFORM_HOTSITE_NO_ENABLED_MODULES' }),
      );
      const user = userEvent.setup();
      renderVisualEditor();
      await user.click(visualCommand('publish'));
      await screen.findByTestId('hotsite-action-error-banner');

      let finishSave: (value: typeof INITIAL) => void = () => {};
      mockUpdateHotsiteConfig.mockReturnValue(
        new Promise((resolve) => {
          finishSave = resolve;
        }),
      );
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      await user.click(visualCommand('publish'));

      expect(screen.queryByTestId('hotsite-action-error-banner')).not.toBeInTheDocument();
      finishSave({ ...INITIAL });
      expect(await screen.findByTestId('hotsite-action-success-banner')).toHaveFocus();
    });
  });

  describe('Visual editor — Organize modules and the module inspector', () => {
    type User = ReturnType<typeof userEvent.setup>;

    async function openModule(user: User, type: string): Promise<void> {
      const configure = screen
        .getAllByTestId('layout-row-configure')
        .find((el) => el.dataset.moduleType === type);
      await user.click(configure!);
    }

    async function openContactAndEdit(user: User): Promise<void> {
      await openModule(user, 'CONTACT');
      await user.click(await screen.findByTestId('contact-show-address'));
    }

    it('lists every module in the draft order in the inspector, with no module open', () => {
      renderVisualEditor();

      const structure = screen.getByTestId('visual-structure');
      expect(structure).toBeInTheDocument();
      expect(screen.getAllByTestId('layout-row').map((row) => row.dataset.moduleType)).toEqual(
        expect.arrayContaining(['HERO', 'CONTACT', 'FOOTER']),
      );
      expect(visualCommand('structure')).toBeEnabled();
    });

    it('opens the real panel of a module from its Configure button, without a request or a screen change', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      await openModule(user, 'CONTACT');

      expect(await screen.findByTestId('contact-show-address')).toBeInTheDocument();
      expect(screen.getByTestId('visual-preview')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('disables Publish with the hint while a module has unapplied edits, and re-enables it after Apply', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      expect(visualCommand('publish')).toBeEnabled();

      await openContactAndEdit(user);

      expect(visualCommand('publish')).toBeDisabled();
      expect(screen.getByTestId('visual-publish-mobile')).toBeDisabled();
      expect(screen.getByTestId('visual-publish-hint')).toHaveTextContent(
        'Aplique ou cancele primeiro',
      );

      await user.click(screen.getByTestId('visual-inspector-apply'));

      expect(visualCommand('publish')).toBeEnabled();
      expect(screen.queryByTestId('visual-publish-hint')).not.toBeInTheDocument();
    });

    it('Apply commits the edit into the shared draft and returns to the structure list', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'CONTACT');
      const showAddress = await screen.findByTestId('contact-show-address');
      const before = showAddress.getAttribute('aria-checked');

      await user.click(showAddress);
      await user.click(screen.getByTestId('visual-inspector-apply'));

      expect(screen.getByTestId('visual-structure')).toBeInTheDocument();
      await openModule(user, 'CONTACT');
      expect(
        (await screen.findByTestId('contact-show-address')).getAttribute('aria-checked'),
      ).not.toBe(before);
    });

    it('publishes the applied edit, never the unapplied buffer', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'CONTACT');
      const showAddress = await screen.findByTestId('contact-show-address');
      const initial = showAddress.getAttribute('aria-checked') === 'true';
      await user.click(showAddress);
      await user.click(screen.getByTestId('visual-inspector-apply'));

      await user.click(visualCommand('publish'));

      await waitFor(() => expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1));
      const contact = mockUpdateHotsiteConfig.mock.calls[0]![0].layout?.find(
        (module) => module.type === 'CONTACT',
      );
      expect((contact?.data as { showAddress?: boolean }).showAddress).toBe(!initial);
    });

    it('reloads an open clean module from the saved draft after Publish, so it is not dirty against the server-normalised data and Cancel needs no confirmation', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'CONTACT');
      const showAddress = await screen.findByTestId('contact-show-address');
      const before = showAddress.getAttribute('aria-checked') === 'true';
      // The server answers with data that differs from what the buffer holds (as when it promotes
      // a tmp/ image to its final path).
      mockUpdateHotsiteConfig.mockResolvedValue({
        ...INITIAL,
        layout: materializeLayout([], NON_OWNER_CONTEXT).map((module) =>
          module.type === 'CONTACT'
            ? { ...module, data: { ...module.data, showAddress: !before } }
            : module,
        ),
      });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });

      await user.click(visualCommand('publish'));

      await waitFor(() =>
        expect(screen.getByTestId('contact-show-address')).toHaveAttribute(
          'aria-checked',
          String(!before),
        ),
      );
      expect(visualCommand('publish')).toBeEnabled();
      await user.click(screen.getByTestId('visual-inspector-cancel'));
      expect(screen.queryByTestId('visual-module-discard-confirm')).not.toBeInTheDocument();
      expect(screen.getByTestId('visual-structure')).toBeInTheDocument();
    });

    it('Cancel on a clean buffer returns to the structure list without asking', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'CONTACT');
      await screen.findByTestId('contact-show-address');

      await user.click(screen.getByTestId('visual-inspector-cancel'));

      expect(screen.getByTestId('visual-structure')).toBeInTheDocument();
      expect(screen.queryByTestId('visual-module-discard-confirm')).not.toBeInTheDocument();
    });

    it('Cancel on a dirty buffer asks first, and Keep editing leaves the buffer and Publish blocked', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openContactAndEdit(user);
      const editedAddressState = screen
        .getByTestId('contact-show-address')
        .getAttribute('aria-checked');

      await user.click(screen.getByTestId('visual-inspector-cancel'));
      expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

      expect(screen.getByTestId('contact-show-address')).toBeInTheDocument();
      expect(screen.getByTestId('contact-show-address')).toHaveAttribute(
        'aria-checked',
        editedAddressState,
      );
      expect(visualCommand('publish')).toBeDisabled();
    });

    it('Cancel then Discard drops the edits and leaves the shared draft as it was', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'CONTACT');
      const showAddress = await screen.findByTestId('contact-show-address');
      const before = showAddress.getAttribute('aria-checked');
      await user.click(showAddress);

      await user.click(screen.getByTestId('visual-inspector-cancel'));
      await user.click(screen.getByTestId('visual-module-discard-confirm'));

      expect(screen.getByTestId('visual-structure')).toBeInTheDocument();
      await openModule(user, 'CONTACT');
      expect((await screen.findByTestId('contact-show-address')).getAttribute('aria-checked')).toBe(
        before,
      );
      expect(visualCommand('publish')).toBeEnabled();
    });

    it('never switches to another preview section from a dirty buffer without the decision', async () => {
      const user = userEvent.setup();
      renderVisualEditor({
        ...INITIAL,
        layout: [
          {
            type: 'HERO',
            enabled: true,
            data: {
              variant: 'centered',
              title: 'Seu carro',
              ctaLabel: 'Agendar',
              ctaTarget: 'booking-form',
            },
          },
        ],
      });
      await openContactAndEdit(user);

      const heroSelect = (
        await screen.findAllByTestId('preview-section-select', {}, { timeout: 5000 })
      ).find((el) => el.dataset.moduleType === 'HERO');
      await user.click(heroSelect!);

      expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();
      expect(screen.getByTestId('contact-show-address')).toBeInTheDocument();

      await user.click(screen.getByTestId('visual-module-discard-confirm'));
      expect(await screen.findByLabelText('Título *')).toBeInTheDocument();
      expect(screen.queryByTestId('contact-show-address')).not.toBeInTheDocument();
    });

    it('never enters the detailed editor from a dirty buffer without the decision', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openContactAndEdit(user);

      await user.click(visualCommand('detail'));

      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();

      await user.click(screen.getByTestId('visual-module-discard-confirm'));
      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });

    it('leaves a clean module open through the detailed round trip and reloads it from the draft', async () => {
      const user = userEvent.setup();
      renderEditorWithTopbarProbe();
      await openModule(user, 'CONTACT');
      await screen.findByTestId('contact-show-address');

      await user.click(visualCommand('detail'));
      await user.click(screen.getByTestId('probe-trigger-back'));

      expect(await screen.findByTestId('contact-show-address')).toBeInTheDocument();
      expect(visualCommand('publish')).toBeEnabled();
    });

    it('configures a disabled module, noting it is not in the preview', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      await openModule(user, 'CONTACT');

      expect(await screen.findByTestId('contact-show-address')).toBeInTheDocument();
      expect(screen.getByTestId('visual-inspector-disabled-note')).toBeInTheDocument();
    });

    it('shows no disabled note once the module is switched on from the list', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await user.click(screen.getByTestId('layout-row-toggle-CONTACT'));

      await openModule(user, 'CONTACT');

      expect(await screen.findByTestId('contact-show-address')).toBeInTheDocument();
      expect(screen.queryByTestId('visual-inspector-disabled-note')).not.toBeInTheDocument();
    });

    it('LEAD_FORM Apply keeps audienceMode/questions out of layout[].data in the published payload', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'LEAD_FORM');
      await screen.findByTestId('lead-form-config-panel');
      await user.click(
        screen
          .getAllByTestId('lead-form-audience-mode')
          .find((option) => option.dataset.value === 'CUSTOMER_ONLY')!,
      );
      await user.click(screen.getByTestId('visual-inspector-apply'));

      await user.click(visualCommand('publish'));

      await waitFor(() => expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1));
      const leadForm = mockUpdateHotsiteConfig.mock.calls[0]![0].layout?.find(
        (module) => module.type === 'LEAD_FORM',
      );
      expect(leadForm?.data).not.toHaveProperty('audienceMode');
      expect(leadForm?.data).not.toHaveProperty('questions');
    });

    it('an untouched LEAD_FORM is not dirty: Publish stays enabled and another section opens without a prompt', async () => {
      const user = userEvent.setup();
      renderVisualEditor({
        ...INITIAL,
        layout: [
          {
            type: 'HERO',
            enabled: true,
            data: {
              variant: 'centered',
              title: 'Seu carro',
              ctaLabel: 'Agendar',
              ctaTarget: 'booking-form',
            },
          },
        ],
      });
      await openModule(user, 'LEAD_FORM');
      await screen.findByTestId('lead-form-config-panel');

      expect(visualCommand('publish')).toBeEnabled();
      const heroSelect = (
        await screen.findAllByTestId('preview-section-select', {}, { timeout: 5000 })
      ).find((el) => el.dataset.moduleType === 'HERO');
      await user.click(heroSelect!);

      expect(screen.queryByTestId('visual-module-discard-confirm')).not.toBeInTheDocument();
      expect(await screen.findByLabelText('Título *')).toBeInTheDocument();
    });

    it('an invalid LEAD_FORM question blocks Apply and keeps the module open', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await openModule(user, 'LEAD_FORM');
      await screen.findByTestId('lead-form-config-panel');
      await user.click(screen.getByRole('button', { name: '+ Adicionar pergunta' }));

      await user.click(screen.getByTestId('visual-inspector-apply'));

      expect(screen.getByTestId('lead-form-config-panel')).toBeInTheDocument();
      expect(screen.queryByTestId('visual-structure')).not.toBeInTheDocument();
    });
  });

  describe('Templates (visual and detailed editors)', () => {
    type User = ReturnType<typeof userEvent.setup>;

    const BASE = 'https://storage.example.com/ikaro-public-staging';
    const OWN_HERO: HotsiteAdminContentResponse = {
      ...INITIAL,
      layout: [
        {
          type: 'HERO',
          enabled: true,
          data: {
            variant: 'centered',
            title: 'Seu carro',
            ctaLabel: 'Agendar',
            ctaTarget: 'booking-form',
            backgroundImageUrl: `${BASE}/tenants/tenant-a-id/hotsite/hero/mine.png`,
          },
        },
      ],
    };

    // What the BFF returns for an apply: the template's presentation, image fields resolved.
    function applied(
      id: 'casa47' | 'origem' | 'mimo-pet',
      color: string,
      sampleTestimonials = false,
    ) {
      return {
        content: {
          branding: { ...INITIAL.branding, primaryColor: color },
          layout: [
            {
              type: 'HERO' as const,
              enabled: true,
              data: {
                variant: 'centered',
                title: `Hero ${id}`,
                ctaLabel: 'Ir',
                ctaTarget: 'booking-form',
                backgroundImageUrl: `${BASE}/shared/hotsite-templates/${id}/v1/hero.webp`,
              },
            },
          ],
          seo: INITIAL.seo,
        },
        appliedTemplate: { id, version: 1 },
        appliedSampleTestimonials: sampleTestimonials,
      };
    }

    async function openTemplates(user: User): Promise<void> {
      await user.click(visualCommand('templates'));
      await screen.findAllByTestId('template-card');
    }

    async function applyCard(user: User, id: string): Promise<void> {
      const card = screen
        .getAllByTestId('template-card')
        .find((el) => el.dataset.templateId === id)!;
      await user.click(within(card).getByTestId('template-apply'));
    }

    async function primaryColor(user: User): Promise<string> {
      await user.click(visualCommand('branding'));
      return (screen.getByTestId('hotsite-primary-color') as HTMLInputElement).value;
    }

    it('opens the gallery from the first command, keeping the page preview', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      expect(screen.getAllByTestId('visual-command')[0].dataset.command).toBe('templates');
      await openTemplates(user);

      expect(
        within(screen.getByTestId('visual-inspector')).getByTestId('template-gallery'),
      ).toBeInTheDocument();
      expect(screen.getAllByTestId('template-card')).toHaveLength(6);
      expect(screen.getByTestId('visual-preview')).toBeInTheDocument();
    });

    it('applies a card to the local draft only: the colour changes, nothing is saved or published', async () => {
      mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
      const user = userEvent.setup();
      renderVisualEditor();
      await openTemplates(user);

      await applyCard(user, 'casa47');

      await waitFor(() =>
        expect(screen.getByTestId('template-selected-badge')).toBeInTheDocument(),
      );
      expect(await primaryColor(user)).toBe('#abcdef');
      expect(mockUpdateHotsiteConfig).not.toHaveBeenCalled();
      expect(mockPublishHotsite).not.toHaveBeenCalled();
    });

    it('sends the draft to the apply endpoint with its image fields as storage paths', async () => {
      mockApplyHotsiteTemplate.mockResolvedValue(applied('origem', '#112233'));
      const user = userEvent.setup();
      renderVisualEditor({
        ...INITIAL,
        layout: [
          {
            type: 'ABOUT',
            enabled: true,
            data: {
              title: 'Sobre',
              body: 'b',
              imagePosition: 'left',
              imageUrl: `${BASE}/shared/hotsite-templates/casa47/v1/about.webp`,
            },
          },
        ],
      });
      await openTemplates(user);

      await applyCard(user, 'origem');

      await waitFor(() => expect(mockApplyHotsiteTemplate).toHaveBeenCalledTimes(1));
      const [id, body] = mockApplyHotsiteTemplate.mock.calls[0];
      expect(id).toBe('origem');
      const about = body.content.layout.find((module) => module.type === 'ABOUT');
      expect(about?.data.imageUrl).toBe('shared/hotsite-templates/casa47/v1/about.webp');
    });

    it('shows the sample-testimonials notice only when the template brought them', async () => {
      mockApplyHotsiteTemplate
        .mockResolvedValueOnce(applied('origem', '#112233', true))
        .mockResolvedValueOnce(applied('casa47', '#445566', false));
      const user = userEvent.setup();
      renderVisualEditor();
      await openTemplates(user);

      await applyCard(user, 'origem');
      expect(await screen.findByTestId('template-sample-notice')).toBeInTheDocument();

      await applyCard(user, 'casa47');
      await waitFor(() =>
        expect(screen.queryByTestId('template-sample-notice')).not.toBeInTheDocument(),
      );
    });

    it('applies Mimo Pet and then Origem, highlighting only the latest', async () => {
      mockApplyHotsiteTemplate
        .mockResolvedValueOnce(applied('mimo-pet', '#111111'))
        .mockResolvedValueOnce(applied('origem', '#222222'));
      const user = userEvent.setup();
      renderVisualEditor();
      await openTemplates(user);

      await applyCard(user, 'mimo-pet');
      await waitFor(() =>
        expect(
          screen.getAllByTestId('template-card').find((el) => el.dataset.templateId === 'mimo-pet'),
        ).toHaveAttribute('data-selected', 'true'),
      );
      await applyCard(user, 'origem');

      await waitFor(() =>
        expect(
          screen.getAllByTestId('template-card').find((el) => el.dataset.templateId === 'origem'),
        ).toHaveAttribute('data-selected', 'true'),
      );
      expect(screen.getAllByTestId('template-selected-badge')).toHaveLength(1);
    });

    describe('a failed apply', () => {
      // Negative guarantee: the draft keeps its colour, nothing is selected, and there is no Undo.
      it('shows an alert with Retry and leaves the draft untouched', async () => {
        mockApplyHotsiteTemplate.mockRejectedValue(new Error('boom'));
        const user = userEvent.setup();
        renderVisualEditor();
        await openTemplates(user);

        await applyCard(user, 'casa47');

        expect(await screen.findByTestId('template-apply-error')).toBeInTheDocument();
        expect(screen.queryByTestId('template-selected-badge')).not.toBeInTheDocument();
        expect(screen.queryByTestId('template-undo')).not.toBeInTheDocument();
        expect(await primaryColor(user)).toBe('#2563eb');
      });
    });

    describe('replacing the manager’s own uploads', () => {
      it('asks first and does not call the API until confirmed', async () => {
        mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
        const user = userEvent.setup();
        renderVisualEditor(OWN_HERO);
        await openTemplates(user);

        await applyCard(user, 'casa47');

        expect(screen.getByTestId('apply-template-dialog')).toBeInTheDocument();
        expect(mockApplyHotsiteTemplate).not.toHaveBeenCalled();

        await user.click(screen.getByTestId('apply-template-confirm'));
        await waitFor(() => expect(mockApplyHotsiteTemplate).toHaveBeenCalledTimes(1));
      });

      it('Cancel leaves the draft untouched', async () => {
        const user = userEvent.setup();
        renderVisualEditor(OWN_HERO);
        await openTemplates(user);
        await applyCard(user, 'casa47');

        await user.click(screen.getByTestId('apply-template-cancel'));

        expect(mockApplyHotsiteTemplate).not.toHaveBeenCalled();
        expect(screen.queryByTestId('apply-template-dialog')).not.toBeInTheDocument();
        expect(screen.queryByTestId('template-selected-badge')).not.toBeInTheDocument();
      });

      it('applies without asking when the manager has no uploads of their own', async () => {
        mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
        const user = userEvent.setup();
        renderVisualEditor();
        await openTemplates(user);

        await applyCard(user, 'casa47');

        expect(screen.queryByTestId('apply-template-dialog')).not.toBeInTheDocument();
        await waitFor(() => expect(mockApplyHotsiteTemplate).toHaveBeenCalledTimes(1));
      });
    });

    describe('undo', () => {
      it('puts the previous presentation back', async () => {
        mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
        const user = userEvent.setup();
        renderVisualEditor();
        await openTemplates(user);
        await applyCard(user, 'casa47');
        await user.click(await screen.findByTestId('template-undo'));

        expect(screen.queryByTestId('template-selected-badge')).not.toBeInTheDocument();
        expect(screen.queryByTestId('template-undo')).not.toBeInTheDocument();
        expect(await primaryColor(user)).toBe('#2563eb');
      });

      it('asks first once the draft was edited after the apply', async () => {
        mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
        const user = userEvent.setup();
        renderVisualEditor();
        await openTemplates(user);
        await applyCard(user, 'casa47');
        await screen.findByTestId('template-undo');
        await user.click(visualCommand('branding'));
        const input = screen.getByTestId('hotsite-primary-color');
        await user.clear(input);
        await user.type(input, '#010203');
        await user.click(visualCommand('templates'));

        await user.click(screen.getByTestId('template-undo'));
        expect(screen.getByText(/descarta as edições feitas depois/)).toBeInTheDocument();

        await user.click(screen.getByTestId('template-undo-confirm'));
        expect(await primaryColor(user)).toBe('#2563eb');
      });

      it('is gone after a successful publish', async () => {
        mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
        mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
        mockPublishHotsite.mockResolvedValue({ isPublished: true });
        const user = userEvent.setup();
        renderVisualEditor();
        await openTemplates(user);
        await applyCard(user, 'casa47');
        await screen.findByTestId('template-undo');

        await user.click(visualCommand('publish'));

        await waitFor(() =>
          expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument(),
        );
        expect(screen.queryByTestId('template-undo')).not.toBeInTheDocument();
      });
    });

    it('saves with the template’s shared images as storage paths, so a later save keeps working', async () => {
      mockApplyHotsiteTemplate.mockResolvedValue(applied('casa47', '#abcdef'));
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderVisualEditor();
      await openTemplates(user);
      await applyCard(user, 'casa47');
      await screen.findByTestId('template-undo');

      await user.click(visualCommand('publish'));

      await waitFor(() => expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1));
      const saved = mockUpdateHotsiteConfig.mock.calls[0][0];
      const hero = saved.layout?.find((module) => module.type === 'HERO');
      expect(hero?.data.backgroundImageUrl).toBe('shared/hotsite-templates/casa47/v1/hero.webp');
    });

    it('keeps one selection across the visual -> detailed -> visual round trip', async () => {
      mockApplyHotsiteTemplate.mockResolvedValue(applied('origem', '#abcdef'));
      const user = userEvent.setup();
      renderEditorWithTopbarProbe();
      await openTemplates(user);
      await applyCard(user, 'origem');
      await screen.findByTestId('template-selected-badge');
      const selectedIds = (): (string | undefined)[] =>
        screen
          .getAllByTestId('template-card')
          .filter((el) => el.dataset.selected === 'true')
          .map((el) => el.dataset.templateId);

      await user.click(visualCommand('detail'));
      await user.click(screen.getByRole('tab', { name: 'Templates' }));
      expect(selectedIds()).toEqual(['origem']);

      await user.click(screen.getByTestId('probe-trigger-back'));
      await openTemplates(user);
      expect(selectedIds()).toEqual(['origem']);
      expect(await primaryColor(user)).toBe('#abcdef');
    });

    describe('dirty module buffer', () => {
      async function dirtyContact(user: User): Promise<void> {
        const configure = screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'CONTACT')!;
        await user.click(configure);
        await user.click(await screen.findByTestId('contact-show-address'));
      }

      // Negative guarantee: Cancel keeps the unapplied edit and the gallery never opens.
      it('parks the Templates context behind the discard confirmation; Cancel keeps the buffer', async () => {
        const user = userEvent.setup();
        renderVisualEditor();
        await dirtyContact(user);
        const editedAddressState = screen
          .getByTestId('contact-show-address')
          .getAttribute('aria-checked');

        await user.click(visualCommand('templates'));

        expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Continuar editando' }));
        expect(screen.getByTestId('contact-show-address')).toBeInTheDocument();
        expect(screen.getByTestId('contact-show-address')).toHaveAttribute(
          'aria-checked',
          editedAddressState,
        );
        expect(screen.queryByTestId('template-gallery')).not.toBeInTheDocument();
      });

      it('Discard lets the gallery open', async () => {
        const user = userEvent.setup();
        renderVisualEditor();
        await dirtyContact(user);
        await user.click(visualCommand('templates'));

        await user.click(screen.getByTestId('visual-module-discard-confirm'));

        expect(await screen.findByTestId('template-gallery')).toBeInTheDocument();
        expect(screen.queryByTestId('contact-show-address')).not.toBeInTheDocument();
      });
    });
  });

  describe('Visual editor — Branding and style and Sharing contexts', () => {
    type User = ReturnType<typeof userEvent.setup>;

    const HERO_ONLY: HotsiteAdminContentResponse = {
      ...INITIAL,
      layout: [
        {
          type: 'HERO',
          enabled: true,
          data: {
            variant: 'centered',
            title: 'Seu carro impecável',
            ctaLabel: 'Agendar agora',
            ctaTarget: 'booking-form',
          },
        },
      ],
    };

    async function setPrimaryColor(user: User, value: string): Promise<void> {
      const input = screen.getByTestId('hotsite-primary-color');
      await user.clear(input);
      await user.type(input, value);
    }

    it('opens the real Branding fields in the inspector, with the page preview still showing', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      await user.click(visualCommand('branding'));

      expect(
        within(screen.getByTestId('visual-inspector')).getByTestId('hotsite-primary-color'),
      ).toHaveValue('#2563eb');
      expect(visualCommand('branding')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('visual-preview-status')).toBeInTheDocument();
    });

    it('applies a branding edit to the draft preview immediately', async () => {
      const user = userEvent.setup();
      renderVisualEditor(HERO_ONLY);
      await user.click(visualCommand('branding'));

      await setPrimaryColor(user, '#ff0000');

      const content = await screen.findByTestId('hotsite-preview-content');
      expect(content.style.getPropertyValue('--ba-primary')).toBe('#ff0000');
    });

    it('opens the real SEO fields and the sharing simulation, replacing the page preview', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      await user.click(visualCommand('sharing'));

      expect(
        within(screen.getByTestId('visual-inspector')).getByTestId('hotsite-seo-title'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('visual-sharing-preview')).toBeInTheDocument();
      expect(screen.queryByTestId('visual-preview-status')).not.toBeInTheDocument();
    });

    it('updates both sharing cards as the title is typed, and shows the tenant-language defaults while unset', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await user.click(visualCommand('sharing'));

      // The card exists while its automatic text is still loading, so wait for the text itself.
      await waitFor(() =>
        expect(screen.getByTestId('visual-sharing-google-title')).toHaveTextContent(
          'Tenant A — Agendamento Online',
        ),
      );

      await user.type(screen.getByTestId('hotsite-seo-title'), 'Meu título');

      expect(screen.getByTestId('visual-sharing-google-title')).toHaveTextContent('Meu título');
      expect(screen.getByTestId('visual-sharing-whatsapp-title')).toHaveTextContent('Meu título');
    });

    it('keeps the unsaved draft across Branding, Sharing, Organize modules and back', async () => {
      const user = userEvent.setup();
      renderVisualEditor();
      await user.click(visualCommand('branding'));
      await setPrimaryColor(user, '#ff0000');
      await user.click(visualCommand('sharing'));
      await user.type(screen.getByTestId('hotsite-seo-title'), 'Meu título');

      await user.click(visualCommand('structure'));
      await user.click(visualCommand('branding'));
      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#ff0000');

      await user.click(visualCommand('sharing'));
      expect(screen.getByTestId('hotsite-seo-title')).toHaveValue('Meu título');
    });

    it('saves the branding and SEO edits when publishing from the visual editor', async () => {
      const user = userEvent.setup();
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL, isPublished: false });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      renderVisualEditor();
      await user.click(visualCommand('branding'));
      await setPrimaryColor(user, '#ff0000');
      await user.click(visualCommand('sharing'));
      await user.type(screen.getByTestId('hotsite-seo-title'), 'Meu título');

      await user.click(visualCommand('publish'));

      await waitFor(() => expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1));
      const saved = mockUpdateHotsiteConfig.mock.calls[0][0];
      expect(saved.branding?.primaryColor).toBe('#ff0000');
      expect(saved.seo?.title).toBe('Meu título');
    });

    // Full default ruleset, including colour contrast: these are dashboard components, not the
    // hotsite canvas.
    it.each(['branding', 'sharing'] as const)(
      'has no axe violations in the %s context',
      async (command) => {
        const user = userEvent.setup();
        const { container } = renderVisualEditor();
        await user.click(visualCommand(command));
        if (command === 'sharing') {
          await waitFor(() =>
            expect(screen.getByTestId('visual-sharing-google-title')).toHaveTextContent('Tenant A'),
          );
        } else {
          await screen.findByTestId('hotsite-primary-color');
        }

        expect(await axe(container)).toHaveNoViolations();
      },
    );

    it.each(['branding', 'sharing'] as const)(
      'never switches to %s from a dirty module buffer without the Apply-or-discard decision',
      async (command) => {
        const user = userEvent.setup();
        renderVisualEditor();
        const configure = screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'CONTACT');
        await user.click(configure!);
        await user.click(await screen.findByTestId('contact-show-address'));

        await user.click(visualCommand(command));

        expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();
        expect(screen.getByTestId('contact-show-address')).toBeInTheDocument();
        expect(screen.queryByTestId('visual-sharing-preview')).not.toBeInTheDocument();
        expect(screen.queryByTestId('hotsite-primary-color')).not.toBeInTheDocument();

        await user.click(screen.getByTestId('visual-module-discard-confirm'));

        expect(visualCommand(command)).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByTestId('contact-show-address')).not.toBeInTheDocument();
      },
    );
  });

  describe('Preview view swap', () => {
    it('opens the preview view without changing the URL, and pushes a topbar back override', async () => {
      const user = userEvent.setup();
      renderDetailedEditorWithTopbarProbe();

      await user.click(screen.getByTestId('hotsite-preview-desktop'));

      expect(screen.getByTestId('probe-onback')).toHaveTextContent('set');
      expect(screen.getByTestId('probe-page-title')).toHaveTextContent('Preview');
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('returns to the tabs view via the topbar back override, clearing it', async () => {
      const user = userEvent.setup();
      renderDetailedEditorWithTopbarProbe();

      await user.click(screen.getByTestId('hotsite-preview-desktop'));
      await waitFor(() => expect(screen.getByTestId('probe-onback')).toHaveTextContent('set'));

      await user.click(screen.getByTestId('probe-trigger-back'));

      expect(screen.getByRole('tablist')).toBeInTheDocument();
      // Back on the detailed tabs the topbar offers the way back to the visual editor instead.
      expect(screen.getByTestId('probe-page-title')).toHaveTextContent('Edição detalhada');
    });
  });

  describe('Publish flow', () => {
    it('strips resolved image URLs, saves the draft, publishes, and shows the success banner on the tabs view', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-publish-desktop'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });
      expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1);
      expect(mockPublishHotsite).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });

    it('shows the specific translated message when the save fails with a known code', async () => {
      mockUpdateHotsiteConfig.mockRejectedValue(
        new ApiError(422, 'Invalid', { code: 'PLATFORM_HOTSITE_NO_ENABLED_MODULES' }),
      );
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-publish-desktop'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-error-banner')).toHaveTextContent(
          'É necessário ativar ao menos um módulo para publicar o site.',
        );
      });
      expect(mockPublishHotsite).not.toHaveBeenCalled();
    });

    // Regression test: after a save, the PATCH response reflects any tmp/ -> permanent path
    // promotion the backend just performed (and deleted the tmp/ object for). Before this fix,
    // `draft` never absorbed that response, so a *second* save resubmitted the stale tmp/
    // reference — which the backend then rejects with HotsiteImageNotUploadedError, because the
    // tmp/ object no longer exists (see docs/API_CONTRACTS.md).
    it('refreshes the draft with the promoted path from the PATCH response, so a second save does not resubmit a dead tmp/ reference', async () => {
      const tmpPath = 'tmp/tenant-a-id/hero/u1/banner.png';
      const promotedPath = 'tenants/tenant-a-id/hotsite/hero/u1/banner.png';
      const heroModule = (backgroundImageUrl: string) => ({
        type: 'HERO' as const,
        enabled: true,
        data: {
          variant: 'centered',
          title: 'Título',
          ctaLabel: 'Agendar',
          ctaTarget: 'booking-form',
          backgroundImageUrl,
        },
      });
      const draftWithTmpHero: HotsiteAdminContentResponse = {
        ...INITIAL,
        layout: [heroModule(tmpPath)],
      };
      mockUpdateHotsiteConfig.mockResolvedValueOnce({
        ...draftWithTmpHero,
        layout: [heroModule(promotedPath)],
      });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderDetailedEditor(draftWithTmpHero);

      await user.click(screen.getByTestId('hotsite-publish-desktop'));
      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });

      mockUpdateHotsiteConfig.mockResolvedValueOnce({
        ...draftWithTmpHero,
        layout: [heroModule(promotedPath)],
      });
      await user.click(screen.getByTestId('hotsite-publish-desktop'));

      await waitFor(() => {
        expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(2);
      });
      const secondCallBody = mockUpdateHotsiteConfig.mock.calls[1]![0];
      const submittedHero = secondCallBody.layout?.find((m) => m.type === 'HERO');
      expect((submittedHero?.data as { backgroundImageUrl: string }).backgroundImageUrl).toBe(
        promotedPath,
      );
    });

    // Regression test: a stale "already live" success banner from a previous publish must not
    // survive further edits, or it reads as if brand-new unsaved changes are already published
    // too — reported after publishing once, then editing and applying a different module.
    it('clears the success banner as soon as the draft is edited again (e.g. applying a module config change)', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-publish-desktop'));
      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );
      const titleInput = await screen.findByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Novo título');
      await user.click(screen.getByTestId('module-config-apply-desktop'));

      expect(screen.queryByTestId('hotsite-action-success-banner')).not.toBeInTheDocument();
    });

    // Regression test: the banner only renders in the tabs view — a failed publish triggered
    // from Preview must switch back to tabs too, or the admin is stuck in Preview with no
    // visible error feedback at all.
    it('switches back to the tabs view to show the error banner when publish fails from Preview', async () => {
      mockUpdateHotsiteConfig.mockRejectedValue(new Error('network error'));
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-preview-desktop'));
      // Preview is lazy-loaded via next/dynamic — give the chunk import more room than the
      // default 1s timeout so this doesn't flake under a loaded test runner.
      await user.click(
        await screen.findByTestId('hotsite-preview-publish-desktop', {}, { timeout: 5000 }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-error-banner')).toHaveTextContent(
          'Algo deu errado. Tente novamente.',
        );
      });
      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });
  });

  describe('Unpublish flow', () => {
    it('unpublishes and shows the success banner without saving the draft first', async () => {
      mockUnpublishHotsite.mockResolvedValue({ isPublished: false });
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-unpublish-button'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });
      expect(mockUnpublishHotsite).toHaveBeenCalledTimes(1);
      expect(mockUpdateHotsiteConfig).not.toHaveBeenCalled();
    });

    it('shows the specific translated message when unpublish fails with a known code', async () => {
      mockUnpublishHotsite.mockRejectedValue(
        new ApiError(404, 'Not found', { code: 'PLATFORM_TENANT_NOT_FOUND' }),
      );
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-unpublish-button'));

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-error-banner')).toHaveTextContent(
          'Estabelecimento não encontrado.',
        );
      });
    });
  });

  describe('Manifesto tab', () => {
    it('switches to Manifesto without a network request, seeded with the current draft as JSON', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));

      expect(screen.getByRole('tab', { name: 'Manifesto' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      const textarea = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
      expect(textarea.value).toContain('"primaryColor": "#2563eb"');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('Aplicar commits a valid JSON edit into the draft and clears a stale action banner', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByTestId('hotsite-publish-desktop'));
      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));
      const textarea = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
      const edited = JSON.parse(textarea.value) as { branding: { primaryColor: string } };
      edited.branding.primaryColor = '#00ff00';
      fireEvent.change(textarea, { target: { value: JSON.stringify(edited) } });
      await user.click(screen.getByTestId('hotsite-manifest-apply'));

      expect(screen.queryByTestId('hotsite-action-success-banner')).not.toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: 'Branding' }));
      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#00ff00');
    });

    it('shows an inline error and leaves the draft unchanged when the JSON is invalid', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));
      const textarea = screen.getByTestId('hotsite-manifest-textarea');
      fireEvent.change(textarea, { target: { value: '{ not valid json' } });
      await user.click(screen.getByTestId('hotsite-manifest-apply'));

      expect(textarea).toHaveAttribute('aria-invalid', 'true');
      await user.click(screen.getByRole('tab', { name: 'Branding' }));
      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#2563eb');
    });

    it('Aplicar keeps a valid section presentation in the draft; re-entering Manifesto reads it back', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));
      const textarea = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
      const manifest = JSON.parse(textarea.value) as {
        layout: { type: string; presentation?: unknown }[];
      };
      const about = manifest.layout.find((module) => module.type === 'ABOUT')!;
      about.presentation = { surface: 'custom', customColor: '#0B0908', minHeight: 'lg' };
      fireEvent.change(textarea, { target: { value: JSON.stringify(manifest) } });
      await user.click(screen.getByTestId('hotsite-manifest-apply'));
      expect(textarea).not.toHaveAttribute('aria-invalid', 'true');

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));

      const reseeded = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
      expect(reseeded.value).toMatch(/"customColor": "#0B0908"/);
    });

    it('leaving the tab without Aplicar discards the pending edit; re-entering reseeds from the draft', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));
      const textarea = screen.getByTestId('hotsite-manifest-textarea');
      fireEvent.change(textarea, { target: { value: '{ not valid json' } });

      await user.click(screen.getByRole('tab', { name: 'Branding' }));
      expect(screen.getByTestId('hotsite-primary-color')).toHaveValue('#2563eb');

      await user.click(screen.getByRole('tab', { name: 'Manifesto' }));
      const reseeded = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
      expect(reseeded.value).toContain('"primaryColor": "#2563eb"');
    });
  });

  describe('locked module panels (UC-125)', () => {
    const LOCKED = {
      LEAD_FORM: <div data-testid="locked-lead-form">Recurso não contratado</div>,
      CHATBOT: <div data-testid="locked-chatbot">Recurso não contratado</div>,
    };

    function renderLocked(): ReturnType<typeof renderWithIntl> {
      return renderWithIntl(
        withQueryClient(
          <LockedModulePanelsProvider value={LOCKED}>
            <HotsiteEditor initial={INITIAL} />
          </LockedModulePanelsProvider>,
        ),
      );
    }

    async function openInVisualEditor(user: ReturnType<typeof userEvent.setup>, type: string) {
      const configure = screen
        .getAllByTestId('layout-row-configure')
        .find((el) => el.dataset.moduleType === type);
      await user.click(configure!);
    }

    it('shows the locked card in the visual inspector for a locked lead form, without reading its config', async () => {
      const user = userEvent.setup();
      renderLocked();

      await openInVisualEditor(user, 'LEAD_FORM');

      expect(await screen.findByTestId('locked-lead-form')).toBeInTheDocument();
      expect(mockGetLeadFormConfig).not.toHaveBeenCalled();
      expect(
        screen.queryByText(/We couldn.t load|Não foi possível carregar/),
      ).not.toBeInTheDocument();
    });

    it('shows the locked card in the visual inspector for a locked Chatbot', async () => {
      const user = userEvent.setup();
      renderLocked();

      await openInVisualEditor(user, 'CHATBOT');

      expect(await screen.findByTestId('locked-chatbot')).toBeInTheDocument();
    });

    it('shows the locked card in the detailed "Configurar" view too', async () => {
      const user = userEvent.setup();
      renderLocked();
      fireEvent.click(visualCommand('detail'));

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'LEAD_FORM')!,
      );

      expect(await screen.findByTestId('locked-lead-form')).toBeInTheDocument();
      expect(mockGetLeadFormConfig).not.toHaveBeenCalled();
    });

    it('still reads the lead form config and shows the real panel for an entitled tenant', async () => {
      const user = userEvent.setup();
      renderVisualEditor();

      await openInVisualEditor(user, 'LEAD_FORM');

      await waitFor(() => expect(mockGetLeadFormConfig).toHaveBeenCalled());
      expect(screen.queryByTestId('locked-lead-form')).not.toBeInTheDocument();
    });

    it('leaves a module that is not locked on its own panel', async () => {
      const user = userEvent.setup();
      renderLocked();

      await openInVisualEditor(user, 'CONTACT');

      expect(await screen.findByTestId('contact-show-address')).toBeInTheDocument();
    });
  });

  describe('"Configurar" view swap', () => {
    it('opens the module config shell for the clicked module, without changing the URL or making a network request', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );

      expect(await screen.findByLabelText('Título *')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('"Aplicar" commits the edited field into the Layout tab\'s draft and returns to the tabs view', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );
      const titleInput = await screen.findByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Novo título');
      await user.click(screen.getByTestId('module-config-apply-desktop'));

      expect(screen.getByRole('tablist')).toBeInTheDocument();
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );
      expect(await screen.findByDisplayValue('Novo título')).toBeInTheDocument();
    });

    it('"Cancelar" discards local edits and returns to the tabs view without mutating the draft', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );
      const titleInput = await screen.findByLabelText('Título *');
      await user.type(titleInput, 'Descartado');
      await user.click(screen.getByTestId('module-config-cancel-desktop'));
      await user.click(screen.getByTestId('module-config-discard-confirm'));

      expect(screen.getByRole('tablist')).toBeInTheDocument();
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );
      expect(screen.queryByDisplayValue('Descartado')).not.toBeInTheDocument();
    });

    it('pushes an onBackOverride + page title into the shared dashboard Topbar context while configuring, and clears them on cancel', async () => {
      const user = userEvent.setup();
      renderDetailedEditorWithTopbarProbe();

      expect(screen.getByTestId('probe-page-title')).toHaveTextContent('Edição detalhada');

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'HERO')!,
      );

      expect(screen.getByTestId('probe-onback')).toHaveTextContent('set');
      expect(screen.getByTestId('probe-page-title')).toHaveTextContent('Configurar: Hero');

      await user.click(screen.getByTestId('module-config-cancel-desktop'));

      expect(screen.getByTestId('probe-page-title')).toHaveTextContent('Edição detalhada');
    });

    it('opens every one of the other 7 module panels (each lazy-loaded via next/dynamic)', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));

      const panels: ReadonlyArray<{ type: string; testId: string }> = [
        { type: 'SERVICE_LIST', testId: 'service-list-show-prices' },
        { type: 'GALLERY', testId: 'gallery-open-picker' },
        { type: 'TESTIMONIALS', testId: 'testimonials-add' },
        // PillSelect (TD37-S23, Codex review PR #450) now shares one static data-testid per
        // group (disambiguated by a separate data-value attribute) — this smoke check only
        // needs to confirm the panel rendered something identifiable, not which option.
        { type: 'BOOKING_CTA', testId: 'booking-cta-variant' },
        { type: 'ABOUT', testId: 'about-image-position' },
        { type: 'CONTACT', testId: 'contact-show-address' },
        { type: 'FOOTER', testId: 'footer-show-whatsapp' },
      ];

      for (const panel of panels) {
        await user.click(
          screen
            .getAllByTestId('layout-row-configure')
            .find((el) => el.dataset.moduleType === panel.type)!,
        );
        // findAllByTestId (not findByTestId) — a PillSelect group's options now share one static
        // data-testid, so more than one match is expected for those two entries above.
        expect((await screen.findAllByTestId(panel.testId)).length).toBeGreaterThan(0);
        await user.click(screen.getByTestId('module-config-cancel-desktop'));
        expect(await screen.findByRole('tablist')).toBeInTheDocument();
      }
    });

    it('editing a Branding field through HotsiteEditor updates the draft (setBranding)', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      const primaryColorInput = screen.getByTestId('hotsite-primary-color');
      await user.clear(primaryColorInput);
      await user.type(primaryColorInput, '#ff0000');

      expect(primaryColorInput).toHaveValue('#ff0000');
    });

    it("toggling a module through HotsiteEditor's Layout tab updates the draft (setLayout)", async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      const heroToggle = screen.getByTestId('layout-row-toggle-HERO');
      const initialChecked = heroToggle.getAttribute('aria-checked');

      await user.click(heroToggle);

      expect(heroToggle.getAttribute('aria-checked')).not.toBe(initialChecked);
    });
  });

  async function openHeroConfig(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    await user.click(screen.getByRole('tab', { name: 'Layout' }));
    await user.click(
      screen.getAllByTestId('layout-row-configure').find((el) => el.dataset.moduleType === 'HERO')!,
    );
    await screen.findByLabelText('Título *');
  }

  describe('Preview from module config', () => {
    it("shows the in-progress edit (not yet Aplicar'd) merged with the rest of the draft", async () => {
      // HERO must be `enabled: true` to actually render in the preview — the default
      // materialized layout starts every module disabled (materializeLayout), which is fine for
      // the other tests here (they inspect the config panel's own input, or the submitted
      // mutation body, never the rendered preview content).
      const draftWithHeroEnabled: HotsiteAdminContentResponse = {
        ...INITIAL,
        layout: [
          {
            type: 'HERO',
            enabled: true,
            data: {
              variant: 'centered',
              title: 'Título original',
              ctaLabel: 'Agendar',
              ctaTarget: 'booking-form',
            },
          },
        ],
      };
      const user = userEvent.setup();
      renderDetailedEditor(draftWithHeroEnabled);

      await openHeroConfig(user);
      const titleInput = screen.getByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Título em progresso');
      await user.click(screen.getByTestId('module-config-preview-desktop'));

      expect(await screen.findByText('Título em progresso')).toBeInTheDocument();
      expect(screen.queryByLabelText('Título *')).not.toBeInTheDocument();
    });

    it('Back from that preview returns to the same module-config view with the edit intact', async () => {
      const user = userEvent.setup();
      renderDetailedEditorWithTopbarProbe();

      await openHeroConfig(user);
      const titleInput = screen.getByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Título em progresso');
      await user.click(screen.getByTestId('module-config-preview-desktop'));
      await waitFor(() => expect(screen.getByTestId('probe-onback')).toHaveTextContent('set'));

      await user.click(screen.getByTestId('probe-trigger-back'));

      expect(await screen.findByDisplayValue('Título em progresso')).toBeInTheDocument();
    });

    it('Publish from that preview submits the merged content in one call and shows the success banner on the tabs view', async () => {
      mockUpdateHotsiteConfig.mockResolvedValue({ ...INITIAL });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      const user = userEvent.setup();
      renderDetailedEditor();

      await openHeroConfig(user);
      const titleInput = screen.getByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Publicado direto');
      await user.click(screen.getByTestId('module-config-preview-desktop'));

      await user.click(
        await screen.findByTestId('hotsite-preview-publish-desktop', {}, { timeout: 5000 }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-success-banner')).toBeInTheDocument();
      });
      expect(mockUpdateHotsiteConfig).toHaveBeenCalledTimes(1);
      const submittedBody = mockUpdateHotsiteConfig.mock.calls[0]![0];
      const submittedHero = submittedBody.layout?.find((m) => m.type === 'HERO');
      expect((submittedHero?.data as { title: string }).title).toBe('Publicado direto');
      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });

    it('blocks Publish from that preview when a lead-form question is invalid, and submits nothing', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await user.click(screen.getByRole('tab', { name: 'Layout' }));
      const leadFormToggleBefore = screen
        .getByTestId('layout-row-toggle-LEAD_FORM')
        .getAttribute('aria-checked');
      await user.click(
        screen
          .getAllByTestId('layout-row-configure')
          .find((el) => el.dataset.moduleType === 'LEAD_FORM')!,
      );
      await screen.findByTestId('lead-form-config-panel');

      // A freshly added question starts with an empty label, which
      // hasInvalidLeadFormQuestion rejects — no need to type anything to reach the invalid state.
      await user.click(screen.getByRole('button', { name: '+ Adicionar pergunta' }));
      await user.click(screen.getByTestId('module-config-preview-desktop'));
      await user.click(
        await screen.findByTestId('hotsite-preview-publish-desktop', {}, { timeout: 5000 }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('hotsite-action-error-banner')).toHaveTextContent(
          'Corrija as perguntas inválidas antes de publicar.',
        );
      });
      expect(mockUpdateHotsiteConfig).not.toHaveBeenCalled();
      expect(mockPublishHotsite).not.toHaveBeenCalled();
      expect(screen.getByRole('tablist')).toBeInTheDocument();
      expect(screen.getByTestId('layout-row-toggle-LEAD_FORM')).toHaveAttribute(
        'aria-checked',
        leadFormToggleBefore,
      );
    });
  });

  describe('Discard-confirm on Cancelar / topbar back', () => {
    it('Cancelar with no edit navigates straight to tabs, no dialog', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await openHeroConfig(user);
      await user.click(screen.getByTestId('module-config-cancel-desktop'));

      expect(screen.getByRole('tablist')).toBeInTheDocument();
      expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
    });

    it('Cancelar after an edit opens the dialog; confirming discards and returns to tabs', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await openHeroConfig(user);
      await user.type(screen.getByLabelText('Título *'), 'Editado');
      await user.click(screen.getByTestId('module-config-cancel-desktop'));

      expect(screen.getByTestId('module-config-discard-confirm')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();

      await user.click(screen.getByTestId('module-config-discard-confirm'));

      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });

    it('keeps the discard dialog rendered while it leaves into the tabs view', async () => {
      const release = holdDialogExit();
      try {
        const user = userEvent.setup();
        renderDetailedEditor();
        await openHeroConfig(user);
        await user.type(screen.getByLabelText('Título *'), 'Editado');
        await user.click(screen.getByTestId('module-config-cancel-desktop'));

        await user.click(screen.getByTestId('module-config-discard-confirm'));

        expect(screen.getByRole('tablist', { hidden: true })).toBeInTheDocument();
        const leaving = screen.getByRole('alertdialog');
        expect(leaving).toHaveAttribute('data-state', 'closed');
        finishDialogExit(leaving);
        expect(screen.queryByRole('alertdialog')).toBeNull();
      } finally {
        release();
      }
    });

    it('"Continuar editando" closes the dialog and keeps the edit intact on the same module-config view', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      await openHeroConfig(user);
      await user.type(screen.getByLabelText('Título *'), 'Editado');
      await user.click(screen.getByTestId('module-config-cancel-desktop'));

      await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

      expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
      expect(await screen.findByDisplayValue(/Editado/)).toBeInTheDocument();
    });

    // Regression test for the ref-based staleness fix (Part 7): the topbar back-arrow override
    // is only recreated when the module type changes, not on every keystroke — without the ref,
    // it would still be checking dirtiness against the value captured when the panel first
    // opened, missing an edit made afterward.
    it('the topbar back arrow, invoked after an edit made post-open, still detects the edit as dirty', async () => {
      const user = userEvent.setup();
      renderDetailedEditorWithTopbarProbe();

      await openHeroConfig(user);
      await user.type(screen.getByLabelText('Título *'), 'Editado via topbar');

      await user.click(screen.getByTestId('probe-trigger-back'));

      expect(screen.getByTestId('module-config-discard-confirm')).toBeInTheDocument();
    });
  });

  describe('"Visitar site" link', () => {
    it('renders on the tabs view only, linking to the public hotsite in a new tab', async () => {
      const user = userEvent.setup();
      renderDetailedEditor();

      const desktopLink = screen.getByTestId('hotsite-view-live-site-desktop');
      expect(desktopLink.tagName).toBe('A');
      expect(desktopLink).toHaveAttribute('href', '/tenant-a');
      expect(desktopLink).toHaveAttribute('target', '_blank');
      expect(desktopLink).toHaveAttribute('rel', 'noopener noreferrer');
      expect(screen.getByTestId('hotsite-view-live-site-mobile')).toHaveAttribute(
        'href',
        '/tenant-a',
      );

      await openHeroConfig(user);

      expect(screen.queryByTestId('hotsite-view-live-site-desktop')).not.toBeInTheDocument();
    });
  });

  describe('Shell exits (Sidebar, BottomNav, MoreSheet) and reload (TD75-S05)', () => {
    type User = ReturnType<typeof userEvent.setup>;

    function renderGuarded(initial: HotsiteAdminContentResponse = INITIAL): void {
      renderWithIntl(
        withQueryClient(
          <NavigationGuardHarness>
            <HotsiteEditor initial={initial} />
          </NavigationGuardHarness>,
        ),
      );
    }

    const probe = (): HTMLElement => screen.getByTestId('shell-nav-probe');

    async function editVisualContact(user: User): Promise<void> {
      const configure = screen
        .getAllByTestId('layout-row-configure')
        .find((el) => el.dataset.moduleType === 'CONTACT');
      await user.click(configure!);
      await user.click(await screen.findByTestId('contact-show-address'));
    }

    function beforeUnloadPrevented(): boolean {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }

    beforeEach(() => routerPush.mockClear());

    it('asks before a dirty visual module buffer is left through the shell, and goes on once discarded', async () => {
      const user = userEvent.setup();
      renderGuarded();
      await editVisualContact(user);

      await user.click(probe());

      expect(screen.getByTestId('visual-module-discard-confirm')).toBeInTheDocument();
      expect(routerPush).not.toHaveBeenCalled();
      await user.click(screen.getByTestId('visual-module-discard-confirm'));
      expect(routerPush).toHaveBeenCalledWith(SHELL_NAV_PROBE_HREF);
    });

    it('keeps the visual buffer and does not navigate on "Continuar editando"', async () => {
      const user = userEvent.setup();
      renderGuarded();
      await editVisualContact(user);

      await user.click(probe());
      await user.click(screen.getByRole('button', { name: 'Continuar editando' }));

      expect(routerPush).not.toHaveBeenCalled();
      expect(screen.getByTestId('contact-show-address')).toBeInTheDocument();
    });

    it('does not ask when the visual editor holds no unapplied edit', async () => {
      const user = userEvent.setup();
      renderGuarded();

      await user.click(probe());

      expect(screen.queryByTestId('visual-module-discard-confirm')).not.toBeInTheDocument();
      expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
    });

    it('asks before an edited module-config screen of the detailed editor is left through the shell', async () => {
      const user = userEvent.setup();
      renderGuarded();
      fireEvent.click(visualCommand('detail'));
      await openHeroConfig(user);
      await user.type(screen.getByLabelText('Título *'), 'Editado');

      await user.click(probe());

      expect(screen.getByTestId('module-config-discard-confirm')).toBeInTheDocument();
      expect(routerPush).not.toHaveBeenCalled();
      await user.click(screen.getByTestId('module-config-discard-confirm'));
      expect(routerPush).toHaveBeenCalledWith(SHELL_NAV_PROBE_HREF);
    });

    it('asks from the module preview too, because the preview keeps the unapplied edit', async () => {
      const user = userEvent.setup();
      // The preview only draws an enabled module.
      renderGuarded({
        ...INITIAL,
        layout: [
          {
            type: 'HERO',
            enabled: true,
            data: {
              variant: 'centered',
              title: 'Título original',
              ctaLabel: 'Agendar',
              ctaTarget: 'booking-form',
            },
          },
        ],
      });
      fireEvent.click(visualCommand('detail'));
      await openHeroConfig(user);
      const titleInput = screen.getByLabelText('Título *');
      await user.clear(titleInput);
      await user.type(titleInput, 'Título em progresso');
      await user.click(screen.getByTestId('module-config-preview-desktop'));
      await screen.findByText('Título em progresso');

      await user.click(probe());

      expect(screen.getByTestId('module-config-discard-confirm')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Continuar editando' }));
      expect(routerPush).not.toHaveBeenCalled();
    });

    it('does not ask from the detailed tabs when no module edit is pending', async () => {
      const user = userEvent.setup();
      renderGuarded();
      fireEvent.click(visualCommand('detail'));

      await user.click(probe());

      expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
    });

    // The visual session keeps its module buffer across a trip into the detailed editor, so a buffer
    // that was dirty when "Editar em detalhes" was confirmed is still dirty while the manager is on
    // the detailed tabs. Only the mode on screen decides: nothing in the detailed editor can be lost.
    it('does not ask from the detailed editor because of the visual buffer left behind, and leaves at once', async () => {
      const user = userEvent.setup();
      renderGuarded();
      await editVisualContact(user);
      await user.click(visualCommand('detail'));
      await user.click(screen.getByTestId('visual-module-discard-confirm'));
      expect(screen.getByRole('tablist')).toBeInTheDocument();

      await user.click(probe());

      expect(screen.queryByTestId('visual-module-discard-confirm')).not.toBeInTheDocument();
      expect(screen.queryByTestId('module-config-discard-confirm')).not.toBeInTheDocument();
      // Not intercepted: the link navigates itself, the guard pushes nothing.
      expect(routerPush).not.toHaveBeenCalled();
      expect(beforeUnloadPrevented()).toBe(false);
    });

    it('arms the browser reload prompt only while an edit is pending', async () => {
      const user = userEvent.setup();
      renderGuarded();
      expect(beforeUnloadPrevented()).toBe(false);

      await editVisualContact(user);
      expect(beforeUnloadPrevented()).toBe(true);

      await user.click(screen.getByTestId('visual-inspector-cancel'));
      await user.click(screen.getByTestId('visual-module-discard-confirm'));
      expect(beforeUnloadPrevented()).toBe(false);
    });
  });
  describe("the platform owner's call-to-action row (UC-131)", () => {
    const OWNER: HotsiteAdminContentResponse = { ...INITIAL, isPlatformOwner: true };
    const rowTypes = (): string[] =>
      screen.getAllByTestId('layout-row').map((row) => row.dataset.moduleType ?? '');
    const configureCta = (): HTMLElement =>
      screen
        .getAllByTestId('layout-row-configure')
        .find((el) => el.dataset.moduleType === 'TRIAL_SIGNUP_CTA')!;

    it('lists thirteen rows for the owner, the call to action last and switched off', () => {
      renderVisualEditor(OWNER);

      expect(rowTypes()).toHaveLength(13);
      expect(rowTypes().at(-1)).toBe('TRIAL_SIGNUP_CTA');
      expect(screen.getByTestId('layout-row-toggle-TRIAL_SIGNUP_CTA')).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });

    it('lists twelve rows for any other tenant and never the call to action', () => {
      renderVisualEditor(INITIAL);

      expect(rowTypes()).toHaveLength(12);
      expect(rowTypes()).not.toContain('TRIAL_SIGNUP_CTA');
    });

    it('edits it in the inline editor: the real panel opens, Apply keeps the edit in the draft', async () => {
      const user = userEvent.setup();
      renderVisualEditor(OWNER);

      await user.click(configureCta());
      const title = await screen.findByLabelText('Título');
      expect(title).toHaveValue('Teste grátis por 14 dias');
      fireEvent.change(title, { target: { value: 'Experimente agora' } });
      await user.click(screen.getByTestId('visual-inspector-apply'));

      await user.click(configureCta());
      expect(await screen.findByLabelText('Título')).toHaveValue('Experimente agora');
    });

    it('will not apply an emptied title in the inline editor', async () => {
      const user = userEvent.setup();
      renderVisualEditor(OWNER);

      await user.click(configureCta());
      fireEvent.change(await screen.findByLabelText('Título'), { target: { value: '' } });

      expect(screen.getByTestId('visual-inspector-apply')).toBeDisabled();
    });

    it('edits it through "Editar em detalhes" too: Layout, Configure, the same panel, Aplicar', async () => {
      const user = userEvent.setup();
      renderDetailedEditor(OWNER);
      await user.click(screen.getByRole('tab', { name: 'Layout' }));

      await user.click(configureCta());
      fireEvent.change(await screen.findByLabelText('Texto do botão'), {
        target: { value: 'Começar' },
      });
      await user.click(screen.getByTestId('module-config-apply-desktop'));

      await user.click(configureCta());
      expect(await screen.findByLabelText('Texto do botão')).toHaveValue('Começar');
    });

    it("saves the owner's untouched row with the draft: it is in the PATCH body and valid", async () => {
      const user = userEvent.setup();
      mockUpdateHotsiteConfig.mockResolvedValue({ ...OWNER });
      mockPublishHotsite.mockResolvedValue({ isPublished: true });
      renderDetailedEditor(OWNER);

      await user.click(screen.getByTestId('hotsite-publish-desktop'));

      await waitFor(() => expect(mockUpdateHotsiteConfig).toHaveBeenCalled());
      const body = mockUpdateHotsiteConfig.mock.calls[0][0];
      const row = body.layout?.find((m) => m.type === 'TRIAL_SIGNUP_CTA');
      expect(row).toMatchObject({
        enabled: false,
        data: { title: 'Teste grátis por 14 dias', ctaLabel: 'Testar grátis por 14 dias' },
      });
    });
  });
});
