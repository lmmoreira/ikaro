import { cn } from '@/shared/utils/cn';
import { getInitials } from '@/shared/utils/initials';

// The soft avatar colours of the dashboard's row lists.
export const AVATAR_TONES = {
  blue: 'bg-tone-blue-tint text-tone-blue-ink',
  emerald: 'bg-tone-emerald-tint text-tone-emerald-ink',
  amber: 'bg-tone-amber-tint text-tone-amber-ink',
  violet: 'bg-tone-violet-tint text-tone-violet-ink',
  rose: 'bg-tone-rose-tint text-tone-rose-ink',
  slate: 'bg-tone-slate-tint text-tone-slate-ink',
} as const;

export type AvatarTone = keyof typeof AVATAR_TONES;

const CYCLE: readonly AvatarTone[] = ['blue', 'emerald', 'amber', 'violet', 'rose'];

// The colour a row gets from its position, cycling the five tones, so neighbouring rows differ.
export function avatarToneAt(index: number): AvatarTone {
  return CYCLE[index % CYCLE.length] ?? 'blue';
}

interface InitialsAvatarProps {
  // The name the initials come from (at most two letters).
  readonly name: string | null;
  readonly tone?: AvatarTone;
  readonly className?: string;
}

// A round avatar with a name's initials, for the row lists. Decorative: the row names the item itself.
export function InitialsAvatar({
  name,
  tone = 'slate',
  className,
}: InitialsAvatarProps): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="initials-avatar"
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold',
        AVATAR_TONES[tone],
        className,
      )}
    >
      {getInitials(name).slice(0, 2)}
    </span>
  );
}
