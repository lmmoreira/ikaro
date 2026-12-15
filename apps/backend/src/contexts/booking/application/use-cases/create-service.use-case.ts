import { Inject, Injectable } from '@nestjs/common';
import { IStorageService, STORAGE_SERVICE } from '../../../../shared/ports/storage.service.port';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import { Money } from '../../../../shared/value-objects/money';
import { BOOKING_PLATFORM_PORT, IBookingPlatformPort } from '../ports/booking-platform.port';
import { IResourceRepository, RESOURCE_REPOSITORY } from '../ports/resource-repository.port';
import { IServiceRepository, SERVICE_REPOSITORY } from '../ports/service-repository.port';
import { CreateServiceDto } from '../dtos/create-service.dto';
import { toClassResourceSlot } from '../dtos/resource-requirement.dto';
import { Service } from '../../domain/service.aggregate';
import { ServiceUseCaseResult, toServiceResult } from './service-result.mapper';
import { resolveActiveResourceIdsByType } from './active-resource-types.util';

export type CreateServiceUseCaseInput = CreateServiceDto & {
  tenantId: string;
  currency: string;
  locale: string;
};

export type CreateServiceUseCaseResult = ServiceUseCaseResult;

@Injectable()
export class CreateServiceUseCase {
  constructor(
    @Inject(SERVICE_REPOSITORY) private readonly serviceRepo: IServiceRepository,
    @Inject(RESOURCE_REPOSITORY) private readonly resourceRepo: IResourceRepository,
    @Inject(BOOKING_PLATFORM_PORT) private readonly bookingPlatform: IBookingPlatformPort,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
  ) {}

  async execute(input: CreateServiceUseCaseInput): Promise<CreateServiceUseCaseResult> {
    const { tenantId, currency, locale } = input;
    const price = Money.from(input.priceAmount, currency);
    const bookingModel = input.bookingModel ?? 'APPOINTMENT';
    const classResourceSlots = (input.classResourceSlots ?? []).map(toClassResourceSlot);
    const activeResourceIdsByType = await resolveActiveResourceIdsByType(
      this.resourceRepo,
      tenantId,
      classResourceSlots.map((s) => s.type),
    );

    const service = Service.create({
      tenantId,
      name: input.name,
      price,
      durationMinutes: input.durationMinutes,
      loyaltyPointsValue: input.loyaltyPointsValue,
      requiresPickupAddress: input.requiresPickupAddress ?? false,
      isActive: input.isActive ?? true,
      description: input.description,
      bookingModel,
      classResourceSlots,
      activeResourceIdsByType,
    });

    await this.tx.run(tenantId, async () => {
      await this.serviceRepo.save(service);
    });

    await this.bookingPlatform.revalidatePublicPages(tenantId);

    const autoApproveEnabled = await this.bookingPlatform.getAutoApproveEnabled(tenantId);
    const tenantWindow = await this.bookingPlatform.getTenantBookingWindow(tenantId);
    const tenantBufferMinutes = await this.bookingPlatform.getServiceBufferMinutes(tenantId);
    return toServiceResult(
      service,
      locale,
      autoApproveEnabled,
      tenantWindow,
      tenantBufferMinutes,
      (path) => this.storageService.getPublicUrl(path),
    );
  }
}
