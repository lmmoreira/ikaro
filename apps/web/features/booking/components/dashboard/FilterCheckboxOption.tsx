import { CheckboxField } from '@/shared/components/ui/checkbox-field';

interface FilterCheckboxOptionProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: () => void;
  readonly disabled?: boolean;
  // How many items the option stands for (the Agenda shows it on the right of the row).
  readonly count?: number;
}

// One checkbox row of a FloatingFilterMenu body, shared by every filter that lists options.
export function FilterCheckboxOption({
  label,
  checked,
  onChange,
  disabled = false,
  count,
}: FilterCheckboxOptionProps): React.JSX.Element {
  return (
    <CheckboxField
      variant="menu"
      label={label}
      trailing={count}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}
