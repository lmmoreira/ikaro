import { Body, Controller, Get, HttpCode, HttpStatus, Patch, UseGuards } from '@nestjs/common';
import { RequiresFeature, SuspensionAccess, ZodValidationPipe } from '@ikaro/nestjs-http';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  UpdateTenantSettingsDto,
  UpdateTenantSettingsSchema,
} from '../../application/dtos/update-tenant-settings.dto';
import {
  UpdateTenantSettingsUseCaseInput,
  UpdateTenantSettingsUseCaseResult,
  UpdateTenantSettingsUseCase,
} from '../../application/use-cases/update-tenant-settings.use-case';
import { GetTenantByIdUseCase } from '../../application/use-cases/get-tenant-by-id.use-case';
import {
  GetChatbotCapStatusUseCase,
  GetChatbotCapStatusUseCaseResult,
} from '../../application/use-cases/get-chatbot-cap-status.use-case';
import { TenantSettingsProps } from '../../domain/value-objects/tenant-settings.vo';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { StaffOrManagerRoleGuard } from '../../../../shared/guards/staff-or-manager-role.guard';
import { mapPlatformError } from '../http/platform-error.mapper';

export interface GetTenantSettingsResult {
  tenantId: string;
  name: string;
  slug: string;
  settings: TenantSettingsProps;
}

@Controller('tenants')
export class TenantSettingsController {
  constructor(
    private readonly getTenantById: GetTenantByIdUseCase,
    private readonly updateTenantSettings: UpdateTenantSettingsUseCase,
    private readonly getChatbotCapStatus: GetChatbotCapStatusUseCase,
    private readonly tenantContext: RequestContext,
  ) {}

  // Read-only and manager-only while suspended: the billing page's shell reads the tenant's own
  // formatting (currency symbol, time format) like every other dashboard page, so a suspended
  // manager must be able to open it. `PATCH` below stays denied (M26-S27).
  @Get('settings')
  @RequiresFeature('HOTSITE')
  @SuspensionAccess('MANAGER_BILLING')
  @HttpCode(HttpStatus.OK)
  @UseGuards(StaffOrManagerRoleGuard)
  async getSettings(): Promise<GetTenantSettingsResult> {
    const tenant = await this.getTenantById
      .execute({ tenantId: this.tenantContext.tenantId })
      .catch(mapPlatformError);
    return { tenantId: tenant.id, name: tenant.name, slug: tenant.slug, settings: tenant.settings };
  }

  @Patch('settings')
  @RequiresFeature('HOTSITE')
  @SuspensionAccess('DEFAULT_DENY')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ManagerRoleGuard)
  updateSettings(
    @Body(new ZodValidationPipe(UpdateTenantSettingsSchema)) dto: UpdateTenantSettingsDto,
  ): Promise<UpdateTenantSettingsUseCaseResult> {
    const input: UpdateTenantSettingsUseCaseInput = {
      tenantId: this.tenantContext.tenantId,
      settings: dto.settings as UpdateTenantSettingsUseCaseInput['settings'],
    };
    return this.updateTenantSettings.execute(input).catch(mapPlatformError);
  }

  @Get('chatbot/cap-status')
  @RequiresFeature('CHATBOT')
  @SuspensionAccess('DEFAULT_DENY')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ManagerRoleGuard)
  getCapStatus(): Promise<GetChatbotCapStatusUseCaseResult> {
    const { tenantId, settings } = this.tenantContext;
    return this.getChatbotCapStatus
      .execute({
        tenantId,
        chatbotSettings: settings.chatbot ?? {},
        timezone: settings.businessHours.timezone,
      })
      .catch(mapPlatformError);
  }
}
