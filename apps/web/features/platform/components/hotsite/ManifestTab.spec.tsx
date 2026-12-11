// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { ManifestTab } from './ManifestTab';
import type { ManifestDraft } from '@/features/platform/hotsite/manifest-schema';
import {
  NON_OWNER_CONTEXT,
  OWNER_CONTEXT,
} from '@/features/platform/hotsite/owner-context.fixture';

const VALID_MANIFEST: ManifestDraft = {
  branding: {
    primaryColor: '#F5A800',
    secondaryColor: '#1A1A1A',
    backgroundColor: '#0A0A0A',
    textColor: '#FFFFFF',
    headingFontFamily: 'Montserrat',
    bodyFontFamily: 'Montserrat',
    logoUrl: '',
    borderRadius: 'rounded',
    buttonStyle: 'filled',
    spacing: 'comfortable',
    shadowStyle: 'subtle',
  },
  layout: [
    {
      type: 'HERO',
      enabled: true,
      data: { variant: 'centered', title: 'Bem-vindo', ctaLabel: 'Ver', ctaTarget: 'service-list' },
    },
  ],
  seo: { title: null, description: null, ogImageUrl: '' },
};

describe('ManifestTab', () => {
  it('seeds the textarea with the pretty-printed current draft on mount', () => {
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={vi.fn()} />,
    );

    const textarea = screen.getByTestId('hotsite-manifest-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toContain('"primaryColor": "#F5A800"');
    expect(textarea.value).toContain('"type": "HERO"');
  });

  it('calls onApply once with the parsed value when Aplicar succeeds', async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
    );

    await user.click(screen.getByTestId('hotsite-manifest-apply'));

    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0][0] as ManifestDraft;
    expect(applied.branding.primaryColor).toBe('#F5A800');
    expect(applied.layout).toHaveLength(12);
  });

  it('shows an inline error and does not call onApply when the JSON is invalid', async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
    );

    const textarea = screen.getByTestId('hotsite-manifest-textarea');
    fireEvent.change(textarea, { target: { value: '{ not valid json' } });
    await user.click(screen.getByTestId('hotsite-manifest-apply'));

    const field = screen.getByTestId('hotsite-manifest-textarea');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(
      expect.stringContaining('a sintaxe do texto está incorreta'),
    );
    expect(onApply).not.toHaveBeenCalled();
  });

  it('shows a message naming the offending module type for an unknown module', async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
    );

    const textarea = screen.getByTestId('hotsite-manifest-textarea');
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          ...VALID_MANIFEST,
          layout: [{ type: 'NOT_A_REAL_MODULE', enabled: true, data: {} }],
        }),
      },
    });
    await user.click(screen.getByTestId('hotsite-manifest-apply'));

    const field = screen.getByTestId('hotsite-manifest-textarea');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(
      expect.stringContaining('tipo de módulo desconhecido "NOT_A_REAL_MODULE"'),
    );
    expect(onApply).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a NAVIGATION that is not first',
      [
        {
          type: 'HERO',
          enabled: true,
          data: { variant: 'centered', title: 'T', ctaLabel: 'Go', ctaTarget: 'booking-form' },
        },
        { type: 'NAVIGATION', enabled: true, data: { items: [] } },
      ],
      'o módulo de navegação deve ser o primeiro',
    ],
    [
      'an invalid presentation',
      [
        {
          type: 'FOOTER',
          enabled: true,
          data: {},
          presentation: { surface: 'custom' },
        },
      ],
      'apresentação de seção inválida para o módulo "FOOTER"',
    ],
  ])('shows a localized message for %s', async (_label, layout, message) => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
    );

    fireEvent.change(screen.getByTestId('hotsite-manifest-textarea'), {
      target: { value: JSON.stringify({ ...VALID_MANIFEST, layout }) },
    });
    await user.click(screen.getByTestId('hotsite-manifest-apply'));

    const field = screen.getByTestId('hotsite-manifest-textarea');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(onApply).not.toHaveBeenCalled();
  });

  it('never calls onApply just from editing the textarea, without clicking Aplicar', async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
    );

    await user.type(screen.getByTestId('hotsite-manifest-textarea'), 'x');

    expect(onApply).not.toHaveBeenCalled();
  });

  it('clears a previously shown error once the user edits the text again', async () => {
    const user = userEvent.setup();
    renderWithIntl(
      <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={vi.fn()} />,
    );

    const textarea = screen.getByTestId('hotsite-manifest-textarea');
    fireEvent.change(textarea, { target: { value: '{ not valid json' } });
    await user.click(screen.getByTestId('hotsite-manifest-apply'));
    expect(textarea).toHaveAttribute('aria-invalid', 'true');

    await user.type(textarea, '"');

    expect(textarea).not.toHaveAttribute('aria-invalid');
    expect(textarea).not.toHaveAccessibleDescription();
  });

  describe('field focus', () => {
    const scrollIntoView = vi.fn();

    afterEach(() => {
      scrollIntoView.mockReset();
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });

    it('scrolls to and focuses the textarea when the JSON is invalid', async () => {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: scrollIntoView,
      });
      const user = userEvent.setup();
      renderWithIntl(
        <ManifestTab value={VALID_MANIFEST} ownerContext={NON_OWNER_CONTEXT} onApply={vi.fn()} />,
      );

      const textarea = screen.getByTestId('hotsite-manifest-textarea');
      fireEvent.change(textarea, { target: { value: '{ not valid json' } });
      await user.click(screen.getByTestId('hotsite-manifest-apply'));

      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
      expect(textarea).toHaveFocus();
    });
  });

  describe("the platform owner's call to action", () => {
    const CTA = {
      type: 'TRIAL_SIGNUP_CTA',
      enabled: true,
      data: { title: 'Teste', ctaLabel: 'Ir' },
    };
    const withCta = {
      ...VALID_MANIFEST,
      layout: [...VALID_MANIFEST.layout, CTA],
    } as ManifestDraft;

    it('applies a manifest that holds it for the owner', async () => {
      const onApply = vi.fn();
      const user = userEvent.setup();
      renderWithIntl(
        <ManifestTab value={withCta} ownerContext={OWNER_CONTEXT} onApply={onApply} />,
      );

      await user.click(screen.getByTestId('hotsite-manifest-apply'));

      expect(onApply).toHaveBeenCalledOnce();
      expect(onApply.mock.calls[0][0].layout.map((m: { type: string }) => m.type)).toContain(
        'TRIAL_SIGNUP_CTA',
      );
    });

    it('refuses it for any other tenant, with the unknown-type message', async () => {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: vi.fn(),
      });
      const onApply = vi.fn();
      const user = userEvent.setup();
      renderWithIntl(
        <ManifestTab value={withCta} ownerContext={NON_OWNER_CONTEXT} onApply={onApply} />,
      );

      await user.click(screen.getByTestId('hotsite-manifest-apply'));

      expect(onApply).not.toHaveBeenCalled();
      const textarea = screen.getByTestId('hotsite-manifest-textarea');
      expect(textarea).toHaveAttribute('aria-invalid', 'true');
      expect(textarea).toHaveAccessibleDescription(/TRIAL_SIGNUP_CTA/);
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });
  });
});
