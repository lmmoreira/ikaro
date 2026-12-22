import { HotsiteServiceBookingPolicy, HotsiteServiceResponse } from '@ikaro/types';

export class HotsiteServiceBuilder {
  private id = '10000000-0000-4000-8000-000000000001';
  private name = 'Lavagem Completa';
  private isActive = true;
  private publicSlug: string | null = null;
  private bookingPolicy: HotsiteServiceBookingPolicy = {
    effectiveMinBookingAdvanceHours: 0,
    effectiveMaxBookingAdvanceDays: 90,
    durationPolicy: 'FIXED',
    durationMinMinutes: null,
    durationMaxMinutes: null,
    durationIncrementMinutes: null,
    pricingPolicy: 'FIXED',
    pricingIncrementMinutes: null,
    pricePerIncrementAmount: null,
    minimumChargeAmount: null,
    recurrenceEligible: false,
    recurringHorizonDays: null,
    availabilityAlertEligible: false,
  };

  withId(id: string): this {
    this.id = id;
    return this;
  }

  withName(name: string): this {
    this.name = name;
    return this;
  }

  withPublicSlug(publicSlug: string | null): this {
    this.publicSlug = publicSlug;
    return this;
  }

  withIsActive(isActive: boolean): this {
    this.isActive = isActive;
    return this;
  }

  withBookingPolicy(bookingPolicy: Partial<HotsiteServiceBookingPolicy>): this {
    this.bookingPolicy = { ...this.bookingPolicy, ...bookingPolicy };
    return this;
  }

  build(): HotsiteServiceResponse {
    return {
      id: this.id,
      name: this.name,
      description: null,
      price: { amount: 150, currency: 'BRL', formatted: 'R$ 150,00' },
      durationMinutes: 60,
      loyaltyPointsValue: 10,
      requiresPickupAddress: false,
      isActive: this.isActive,
      createdAt: '2026-01-01T00:00:00.000Z',
      bookingModel: 'APPOINTMENT',
      resourceRequirements: [
        {
          requirementId: '30000000-0000-4000-8000-000000000001',
          label: null,
          type: 'LOCATION',
          selectionMode: 'NONE',
          requiredQuantity: 1,
        },
      ],
      legs: null,
      bookingPolicy: { ...this.bookingPolicy },
      publicSlug: this.publicSlug,
    };
  }

  /** What the backend sends for the same service: a requirement carries `id` and its pool, not `requirementId`. */
  buildBackendResponse(): Omit<HotsiteServiceResponse, 'resourceRequirements'> & {
    resourceRequirements: Array<
      Omit<HotsiteServiceResponse['resourceRequirements'][number], 'requirementId'> & {
        id: string;
        resourcePoolIds: string[] | null;
      }
    >;
  } {
    const service = this.build();
    return {
      ...service,
      resourceRequirements: service.resourceRequirements.map(
        ({ requirementId, ...requirement }) => ({
          ...requirement,
          id: requirementId,
          resourcePoolIds: null,
        }),
      ),
    };
  }
}
