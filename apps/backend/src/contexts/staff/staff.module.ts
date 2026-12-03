import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RequestModule } from '../../shared/request/request.module';
import { STAFF_REPOSITORY } from './application/ports/staff-repository.port';
import { ActivateStaffUseCase } from './application/use-cases/activate-staff.use-case';
import { LinkGoogleAccountUseCase } from './application/use-cases/link-google-account.use-case';
import { CreateInitialManagerUseCase } from './application/use-cases/create-initial-manager.use-case';
import { DeactivateStaffUseCase } from './application/use-cases/deactivate-staff.use-case';
import { GetStaffByEmailUseCase } from './application/use-cases/get-staff-by-email.use-case';
import { GetStaffTenantsByIdUseCase } from './application/use-cases/get-staff-tenants-by-id.use-case';
import { GetStaffByIdUseCase } from './application/use-cases/get-staff-by-id.use-case';
import { GetStaffByOAuthIdUseCase } from './application/use-cases/get-staff-by-oauth-id.use-case';
import { InviteStaffUseCase } from './application/use-cases/invite-staff.use-case';
import { ResendFirstManagerInvitationUseCase } from './application/use-cases/resend-first-manager-invitation.use-case';
import { UpdateStaffProfileUseCase } from './application/use-cases/update-staff-profile.use-case';
import { GetStaffUseCase } from './application/use-cases/get-staff.use-case';
import { InternalStaffController } from './infrastructure/controllers/internal-staff.controller';
import { StaffController } from './infrastructure/controllers/staff.controller';
import { StaffEntity } from './infrastructure/entities/staff.entity';
import { TenantProvisionedHandler } from './infrastructure/events/tenant-provisioned.handler';
import { TypeOrmStaffRepository } from './infrastructure/repositories/typeorm-staff.repository';
import { StaffAuditLogHandler } from './infrastructure/events/staff-audit-log.handler';
import { AuditLogModule } from '../../shared/infrastructure/audit-log/audit-log.module';

@Module({
  imports: [TypeOrmModule.forFeature([StaffEntity]), RequestModule, AuditLogModule],
  controllers: [InternalStaffController, StaffController],
  providers: [
    { provide: STAFF_REPOSITORY, useClass: TypeOrmStaffRepository },
    GetStaffByOAuthIdUseCase,
    GetStaffByEmailUseCase,
    GetStaffTenantsByIdUseCase,
    LinkGoogleAccountUseCase,
    GetStaffUseCase,
    GetStaffByIdUseCase,
    InviteStaffUseCase,
    UpdateStaffProfileUseCase,
    DeactivateStaffUseCase,
    ActivateStaffUseCase,
    CreateInitialManagerUseCase,
    ResendFirstManagerInvitationUseCase,
    TenantProvisionedHandler,
    StaffAuditLogHandler,
  ],
  // DeactivateStaffUseCase is exported alongside the two read use cases so the Booking
  // context's StaffDeactivatedHandler integration test (M21-S01, UC-048) can trigger a real
  // StaffDeactivated event end-to-end through the actual publish path, not a hand-built event.
  exports: [GetStaffByIdUseCase, GetStaffUseCase, DeactivateStaffUseCase],
})
export class StaffModule {}
