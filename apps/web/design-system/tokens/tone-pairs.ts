// The `ui` files that draw each `--tone-<hue>-ink` text on its `tint` (a chip or avatar) and, for
// the three hues that have them, on its `wash` (a bordered chip or a Notice). Only a hue a `ui`
// file draws is listed. `token-pairs.ts` turns each row into a measured pair; the data lives here
// so that file stays within its size limit and neither imports the other's types.
export const TONE_TINT_FILES: Readonly<Record<string, readonly string[]>> = {
  blue: ['badge.tsx', 'initials-avatar.tsx'],
  green: ['badge.tsx'],
  orange: ['badge.tsx'],
  yellow: ['badge.tsx'],
  red: ['badge.tsx'],
  violet: ['badge.tsx', 'initials-avatar.tsx'],
  teal: ['badge.tsx'],
  amber: ['badge.tsx', 'initials-avatar.tsx'],
  emerald: ['initials-avatar.tsx'],
  rose: ['initials-avatar.tsx'],
  slate: ['badge.tsx', 'initials-avatar.tsx'],
};

export const TONE_WASH_FILES: Readonly<Record<string, readonly string[]>> = {
  blue: ['badge.tsx', 'notice.tsx'],
  amber: ['badge.tsx', 'notice.tsx'],
  violet: ['badge.tsx'],
};
