import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { CustomerProfileResponse, SessionResponse, StaffResponse } from '@ikaro/types';
import { CurrentUser, CurrentUserPayload } from '../../shared/decorators/current-user.decorator';
import { Public } from '../../shared/decorators/public.decorator';
import { Roles } from '../../shared/decorators/roles.decorator';
import { BackendHttpService } from '../../shared/http/backend-http.service';
import { ZodValidationPipe } from '@ikaro/nestjs-http';
import { DevLoginDto, DevLoginResponse, DevLoginSchema } from './dtos/dev-login.dto';
import { DevSignupSessionDto, DevSignupSessionSchema } from './dtos/dev-signup-session.dto';
import { SwitchStaffTenantDto, SwitchStaffTenantSchema } from './dtos/switch-staff-tenant.dto';
import { SwitchTenantDto, SwitchTenantSchema } from './dtos/switch-tenant.dto';
import { GoogleAuthGuard } from './guards/google-auth.guard';
import { GoogleCallbackGuard } from './guards/google-callback.guard';
import { AuthControllerFlowService } from './auth-controller-flow.service';
import { GoogleProfile } from '../../shared/auth/google-profile';
import { StaffTenantOption } from './auth.types';

// M17-S30: tighter tier for the whole /auth/* surface — token issuance/tenant-switching are
// brute-force targets; 10/min per IP is stricter than the app-wide 60/min default.
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authFlow: AuthControllerFlowService,
    private readonly backendHttp: BackendHttpService,
  ) {}

  @Public()
  @UseGuards(GoogleAuthGuard)
  @Get('google')
  login(): void {
    // GoogleAuthGuard signs the OAuth state (type customer|staff|signup, tenantSlug, returnTo,
    // nonce) and sets the nonce cookie → Google redirects
  }

  @Public()
  @UseGuards(GoogleCallbackGuard)
  @Get('google/callback')
  async handleGoogleCallback(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.authFlow.handleGoogleCallback(req.user as GoogleProfile, res);
  }

  @Public()
  @Get('logout')
  logout(@Query('tenantSlug') tenantSlug: string | undefined, @Res() res: Response): void {
    this.authFlow.logout(tenantSlug, res);
  }

  // Any authenticated role (no @Roles() restriction) — branches on the JWT's own role instead of
  // guessing, so it makes exactly one backend call, not one per possible role. Used by the public
  // hotsite's HotsiteAuthBar via the web app's same-origin GET /api/session proxy — orchestration
  // (which single lookup to make, how to shape the combined result) belongs here in the BFF, not
  // in web, per the "BFF orchestration" preference for cross-context reads.
  @Get('session')
  async getSession(@CurrentUser() user: CurrentUserPayload): Promise<SessionResponse> {
    if (user.role === 'STAFF' || user.role === 'MANAGER') {
      const staff = await this.backendHttp.get<StaffResponse>('/staff/me');
      return { staff: { id: staff.id, name: staff.name }, customer: null };
    }
    const customer = await this.backendHttp.get<CustomerProfileResponse>('/customers/me');
    return { staff: null, customer: { customerId: customer.customerId, name: customer.name } };
  }

  @Get('staff-tenants')
  @Roles('STAFF', 'MANAGER')
  getStaffTenants(): Promise<StaffTenantOption[]> {
    return this.authFlow.getStaffTenants();
  }

  @Post('switch-staff-tenant')
  @HttpCode(200)
  @Roles('STAFF', 'MANAGER')
  switchStaffTenant(
    @Body(new ZodValidationPipe(SwitchStaffTenantSchema)) dto: SwitchStaffTenantDto,
    @CurrentUser() currentUser: CurrentUserPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ tenantSlug: string; expiresIn: string }> {
    return this.authFlow.switchStaffTenant(dto, currentUser, res);
  }

  @Post('switch-tenant')
  @Roles('CUSTOMER')
  @HttpCode(200)
  switchTenant(
    @Body(new ZodValidationPipe(SwitchTenantSchema)) dto: SwitchTenantDto,
    @CurrentUser() currentUser: CurrentUserPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ tenantSlug: string; expiresIn: string }> {
    return this.authFlow.switchTenant(dto, currentUser, res);
  }

  // Exempt from the class-level /auth/* tier: dev-login is already hard-gated by
  // ENABLE_DEV_AUTH=true and blocked outright when APP_ENV=production (see
  // AuthControllerFlowService.devLogin) — it's never reachable by real users, only by
  // local/staging dev tooling and E2E test harnesses that call it repeatedly per run.
  @Public()
  @SkipThrottle()
  @Post('dev-login')
  @HttpCode(200)
  devLogin(
    @Body(new ZodValidationPipe(DevLoginSchema)) dto: DevLoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DevLoginResponse> {
    return this.authFlow.devLogin(dto, res);
  }

  // The self-signup counterpart of dev-login (UC-127, M26-S24): sets the signup session cookie so
  // Playwright can start a signup without Google. Same gates as dev-login (ENABLE_DEV_AUTH, never
  // in production), same exemption from the class-level /auth/* tier.
  @Public()
  @SkipThrottle()
  @Post('dev-signup-session')
  @HttpCode(200)
  devSignupSession(
    @Body(new ZodValidationPipe(DevSignupSessionSchema)) dto: DevSignupSessionDto,
    @Res({ passthrough: true }) res: Response,
  ): { ok: true } {
    return this.authFlow.devSignupSession(dto, res);
  }
}
