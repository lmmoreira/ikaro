import { makeBackendHttp } from '../../test/backend-http.mock';
import {
  DeleteHotsiteImageBodySchema,
  FeatureBookingPhotoBodySchema,
  GenerateHotsiteImageReadSignedUrlBodySchema,
  HotsiteAdminController,
  UpdateHotsiteContentBodySchema,
} from './hotsite-admin.controller';
import {
  FeatureBookingPhotoResponse,
  GenerateHotsiteImageReadSignedUrlResponse,
  GenerateHotsiteImageSignedUrlResponse,
  HotsiteAdminContentResponse,
  PublishHotsiteResponse,
  UnpublishHotsiteResponse,
} from '@ikaro/types';

const hotsiteContentResponse: HotsiteAdminContentResponse = {
  branding: {
    primaryColor: '#2563eb',
    secondaryColor: '#eff6ff',
    backgroundColor: '#ffffff',
    textColor: '#111827',
    headingFontFamily: 'Inter, sans-serif',
    bodyFontFamily: 'Inter, sans-serif',
    logoUrl: '',
    borderRadius: 'rounded',
    buttonStyle: 'filled',
    spacing: 'comfortable',
    shadowStyle: 'subtle',
  },
  layout: [
    {
      type: 'HERO',
      enabled: true,
      data: {
        variant: 'centered',
        title: 'Bem-vindo',
        ctaLabel: 'Agendar agora',
        ctaTarget: 'booking-form',
      },
    },
  ],
  seo: { title: null, description: null, ogImageUrl: '' },
  isPublished: false,
  updatedAt: '2026-06-01T10:00:00.000Z',
  isPlatformOwner: false,
};

const publishedResponse: PublishHotsiteResponse = { isPublished: true };
const unpublishedResponse: UnpublishHotsiteResponse = { isPublished: false };

const signedUrlResponse: GenerateHotsiteImageSignedUrlResponse = {
  signedUrl: 'https://storage.example.com/signed?token=abc',
  filePath: 'tenants/10000000-0000-4000-8000-000000000001/hotsite/branding/u1/logo.png',
  expiresAt: '2026-06-01T10:15:00.000Z',
  requiredHeaders: { 'Content-Type': 'image/png' },
};

const readSignedUrlResponse: GenerateHotsiteImageReadSignedUrlResponse = {
  signedUrl: 'https://storage.example.com/signed?token=read-abc',
  expiresAt: '2026-06-01T10:15:00.000Z',
};

const featureBookingPhotoResponse: FeatureBookingPhotoResponse = {
  filePath: 'tenants/10000000-0000-4000-8000-000000000001/hotsite/gallery/g1/after-1.jpg',
  url: 'https://public.storage.example.com/tenants/10000000-0000-4000-8000-000000000001/hotsite/gallery/g1/after-1.jpg',
  photoType: 'after',
};

describe('HotsiteAdminController', () => {
  afterEach(() => jest.resetAllMocks());

  describe('getContent()', () => {
    it('calls GET /tenants/hotsite and returns the content', async () => {
      const backendHttp = makeBackendHttp({
        get: jest.fn().mockResolvedValue(hotsiteContentResponse),
      });
      const controller = new HotsiteAdminController(backendHttp);

      const result = await controller.getContent();

      expect(backendHttp.get).toHaveBeenCalledWith('/tenants/hotsite');
      expect(result).toEqual(hotsiteContentResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ get: jest.fn().mockRejectedValue(new Error('404')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(controller.getContent()).rejects.toThrow('404');
    });
  });

  describe('updateContent()', () => {
    it('calls PATCH /tenants/hotsite with the parsed body and returns the updated content', async () => {
      const backendHttp = makeBackendHttp({
        patch: jest.fn().mockResolvedValue(hotsiteContentResponse),
      });
      const controller = new HotsiteAdminController(backendHttp);
      const body = { branding: { primaryColor: '#FF5733' } };

      const result = await controller.updateContent(body);

      expect(backendHttp.patch).toHaveBeenCalledWith('/tenants/hotsite', body);
      expect(result).toEqual(hotsiteContentResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ patch: jest.fn().mockRejectedValue(new Error('400')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(
        controller.updateContent({ branding: { primaryColor: '#FF5733' } }),
      ).rejects.toThrow('400');
    });
  });

  describe('UpdateHotsiteContentBodySchema', () => {
    it('retains buttonBackgroundColor and buttonTextColor (not stripped)', () => {
      const result = UpdateHotsiteContentBodySchema.parse({
        branding: { buttonBackgroundColor: '#fbbf24', buttonTextColor: '#0f172a' },
      });

      expect(result.branding).toEqual({
        buttonBackgroundColor: '#fbbf24',
        buttonTextColor: '#0f172a',
      });
    });

    it('rejects an invalid buttonBackgroundColor hex value', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        branding: { buttonBackgroundColor: 'notacolor' },
      });

      expect(result.success).toBe(false);
    });

    it('rejects an invalid buttonTextColor hex value', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        branding: { buttonTextColor: 'notacolor' },
      });

      expect(result.success).toBe(false);
    });

    it('accepts seo title and description', () => {
      const result = UpdateHotsiteContentBodySchema.parse({
        seo: { title: 'Lavacar Estrela — Agendamento Online', description: 'Agende já.' },
      });

      expect(result.seo).toEqual({
        title: 'Lavacar Estrela — Agendamento Online',
        description: 'Agende já.',
      });
    });

    it('rejects seo.title exceeding 60 characters', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        seo: { title: 'a'.repeat(61) },
      });

      expect(result.success).toBe(false);
    });

    it('rejects seo.description exceeding 158 characters', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        seo: { description: 'a'.repeat(159) },
      });

      expect(result.success).toBe(false);
    });

    it('rejects an empty body (neither branding, layout, nor seo provided)', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({});

      expect(result.success).toBe(false);
    });

    // M20-S08 — audienceMode/questions write LeadFormConfig via this same consolidated schema.
    it('accepts a body with only audienceMode, no branding/layout/seo', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({ audienceMode: 'CUSTOMER_ONLY' });

      expect(result.success).toBe(true);
    });

    it('accepts a body with only questions, no branding/layout/seo', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        questions: [
          {
            id: '00000000-0000-4000-8000-000000000001',
            label: 'Qual serviço você procura?',
            type: 'TEXT',
            required: true,
            order: 0,
          },
        ],
      });

      expect(result.success).toBe(true);
    });

    it('rejects an invalid audienceMode enum value', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({ audienceMode: 'EVERYONE' });

      expect(result.success).toBe(false);
    });

    it('accepts a tmp/ staging path for logoUrl (not-yet-promoted upload)', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        branding: { logoUrl: 'tmp/10000000-0000-4000-8000-000000000001/branding/u1/logo.png' },
      });

      expect(result.success).toBe(true);
    });

    it('rejects a logoUrl outside the tenants/.../hotsite/... or tmp/... shape', () => {
      const result = UpdateHotsiteContentBodySchema.safeParse({
        branding: { logoUrl: 'uploads/u1/logo.png' },
      });

      expect(result.success).toBe(false);
    });

    it('rejects a booking tmp/ path for logoUrl (tmp/<tenantId>/<uuid>/<fileName>, no purpose segment)', () => {
      // Guards the cross-feature gap flagged in PR #103 review: booking's tmp/ shape is one
      // segment shorter than hotsite's and must not be accepted here.
      const result = UpdateHotsiteContentBodySchema.safeParse({
        branding: { logoUrl: 'tmp/10000000-0000-4000-8000-000000000001/u1/car.jpg' },
      });

      expect(result.success).toBe(false);
    });
  });

  describe('publish()', () => {
    it('calls POST /tenants/hotsite/publish and returns isPublished true', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockResolvedValue(publishedResponse) });
      const controller = new HotsiteAdminController(backendHttp);

      const result = await controller.publish();

      expect(backendHttp.post).toHaveBeenCalledWith('/tenants/hotsite/publish', {});
      expect(result).toEqual(publishedResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('400')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(controller.publish()).rejects.toThrow('400');
    });
  });

  describe('unpublish()', () => {
    it('calls POST /tenants/hotsite/unpublish and returns isPublished false', async () => {
      const backendHttp = makeBackendHttp({
        post: jest.fn().mockResolvedValue(unpublishedResponse),
      });
      const controller = new HotsiteAdminController(backendHttp);

      const result = await controller.unpublish();

      expect(backendHttp.post).toHaveBeenCalledWith('/tenants/hotsite/unpublish', {});
      expect(result).toEqual(unpublishedResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('404')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(controller.unpublish()).rejects.toThrow('404');
    });
  });

  describe('generateImageSignedUrl()', () => {
    it('calls POST /tenants/hotsite/images/signed-url with the parsed body and returns the signed URL', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockResolvedValue(signedUrlResponse) });
      const controller = new HotsiteAdminController(backendHttp);
      const body = {
        fileName: 'logo.png',
        contentType: 'image/png' as const,
        purpose: 'branding' as const,
      };

      const result = await controller.generateImageSignedUrl(body);

      expect(backendHttp.post).toHaveBeenCalledWith('/tenants/hotsite/images/signed-url', body);
      expect(result).toEqual(signedUrlResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('400')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(
        controller.generateImageSignedUrl({
          fileName: 'logo.png',
          contentType: 'image/png',
          purpose: 'branding',
        }),
      ).rejects.toThrow('400');
    });
  });

  describe('generateImageReadSignedUrl()', () => {
    it('calls POST /tenants/hotsite/images/read-signed-url with the parsed body and returns the signed read URL', async () => {
      const backendHttp = makeBackendHttp({
        post: jest.fn().mockResolvedValue(readSignedUrlResponse),
      });
      const controller = new HotsiteAdminController(backendHttp);
      const body = { filePath: 'tmp/10000000-0000-4000-8000-000000000001/branding/u1/logo.png' };

      const result = await controller.generateImageReadSignedUrl(body);

      expect(backendHttp.post).toHaveBeenCalledWith(
        '/tenants/hotsite/images/read-signed-url',
        body,
      );
      expect(result).toEqual(readSignedUrlResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('400')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(
        controller.generateImageReadSignedUrl({
          filePath: 'tmp/10000000-0000-4000-8000-000000000001/branding/u1/logo.png',
        }),
      ).rejects.toThrow('400');
    });
  });

  describe('GenerateHotsiteImageReadSignedUrlBodySchema', () => {
    it('rejects a filePath outside the tmp/... shape', () => {
      const result = GenerateHotsiteImageReadSignedUrlBodySchema.safeParse({
        filePath: 'tenants/10000000-0000-4000-8000-000000000001/hotsite/branding/u1/logo.png',
      });

      expect(result.success).toBe(false);
    });

    it('accepts a well-formed tmp/ staging path', () => {
      const result = GenerateHotsiteImageReadSignedUrlBodySchema.safeParse({
        filePath: 'tmp/10000000-0000-4000-8000-000000000001/branding/u1/logo.png',
      });

      expect(result.success).toBe(true);
    });

    it('rejects a booking tmp/ path (tmp/<tenantId>/<uuid>/<fileName>, no purpose segment)', () => {
      const result = GenerateHotsiteImageReadSignedUrlBodySchema.safeParse({
        filePath: 'tmp/10000000-0000-4000-8000-000000000001/u1/car.jpg',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('featureBookingPhoto()', () => {
    const body = {
      bookingId: '20000000-0000-4000-8000-000000000001',
      filePath:
        'tenants/10000000-0000-4000-8000-000000000001/bookings/20000000-0000-4000-8000-000000000001/after-1.jpg',
      photoType: 'after' as const,
    };

    it('calls POST /tenants/hotsite/gallery/feature-booking-photo with the parsed body and returns the featured photo', async () => {
      const backendHttp = makeBackendHttp({
        post: jest.fn().mockResolvedValue(featureBookingPhotoResponse),
      });
      const controller = new HotsiteAdminController(backendHttp);

      const result = await controller.featureBookingPhoto(body);

      expect(backendHttp.post).toHaveBeenCalledWith(
        '/tenants/hotsite/gallery/feature-booking-photo',
        body,
      );
      expect(result).toEqual(featureBookingPhotoResponse);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('404')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(controller.featureBookingPhoto(body)).rejects.toThrow('404');
    });
  });

  describe('FeatureBookingPhotoBodySchema', () => {
    it('rejects a filePath that does not belong to the provided bookingId', () => {
      const result = FeatureBookingPhotoBodySchema.safeParse({
        bookingId: '20000000-0000-4000-8000-000000000001',
        filePath: 'tenants/10000000-0000-4000-8000-000000000001/bookings/other-booking/after-1.jpg',
        photoType: 'after',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('deleteImage()', () => {
    const body = {
      filePath: 'tenants/10000000-0000-4000-8000-000000000001/hotsite/branding/u1/logo.png',
    };

    it('calls POST /tenants/hotsite/images/delete with the parsed body', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockResolvedValue(undefined) });
      const controller = new HotsiteAdminController(backendHttp);

      await controller.deleteImage(body);

      expect(backendHttp.post).toHaveBeenCalledWith('/tenants/hotsite/images/delete', body);
    });

    it('propagates errors from the backend', async () => {
      const backendHttp = makeBackendHttp({ post: jest.fn().mockRejectedValue(new Error('400')) });
      const controller = new HotsiteAdminController(backendHttp);

      await expect(controller.deleteImage(body)).rejects.toThrow('400');
    });
  });

  describe('DeleteHotsiteImageBodySchema', () => {
    it('rejects a filePath outside the tenants/<id>/hotsite/... shape', () => {
      const result = DeleteHotsiteImageBodySchema.safeParse({
        filePath: 'tenants/10000000-0000-4000-8000-000000000001/bookings/b1/after-1.jpg',
      });

      expect(result.success).toBe(false);
    });

    it('accepts a well-formed hotsite image path', () => {
      const result = DeleteHotsiteImageBodySchema.safeParse({
        filePath: 'tenants/10000000-0000-4000-8000-000000000001/hotsite/branding/u1/logo.png',
      });

      expect(result.success).toBe(true);
    });

    it('accepts a tmp/ staging path (not-yet-promoted upload)', () => {
      const result = DeleteHotsiteImageBodySchema.safeParse({
        filePath: 'tmp/10000000-0000-4000-8000-000000000001/branding/u1/logo.png',
      });

      expect(result.success).toBe(true);
    });

    it('rejects a booking tmp/ path (tmp/<tenantId>/<uuid>/<fileName>, no purpose segment)', () => {
      const result = DeleteHotsiteImageBodySchema.safeParse({
        filePath: 'tmp/10000000-0000-4000-8000-000000000001/u1/car.jpg',
      });

      expect(result.success).toBe(false);
    });
  });
});
