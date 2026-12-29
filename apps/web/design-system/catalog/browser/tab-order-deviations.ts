// A reviewed departure from reading order. The lead photo of a right-hand featured gallery comes first
// in the document (it is the main image) and is drawn on the right by its grid area, so Tab reaches
// it before the photos on its left. The story is expected to keep failing the order check; when a
// change makes it pass, the test fails and this row goes.
const PANE_AFTER_FORM =
  'the action pane follows the form in the document and is drawn beside it, at the top of the right column';
// The dashboard shell draws a sidebar column and then the page: Tab walks the whole sidebar (down to
// its sign-out control at the bottom) before it reaches the page's first control at the top right,
// which is the right reading order for two columns and fails a top-to-bottom comparison at 1280.
const SIDEBAR_THEN_PAGE =
  'the sidebar column is read to its end before the page column, as a skip link lets a user pass';
const DASHBOARD_SHELL_STORIES = [
  'manager',
  'staff',
  'platform-owner',
  'locked-feature',
  'suspended-account',
  'sheet-open',
  'drill-down',
  'with-floating-create-button',
  'with-week-nav',
];
export const TAB_ORDER_DEVIATIONS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    DASHBOARD_SHELL_STORIES.map((name) => [`shells-dashboard--${name}`, SIDEBAR_THEN_PAGE]),
  ),
  'components-gallery-module--featured-right':
    'the lead photo is first in the document, drawn on the right',
  'patterns-form-screen--create-pristine': PANE_AFTER_FORM,
  'patterns-form-screen--create-dirty': PANE_AFTER_FORM,
  'patterns-form-screen--create-validation-error': PANE_AFTER_FORM,
  'patterns-form-screen--create-submitting': PANE_AFTER_FORM,
  'patterns-form-screen--create-server-error': PANE_AFTER_FORM,
  'patterns-form-screen--settings-dirty': PANE_AFTER_FORM,
  'patterns-form-screen--settings-partial-failure': PANE_AFTER_FORM,
  'patterns-form-screen--settings-error': PANE_AFTER_FORM,
  'patterns-detail-screen--edit-in-place': PANE_AFTER_FORM,
  'patterns-screen-states--validation-error': PANE_AFTER_FORM,
  'patterns-screen-states--submitting': PANE_AFTER_FORM,
  'patterns-screen-states--server-error': PANE_AFTER_FORM,
};
