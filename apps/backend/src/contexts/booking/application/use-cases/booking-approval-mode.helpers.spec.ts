import { ServiceBuilder } from '../../../../test/builders/booking/index';
import { resolvesToAutoConfirm } from './booking-approval-mode.helpers';

type Mode = 'AUTO_CONFIRM' | 'MANUAL_APPROVAL' | null;

const service = (defaultApprovalMode: Mode) =>
  new ServiceBuilder().withBookingPolicy({ defaultApprovalMode }).build();

describe('resolvesToAutoConfirm()', () => {
  it.each<[string, Mode, boolean, boolean]>([
    ['no override, tenant default on', null, true, true],
    ['no override, tenant default off', null, false, false],
    ['AUTO_CONFIRM override beats a tenant default that is off', 'AUTO_CONFIRM', false, true],
    ['MANUAL_APPROVAL override beats a tenant default that is on', 'MANUAL_APPROVAL', true, false],
  ])('single service: %s', (_label, override, tenantDefault, expected) => {
    expect(resolvesToAutoConfirm([service(override)], tenantDefault)).toBe(expected);
  });

  it('requires every service of the basket to resolve to AUTO_CONFIRM', () => {
    const basket = [service('AUTO_CONFIRM'), service(null)];

    expect(resolvesToAutoConfirm(basket, true)).toBe(true);
    expect(resolvesToAutoConfirm(basket, false)).toBe(false);
  });

  it('treats the same service listed twice like any other basket', () => {
    const auto = service('AUTO_CONFIRM');
    const manual = service('MANUAL_APPROVAL');

    expect(resolvesToAutoConfirm([auto, auto], false)).toBe(true);
    expect(resolvesToAutoConfirm([manual, manual], true)).toBe(false);
  });

  it('is false as soon as one service is MANUAL_APPROVAL', () => {
    expect(resolvesToAutoConfirm([service('AUTO_CONFIRM'), service('MANUAL_APPROVAL')], true)).toBe(
      false,
    );
  });

  // Negative guarantee: an empty basket never auto-confirms (every() of nothing is vacuously true).
  it('is false for an empty basket', () => {
    expect(resolvesToAutoConfirm([], true)).toBe(false);
  });

  it('accepts any iterable, such as a Map values() iterator', () => {
    const map = new Map([['a', service('AUTO_CONFIRM')]]);

    expect(resolvesToAutoConfirm(map.values(), false)).toBe(true);
  });
});
