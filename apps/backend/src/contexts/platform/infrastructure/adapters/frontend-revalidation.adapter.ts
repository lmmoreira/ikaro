import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppLogger } from '../../../../shared/observability/app-logger';
import { IFrontendRevalidationPort } from '../../application/ports/frontend-revalidation.port';

const REVALIDATION_TIMEOUT_MS = 5000;

@Injectable()
export class FrontendRevalidationAdapter implements IFrontendRevalidationPort {
  private readonly logger = new AppLogger(FrontendRevalidationAdapter.name);
  private readonly frontendUrl: string;
  private readonly secret: string;

  constructor(config: ConfigService) {
    this.frontendUrl = config.get<string>('FRONTEND_URL', 'http://localhost:3000');
    this.secret = config.get<string>('HOTSITE_REVALIDATE_SECRET', '');
  }

  async revalidate(slug: string): Promise<void> {
    try {
      const response = await this.send(slug);
      if (!response.ok) {
        this.logger.warn(`Hotsite revalidation request failed for slug '${slug}'`, {
          status: response.status,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(`Hotsite revalidation request errored for slug '${slug}': ${message}`);
    }
  }

  async revalidateOrThrow(slug: string): Promise<void> {
    const response = await this.send(slug);
    if (!response.ok) {
      throw new Error(
        `Hotsite revalidation request failed for slug '${slug}' with status ${response.status}`,
      );
    }
  }

  /** One request; rejects on a network error or timeout, resolves with any HTTP answer. */
  private send(slug: string): Promise<Response> {
    const url = new URL('/api/revalidate', this.frontendUrl);
    url.searchParams.set('slug', slug);
    return fetch(url, {
      headers: { 'x-revalidate-secret': this.secret },
      signal: AbortSignal.timeout(REVALIDATION_TIMEOUT_MS),
    });
  }
}
