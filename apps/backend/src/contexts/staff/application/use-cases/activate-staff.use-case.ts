import { Inject, Injectable } from '@nestjs/common';
import {
  ITenantAdmittedTransaction,
  TENANT_ADMITTED_TRANSACTION,
} from '../../../../shared/ports/tenant-admitted-transaction.port';
import {
  StaffAlreadyActiveError,
  StaffNotFoundError,
  StaffSelfReactivationError,
} from '../../domain/errors/staff-domain.error';
import { IStaffRepository, STAFF_REPOSITORY } from '../ports/staff-repository.port';

export interface ActivateStaffUseCaseInput {
  staffId: string;
  tenantId: string;
  activatedBy: string;
  correlationId: string;
}

export interface ActivateStaffUseCaseResult {
  staffId: string;
  isActive: true;
}

@Injectable()
export class ActivateStaffUseCase {
  constructor(
    @Inject(STAFF_REPOSITORY) private readonly staffRepo: IStaffRepository,
    @Inject(TENANT_ADMITTED_TRANSACTION) private readonly tx: ITenantAdmittedTransaction,
  ) {}

  async execute(dto: ActivateStaffUseCaseInput): Promise<ActivateStaffUseCaseResult> {
    const staff = await this.staffRepo.findById(dto.staffId, dto.tenantId);
    if (!staff) throw new StaffNotFoundError(dto.staffId);

    // Fast exit — no DB write needed for either check
    if (staff.id === dto.activatedBy) throw new StaffSelfReactivationError();
    if (staff.isActive) throw new StaffAlreadyActiveError(dto.staffId);

    await this.tx.run(dto.tenantId, async () => {
      staff.activate(dto.activatedBy, dto.correlationId);
      await this.staffRepo.save(staff);
    });

    return { staffId: staff.id, isActive: true };
  }
}
