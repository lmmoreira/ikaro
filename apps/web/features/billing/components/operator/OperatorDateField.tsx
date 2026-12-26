'use client';

import { useContext, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CalendarIcon } from 'lucide-react';
import { Button } from '@/shared/components/ui/button';
import { Calendar } from '@/shared/components/ui/calendar';
import { FIELD_INVALID_CLASS } from '@/shared/components/ui/field-feedback';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover';
import {
  localDateFromISO,
  toLocalISODate,
  utcDateFromISO,
} from '@/shared/lib/formatting/calendar-day';
import { FormattingContext } from '@/shared/lib/formatting/formatting-context';
import { formatDate } from '@/shared/lib/formatting/format-time';

interface OperatorDateFieldProps {
  /** The trigger's id, so the field's `Label htmlFor` reaches it. */
  readonly id: string;
  /** Static at the call site, so E2E can find the field. */
  readonly testId: string;
  /** `YYYY-MM-DD`, `''` until a day is chosen. */
  readonly value: string;
  /** The earliest selectable day (`YYYY-MM-DD`); none when omitted. */
  readonly min?: string;
  readonly invalid: boolean;
  /** True while something is in flight that must not see the value change. */
  readonly disabled?: boolean;
  // The id of the message that explains an invalid value, so a screen reader reads it with the control.
  readonly errorId?: string;
  readonly onChange: (isoDate: string) => void;
}

/** A calendar day picked in a popover: the project's Popover + Calendar pair, never a native date input. */
export function OperatorDateField({
  id,
  testId,
  value,
  min,
  invalid,
  disabled,
  errorId,
  onChange,
}: OperatorDateFieldProps): React.JSX.Element {
  const t = useTranslations('dashboard.platform');
  const { dateFormat } = useContext(FormattingContext);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() =>
    localDateFromISO(value || min || toLocalISODate(new Date())),
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          disabled={disabled}
          variant="outline"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          data-testid={testId}
          data-value={value}
          className={`min-w-[11rem] justify-start gap-2 px-3 font-normal ${
            invalid ? FIELD_INVALID_CLASS : ''
          }`}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
          {value === ''
            ? t('datePlaceholder')
            : formatDate(utcDateFromISO(value), 'UTC', dateFormat)}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start" aria-label={t('datePlaceholder')}>
        <Calendar
          mode="single"
          showOutsideDays={false}
          month={month}
          onMonthChange={setMonth}
          selected={value === '' ? undefined : localDateFromISO(value)}
          disabled={min === undefined ? undefined : [{ before: localDateFromISO(min) }]}
          onSelect={(picked) => {
            if (!picked) return;
            onChange(toLocalISODate(picked));
            setMonth(picked);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
