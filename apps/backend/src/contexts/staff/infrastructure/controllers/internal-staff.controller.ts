import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  CanonicalParseUUIDPipe,
  NoFeatureGate,
  SuspensionAccess,
  throwProblemDetail,
  ZodValidationPipe,
} from '@ikaro/nestjs-http';
import { GenericErrorCode } from '@ikaro/types/protocol/errors';
import {
  LinkGoogleAccountDto,
  LinkGoogleAccountSchema,
} from '../../application/dtos/link-google-account.dto';
import {
  ResendFirstManagerInvitationDto,
  ResendFirstManagerInvitationSchema,
} from '../../application/dtos/resend-first-manager-invitation.dto';
import {
  LinkGoogleAccountUseCase,
  LinkGoogleAccountUseCaseResult,
} from '../../application/use-cases/link-google-account.use-case';
import {
  GetStaffByEmailUseCase,
  GetStaffByEmailUseCaseResult,
} from '../../application/use-cases/get-staff-by-email.use-case';
import {
  GetStaffByOAuthIdUseCase,
  GetStaffByOAuthIdUseCaseResult,
} from '../../application/use-cases/get-staff-by-oauth-id.use-case';
import {
  ResendFirstManagerInvitationUseCase,
  ResendFirstManagerInvitationUseCaseResult,
} from '../../application/use-cases/resend-first-manager-invitation.use-case';
import { mapStaffError } from '../http/staff-error.mapper';

// Auth-flow endpoints only — called by BFF during OAuth callback.
// Protected at network level (backend not exposed publicly — BFF-only access).
@NoFeatureGate()
@SuspensionAccess('ANY_AUTHENTICATED')
@Controller('internal/staff')
export class InternalStaffController {
  constructor(
    private readonly getStaffByOAuthId: GetStaffByOAuthIdUseCase,
    private readonly getStaffByEmail: GetStaffByEmailUseCase,
    private readonly linkGoogleAccount: LinkGoogleAccountUseCase,
    private readonly resendFirstManagerInvitation: ResendFirstManagerInvitationUseCase,
  ) {}

  @Get('by-oauth')
  async getByOAuth(
    @Query('googleOAuthId') googleOAuthId: string,
  ): Promise<GetStaffByOAuthIdUseCaseResult[]> {
    if (!googleOAuthId) {
      throw throwProblemDetail(
        HttpStatus.BAD_REQUEST,
        GenericErrorCode.FIELD_REQUIRED,
        'googleOAuthId query parameter is required',
        'googleOAuthId',
      );
    }
    return this.getStaffByOAuthId.execute({ googleOAuthId });
  }

  @Get('by-email')
  async getByEmail(
    @Query('email') email: string,
    @Query('tenantId', CanonicalParseUUIDPipe)
    tenantId: string,
  ): Promise<GetStaffByEmailUseCaseResult> {
    if (!email || !tenantId) {
      throw throwProblemDetail(
        HttpStatus.BAD_REQUEST,
        GenericErrorCode.FIELD_REQUIRED,
        'email and tenantId query parameters are required',
      );
    }
    return this.getStaffByEmail.execute({ email, tenantId }).catch(mapStaffError);
  }

  @Post(':staffId/link-google')
  @HttpCode(HttpStatus.OK)
  linkGoogle(
    @Param('staffId', CanonicalParseUUIDPipe)
    staffId: string,
    @Body(new ZodValidationPipe(LinkGoogleAccountSchema)) dto: LinkGoogleAccountDto,
  ): Promise<LinkGoogleAccountUseCaseResult> {
    return this.linkGoogleAccount.execute(staffId, dto).catch(mapStaffError);
  }

  // UC-127 A10: the BFF calls it with the tenant and email of the signed resend credential, never
  // with client values. Answers 200 even when nothing was raised (`sent: false`); the answer says why.
  @Post('resend-first-manager-invitation')
  @HttpCode(HttpStatus.OK)
  resendFirstManager(
    @Body(new ZodValidationPipe(ResendFirstManagerInvitationSchema))
    dto: ResendFirstManagerInvitationDto,
    @Headers('x-correlation-id') correlationId: string,
  ): Promise<ResendFirstManagerInvitationUseCaseResult> {
    return this.resendFirstManagerInvitation
      .execute({ tenantId: dto.tenantId, email: dto.email, correlationId })
      .catch(mapStaffError);
  }
}
