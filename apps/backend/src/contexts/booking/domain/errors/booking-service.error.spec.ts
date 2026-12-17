import {
  BookingResourceSelectionRequiredError,
  BookingServiceResourceTypeUnavailableError,
} from './booking-service.error';

describe('requirement errors name the requirement that failed', () => {
  it.each([
    ['BookingServiceResourceTypeUnavailableError', BookingServiceResourceTypeUnavailableError],
    ['BookingResourceSelectionRequiredError', BookingResourceSelectionRequiredError],
  ])('%s carries the label when the service has one', (_name, ErrorClass) => {
    expect(new ErrorClass('EQUIPMENT', 'Lighting kit').message).toContain('"Lighting kit"');
  });

  it.each([
    ['BookingServiceResourceTypeUnavailableError', BookingServiceResourceTypeUnavailableError],
    ['BookingResourceSelectionRequiredError', BookingResourceSelectionRequiredError],
  ])('%s falls back to the type when there is no label', (_name, ErrorClass) => {
    const message = new ErrorClass('EQUIPMENT', null).message;

    expect(message).toContain('EQUIPMENT');
    expect(message).not.toContain('"');
    expect(new ErrorClass('EQUIPMENT').message).toBe(message);
  });
});
