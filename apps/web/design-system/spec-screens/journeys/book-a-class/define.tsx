import type { SpecFrame, SpecScreen } from '../../spec-journey';
import { JourneyCopy } from './copy';
import { AGENDA_PATH } from './studio.fixture';

// What the screen lists of this journey share.

export const GUEST: SpecFrame = { session: 'signed-out', tenant: 'studio', route: AGENDA_PATH };
export const CUSTOMER: SpecFrame = { session: 'customer', tenant: 'studio', route: AGENDA_PATH };

export const AGENDA = '01-class-agenda.html';
export const FILLED_WAITLIST = '03d-waitlist-filled-session.html';
// Where a guest signs in after their class filled: the same access step, for that class.
export const FILLED_CONFIRM = '03h-waitlist-confirm-filled-session.html';

export const on = (testId: string): string => `[data-testid="${testId}"]`;

export interface Definition extends Omit<SpecScreen, 'element'> {
  readonly screen: () => React.ReactElement;
}

export function define({ screen: Screen, ...rest }: Definition): SpecScreen {
  return {
    ...rest,
    element: () => (
      <JourneyCopy>
        <Screen />
      </JourneyCopy>
    ),
  };
}
