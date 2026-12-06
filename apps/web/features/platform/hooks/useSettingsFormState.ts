import { useCallback, useMemo, useState } from 'react';
import type { TenantSettingsResponse } from '@ikaro/types';
import {
  toSettingsFormValues,
  type DayHoursValue,
  type SettingsAddressValues,
  type SettingsFormValues,
  type SettingsSocialLinksValues,
  type WeekDay,
} from '@/features/platform/settings-form';

const COPYABLE_WEEKDAYS = [
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
] as const satisfies readonly WeekDay[];

type ValuesUpdater = (previous: SettingsFormValues) => SettingsFormValues;

// The form values are plain data (strings, booleans and records of them), so a structural
// comparison is enough: typing a value and typing it back reads as clean.
function isSamePlainData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => key in right && isSamePlainData(left[key], right[key]))
  );
}

function withMondayHoursOnWeekdays(previous: SettingsFormValues): SettingsFormValues {
  const { open, close } = previous.days.monday;
  const days = { ...previous.days };
  for (const day of COPYABLE_WEEKDAYS) {
    days[day] = { ...days[day], open, close };
  }
  return { ...previous, days };
}

interface SettingsEditors {
  readonly setField: <K extends keyof SettingsFormValues>(
    key: K,
    value: SettingsFormValues[K],
  ) => void;
  readonly setAddressField: (key: keyof SettingsAddressValues, value: string) => void;
  readonly setSocialLinksField: (key: keyof SettingsSocialLinksValues, value: string) => void;
  readonly setDay: (day: WeekDay, patch: Partial<DayHoursValue>) => void;
  readonly copyMondayToWeekdays: () => void;
}

// The field setters of the form. Every edit also calls `onEdit`, which clears the last save
// message and the field errors; the callbacks are stable so row components can stay memoized.
function useSettingsEditors(
  setValues: (updater: ValuesUpdater) => void,
  onEdit: () => void,
): SettingsEditors {
  const apply = useCallback(
    (updater: ValuesUpdater): void => {
      setValues(updater);
      onEdit();
    },
    [setValues, onEdit],
  );

  return useMemo(
    () => ({
      setField: (key, value) => apply((prev) => ({ ...prev, [key]: value })),
      setAddressField: (key, value) =>
        apply((prev) => ({ ...prev, address: { ...prev.address, [key]: value } })),
      setSocialLinksField: (key, value) =>
        apply((prev) => ({ ...prev, socialLinks: { ...prev.socialLinks, [key]: value } })),
      setDay: (day, patch) =>
        apply((prev) => ({
          ...prev,
          days: { ...prev.days, [day]: { ...prev.days[day], ...patch } },
        })),
      copyMondayToWeekdays: () => apply(withMondayHoursOnWeekdays),
    }),
    [apply],
  );
}

interface UseSettingsFormStateResult extends SettingsEditors {
  readonly values: SettingsFormValues;
  readonly setValues: (updater: ValuesUpdater) => void;
  // The values differ from the last saved ones.
  readonly dirty: boolean;
  // Back to the last saved values, in place.
  readonly discard: () => void;
  // A save settled: `saved` is what the server holds now and becomes the baseline. The screen
  // follows it (`shown`, `saved` by default) only while the values are still the ones that were
  // submitted; whatever the user typed meanwhile stays on screen and stays an edit.
  readonly markSaved: (
    saved: SettingsFormValues,
    submitted: SettingsFormValues,
    shown?: SettingsFormValues,
  ) => void;
}

// The Settings form's values and the baseline they are measured against. The baseline is captured
// once from `initial` and only moves when a save settles (`markSaved`); it is never read back from
// a live prop, so a refetch cannot move it (docs/ENGINEERING_RULES_FRONTEND.md § What a guarded
// form measures its edits against).
export function useSettingsFormState(
  initial: TenantSettingsResponse,
  onEdit: () => void,
): UseSettingsFormStateResult {
  const [baseline, setBaseline] = useState<SettingsFormValues>(() => toSettingsFormValues(initial));
  const [values, setValues] = useState<SettingsFormValues>(baseline);
  const editors = useSettingsEditors(setValues, onEdit);
  const dirty = useMemo(() => !isSamePlainData(values, baseline), [values, baseline]);

  const discard = useCallback((): void => setValues(baseline), [baseline]);

  const markSaved = useCallback(
    (saved: SettingsFormValues, submitted: SettingsFormValues, shown = saved): void => {
      setBaseline(saved);
      setValues((current) => (isSamePlainData(current, submitted) ? shown : current));
    },
    [],
  );

  return { values, setValues, dirty, discard, markSaved, ...editors };
}
