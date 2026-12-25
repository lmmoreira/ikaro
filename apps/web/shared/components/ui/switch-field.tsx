'use client';

interface SwitchFieldProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label: string;
  readonly hint?: string;
  readonly testId?: string;
  // A switch that cannot be changed now (a read-only state, a save in flight): it keeps showing its value.
  readonly disabled?: boolean;
}

// Labeled toggle switch — shared visual pattern for boolean settings across the dashboard
// (first used inline in ServiceCreatePage's "Criar como ativo" toggle; extracted here on its
// second use to avoid a third copy-pasted instance).
export function SwitchField({
  checked,
  onChange,
  label,
  hint,
  testId,
  disabled = false,
}: SwitchFieldProps): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      data-testid={testId}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-2xl bg-surface-panel px-4 py-3 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-surface-panel"
    >
      <span className="pr-4">
        <span className="block text-sm font-semibold text-foreground">{label}</span>
        {hint && <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>}
      </span>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-primary' : 'bg-muted-foreground'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-background transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}
