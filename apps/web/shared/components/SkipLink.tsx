'use client';

import { useTranslations } from 'next-intl';

// The id of the element a shell's skip link lands on: the shell's `<main>`.
export const MAIN_CONTENT_ID = 'main-content';

// The first focusable element of the dashboard and customer-account shells (WCAG 2.4.1 Bypass Blocks):
// a keyboard user passes the sidebar or the tabs in one keystroke. It is invisible until it takes
// focus, then drawn fixed above the sticky topbar so the chrome never hides it (WCAG 2.4.11). The
// target `<main>` carries `tabIndex={-1}`, so following the link moves focus into the content.
export function SkipLink(): React.JSX.Element {
  const t = useTranslations('common');
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:flex focus:min-h-6 focus:items-center focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2"
    >
      {t('skipToContent')}
    </a>
  );
}
