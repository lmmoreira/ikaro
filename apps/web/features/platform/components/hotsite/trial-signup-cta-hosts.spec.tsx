// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HotsiteModuleResponse, HotsiteModuleType } from '@ikaro/types';
import { renderWithIntl } from '@/test-utils';
import { ModuleConfigView } from './hotsite-editor-views';
import { VisualModuleInspector } from './VisualModuleInspector';

// The real call-to-action panel, mounted by both editors' hosts; every other type gets a stand-in,
// so the specs can show that the new Apply gate touches no other module.
vi.mock('./hotsite-editor-lazy-panels', async () => {
  const { TrialSignupCtaConfigPanel } = await import('./modules/TrialSignupCtaConfigPanel');
  return {
    MODULE_CONFIG_PANELS: new Proxy(
      { TRIAL_SIGNUP_CTA: TrialSignupCtaConfigPanel },
      { get: (panels, type) => panels[type as 'TRIAL_SIGNUP_CTA'] ?? (() => <div />) },
    ),
  };
});

const LAYOUT: HotsiteModuleResponse[] = [
  { type: 'HERO', enabled: true, data: {} },
  { type: 'TRIAL_SIGNUP_CTA', enabled: true, data: {} },
];

const VALID = { title: 'Teste grátis', ctaLabel: 'Testar' };

interface HostCase {
  readonly name: string;
  readonly host: 'inline' | 'detail';
  readonly apply: string;
  readonly cancel: string;
  readonly blocked: string;
}

const HOSTS: readonly HostCase[] = [
  {
    name: 'the inline editor inspector',
    host: 'inline',
    apply: 'visual-inspector-apply',
    cancel: 'visual-inspector-cancel',
    blocked: 'visual-inspector-apply-blocked',
  },
  {
    name: 'the detail editor screen',
    host: 'detail',
    apply: 'module-config-apply-desktop',
    cancel: 'module-config-cancel-desktop',
    blocked: 'module-config-apply-blocked',
  },
];

interface HarnessProps {
  readonly host: HostCase['host'];
  readonly type: HotsiteModuleType;
  readonly initial: Record<string, unknown>;
  readonly onApply: () => void;
  readonly onCancel: () => void;
}

function Harness({ host, type, initial, onApply, onCancel }: HarnessProps): React.JSX.Element {
  const [localData, setLocalData] = useState(initial);
  if (host === 'detail') {
    return (
      <ModuleConfigView
        type={type}
        layout={LAYOUT}
        localData={localData}
        onBack={onCancel}
        onApply={onApply}
        onPreview={vi.fn()}
        onChange={setLocalData}
      />
    );
  }
  return (
    <VisualModuleInspector
      layout={LAYOUT}
      buffer={{ type, localData }}
      discardConfirmOpen={false}
      onLayoutChange={vi.fn()}
      onConfigure={vi.fn()}
      onBufferChange={setLocalData}
      onApply={onApply}
      onLeaveModule={onCancel}
      onConfirmDiscard={vi.fn()}
      onKeepEditing={vi.fn()}
    />
  );
}

function setup(host: HostCase, type: HotsiteModuleType, initial: Record<string, unknown>) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  renderWithIntl(
    <Harness
      host={host.host}
      type={type}
      initial={initial}
      onApply={onApply}
      onCancel={onCancel}
    />,
  );
  return { onApply, onCancel };
}

describe.each(HOSTS)('the call-to-action panel in $name', (host) => {
  it('mounts the real panel and applies a valid buffer', async () => {
    const user = userEvent.setup();
    const { onApply } = setup(host, 'TRIAL_SIGNUP_CTA', VALID);

    expect(screen.getByLabelText('Título')).toHaveValue('Teste grátis');
    expect(screen.queryByTestId(host.blocked)).toBeNull();
    expect(screen.getByTestId(host.apply)).toBeEnabled();

    await user.click(screen.getByTestId(host.apply));
    expect(onApply).toHaveBeenCalledOnce();
  });

  it('disables Apply and says why as soon as the title is emptied, then re-enables it when fixed', () => {
    setup(host, 'TRIAL_SIGNUP_CTA', VALID);

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: '' } });

    expect(screen.getByTestId(host.apply)).toBeDisabled();
    expect(screen.getAllByTestId(host.blocked)[0]).toHaveTextContent(
      'Não é possível aplicar: informe o título.',
    );

    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'De novo' } });

    expect(screen.getByTestId(host.apply)).toBeEnabled();
    expect(screen.queryByTestId(host.blocked)).toBeNull();
  });

  it('names every failing field in one message', () => {
    setup(host, 'TRIAL_SIGNUP_CTA', { title: 'x'.repeat(81), ctaLabel: '' });

    expect(screen.getAllByTestId(host.blocked)[0]).toHaveTextContent(
      'Não é possível aplicar: corrija o título (máx. 80 caracteres) e informe o texto do botão.',
    );
    expect(screen.getByTestId(host.apply)).toBeDisabled();
  });

  it('blocks Apply on a half-typed custom section colour, in words, and frees it once complete', () => {
    setup(host, 'TRIAL_SIGNUP_CTA', {
      ...VALID,
      presentation: { surface: 'custom', customColor: '#12' },
    });

    expect(screen.getByTestId(host.apply)).toBeDisabled();
    expect(screen.getAllByTestId(host.blocked)[0]).toHaveTextContent(
      'Não é possível aplicar: corrija a cor da seção.',
    );
  });

  it('keeps Apply enabled for a complete custom section colour', () => {
    setup(host, 'TRIAL_SIGNUP_CTA', {
      ...VALID,
      presentation: { surface: 'custom', customColor: '#112233' },
    });

    expect(screen.getByTestId(host.apply)).toBeEnabled();
    expect(screen.queryByTestId(host.blocked)).toBeNull();
  });

  it('still cancels while Apply is blocked', async () => {
    const user = userEvent.setup();
    const { onCancel } = setup(host, 'TRIAL_SIGNUP_CTA', { ...VALID, title: '' });

    await user.click(screen.getByTestId(host.cancel));

    expect(onCancel).toHaveBeenCalledOnce();
  });

  // Negative guarantee: the gate is opt-in for this type, so a module whose data would not pass its
  // own strict schema (an empty title here) keeps the Apply it always had.
  it('leaves Apply untouched for every other module type', () => {
    setup(host, 'HERO', { title: '' });

    expect(screen.getByTestId(host.apply)).toBeEnabled();
    expect(screen.queryByTestId(host.blocked)).toBeNull();
  });
});
