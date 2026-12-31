import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { RequiresFeature, SuspensionAccess, ZodValidationPipe } from '@ikaro/nestjs-http';
import { ManagerRoleGuard } from '../../../../shared/guards/manager-role.guard';
import { RequestContext } from '../../../../shared/request/request-context';
import {
  FeatureBookingPhotoDto,
  FeatureBookingPhotoSchema,
} from '../../application/dtos/feature-booking-photo.dto';
import {
  FeatureBookingPhotoUseCase,
  FeatureBookingPhotoUseCaseResult,
} from '../../application/use-cases/feature-booking-photo.use-case';
import { mapBookingError } from '../http/booking-error.mapper';

// A hotsite route served by Booking: the check needs the booking's own photo lists (TD83).
@Controller('tenants/hotsite/gallery')
@RequiresFeature('HOTSITE')
@SuspensionAccess('DEFAULT_DENY')
@UseGuards(ManagerRoleGuard)
export class BookingHotsiteGalleryController {
  constructor(
    private readonly ctx: RequestContext,
    private readonly featurePhoto: FeatureBookingPhotoUseCase,
  ) {}

  @Post('feature-booking-photo')
  @HttpCode(HttpStatus.CREATED)
  featureBookingPhoto(
    @Body(new ZodValidationPipe(FeatureBookingPhotoSchema)) dto: FeatureBookingPhotoDto,
  ): Promise<FeatureBookingPhotoUseCaseResult> {
    return this.featurePhoto
      .execute({ ...dto, tenantId: this.ctx.tenantId })
      .catch(mapBookingError);
  }
}
