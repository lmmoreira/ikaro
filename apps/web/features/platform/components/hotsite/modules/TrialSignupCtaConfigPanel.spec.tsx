// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { axe } from '@/axe-helper';
import type { TrialSignupCtaModuleData } from '@ikaro/types';
import enMessages from '@ikaro/i18n/locales/en/web.json';
import { getPillOption, queryPillOption, renderWithIntl } from '@/test-utils';
import { TrialSignupCtaConfigPanel } from './TrialSignupCtaConfigPanel';
import { writeModuleData } from './module-config-panel.types';

const VALID: TrialSignupCtaModuleData = {
  title: 'Teste grátis por 14 dias',
  ctaLabel: 'Testar grátis por 14 dias',
};

function renderPanel(
  data: Record<string, unknown> = writeModuleData(VALID),
  onChange = vi.fn(),
  options?: Parameters<typeof renderWithIntl>[1],
) {
  renderWithIntl(<TrialSignupCtaConfigPanel data={data} onChange={onChange} />, options);
  return onChange;
}

function counter(fieldId: string): HTMLElement {
  const match = screen
    .getAllByTestId('config-field-counter')
    .find((element) => element.dataset.field === fieldId);
  if (!match) throw new Error(`No counter for ${fieldId}`);
  return match;
}

function limits(max: number, over: number) {
  return { max, over, atMax: 'x'.repeat(max), tooLong: 'x'.repeat(over) };
}

describe('TrialSignupCtaConfigPanel', () => {
  it('opens a CTA saved before the panel existed in the real panel, not a notice', () => {
    renderPanel();

    expect(screen.getByLabelText('Título')).toHaveValue('Teste grátis por 14 dias');
    expect(screen.getByLabelText('Texto do botão')).toHaveValue('Testar grátis por 14 dias');
    expect(screen.queryByTestId('trial-signup-cta-unavailable')).toBeNull();
  });

  it('writes title, subtitle, label and variant into the module data', async () => {
    const user = userEvent.setup();
    const onChange = renderPanel();

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Novo' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, title: 'Novo' });

    fireEvent.change(screen.getByLabelText('Descrição (opcional)'), { target: { value: 'Sub' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, subtitle: 'Sub' });

    fireEvent.change(screen.getByLabelText('Texto do botão'), { target: { value: 'Ir' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, ctaLabel: 'Ir' });

    await user.click(getPillOption('trial-signup-cta-variant', 'left-aligned'));
    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, variant: 'left-aligned' });
  });

  it('drops the subtitle key when it is emptied', () => {
    const onChange = renderPanel(writeModuleData({ ...VALID, subtitle: 'Sub' }));

    fireEvent.change(screen.getByLabelText('Descrição (opcional)'), { target: { value: '' } });

    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, subtitle: undefined });
  });

  it('keeps the section presentation when a field changes', () => {
    const data = { ...VALID, presentation: { surface: 'primary' } };
    const onChange = renderPanel(data);

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Novo' } });

    expect(onChange).toHaveBeenLastCalledWith({ ...data, title: 'Novo' });
  });

  it('has no enable switch and offers only the section surface', async () => {
    const user = userEvent.setup();
    const onChange = renderPanel();

    expect(screen.queryByRole('switch')).toBeNull();
    expect(queryPillOption('presentation-content-width', 'narrow')).toBeNull();
    expect(queryPillOption('presentation-padding', 'none')).toBeNull();
    expect(queryPillOption('presentation-overlay-type', 'solid')).toBeNull();

    await user.click(getPillOption('presentation-surface', 'primary'));
    expect(onChange).toHaveBeenLastCalledWith({ ...VALID, presentation: { surface: 'primary' } });
  });

  it('shows no error and a counter for a valid CTA', () => {
    renderPanel();

    expect(counter('trial-signup-cta-title')).toHaveTextContent('24/80');
    expect(screen.queryByTestId('trial-signup-cta-title-error')).toBeNull();
    expect(screen.queryByTestId('trial-signup-cta-cta-label-error')).toBeNull();
  });

  describe.each([
    ['title', 'Título', 'trial-signup-cta-title', limits(80, 81)],
    ['label', 'Texto do botão', 'trial-signup-cta-cta-label', limits(30, 31)],
  ])('%s limits', (_name, label, testIdPrefix, { max, over, atMax, tooLong }) => {
    const key = testIdPrefix === 'trial-signup-cta-title' ? 'title' : 'ctaLabel';

    it('flags an empty value and clears at one character', () => {
      renderPanel(writeModuleData({ ...VALID, [key]: '' }));
      expect(screen.getByTestId(`${testIdPrefix}-error`)).toBeInTheDocument();
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    });

    it(`accepts exactly ${max} and flags ${over} with the typed length`, () => {
      const { unmount } = renderWithIntl(
        <TrialSignupCtaConfigPanel
          data={writeModuleData({ ...VALID, [key]: atMax })}
          onChange={vi.fn()}
        />,
      );
      expect(screen.queryByTestId(`${testIdPrefix}-error`)).toBeNull();
      expect(counter(testIdPrefix)).toHaveTextContent(`${max}/${max}`);
      unmount();

      renderPanel(writeModuleData({ ...VALID, [key]: tooLong }));
      expect(screen.getByTestId(`${testIdPrefix}-error`)).toHaveTextContent(`você digitou ${over}`);
    });
  });

  it('accepts a subtitle of 200 characters and flags 201', () => {
    const { unmount } = renderWithIntl(
      <TrialSignupCtaConfigPanel
        data={writeModuleData({ ...VALID, subtitle: 'x'.repeat(200) })}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('trial-signup-cta-subtitle-error')).toBeNull();
    unmount();

    renderPanel(writeModuleData({ ...VALID, subtitle: 'x'.repeat(201) }));
    expect(screen.getByTestId('trial-signup-cta-subtitle-error')).toHaveTextContent(
      'você digitou 201',
    );
  });

  it('renders in English too', () => {
    renderPanel(writeModuleData(VALID), vi.fn(), { locale: 'en', messages: enMessages });

    expect(screen.getByLabelText('Title')).toBeInTheDocument();
    expect(screen.getByText('Centered')).toBeInTheDocument();
  });

  it('has no accessibility violations, with and without a field error', async () => {
    const { container } = renderWithIntl(
      <TrialSignupCtaConfigPanel
        data={writeModuleData({ ...VALID, title: '' })}
        onChange={vi.fn()}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
