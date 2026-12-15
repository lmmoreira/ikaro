import { HttpService } from '@nestjs/axios';
import { HttpException, HttpStatus, Inject, Injectable, Scope } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { REQUEST } from '@nestjs/core';
import { BffErrorCode } from '@ikaro/types';
import { AxiosError, AxiosResponse } from 'axios';
import { Request } from 'express';
import { Observable, firstValueFrom } from 'rxjs';
import { buildBackendHeaders } from './backend-headers';
import { throwProblemDetail } from './problem-detail';

@Injectable({ scope: Scope.REQUEST })
export class BackendHttpService {
  private readonly baseUrl: string;

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
    @Inject(REQUEST) private readonly req: Request,
  ) {
    this.baseUrl = this.config.getOrThrow<string>('BACKEND_INTERNAL_URL');
  }

  async get<T>(path: string, params?: Record<string, unknown>): Promise<T> {
    return this.call(
      this.http.get<T>(`${this.baseUrl}${path}`, {
        headers: this.headers(),
        params,
        timeout: 10_000,
      }),
    );
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    return this.call(
      this.http.post<T>(`${this.baseUrl}${path}`, body, {
        headers: this.headers(),
        timeout: 10_000,
      }),
    );
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    return this.call(
      this.http.patch<T>(`${this.baseUrl}${path}`, body, {
        headers: this.headers(),
        timeout: 10_000,
      }),
    );
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    return this.call(
      this.http.put<T>(`${this.baseUrl}${path}`, body, {
        headers: this.headers(),
        timeout: 10_000,
      }),
    );
  }

  async delete<T>(path: string): Promise<T> {
    return this.call(
      this.http.delete<T>(`${this.baseUrl}${path}`, {
        headers: this.headers(),
        timeout: 10_000,
      }),
    );
  }

  // A caller with no user and no tenant: the provider's webhook. `post()` takes its headers from the
  // request's user and `postForPublic()` needs a tenant id, so neither fits. It sends the internal key
  // and the correlation id, never a tenant header (the backend resolves the tenant from the body).
  // `timeoutMs` defaults to the usual 10s; the signup `validate` call raises it because it verifies
  // Turnstile, which can take close to 8s on its own (M26-S24).
  async postWithoutTenant<T>(path: string, body: unknown, timeoutMs = 10_000): Promise<T> {
    return this.call(
      this.http.post<T>(`${this.baseUrl}${path}`, body, {
        headers: this.tenantlessHeaders(),
        timeout: timeoutMs,
      }),
    );
  }

  // The gate's own lookup (M27-S03): the backend guard denies a tenant with a purge requested under
  // every policy, including a read of that tenant's own access answer, so this read names the tenant
  // in the path and sends none in a header (the guard passes a request with no tenant). It still
  // carries the internal key and the correlation id, and needs no user.
  async getWithoutTenant<T>(path: string): Promise<T> {
    return this.call(
      this.http.get<T>(`${this.baseUrl}${path}`, {
        headers: this.tenantlessHeaders(),
        timeout: 10_000,
      }),
    );
  }

  async getForPublic<T>(
    path: string,
    tenantId: string,
    params?: Record<string, unknown>,
  ): Promise<T> {
    return this.call(
      this.http.get<T>(`${this.baseUrl}${path}`, {
        headers: this.publicHeaders(tenantId),
        params,
        timeout: 10_000,
      }),
    );
  }

  // timeoutMs defaults to the same 10s every other method uses — the chatbot message endpoint
  // is the only caller that overrides it, since its own backend-side worst case (a real, slow
  // LLM completion) can legitimately run a couple seconds longer than typical backend calls.
  async postForPublic<T>(
    path: string,
    body: unknown,
    tenantId: string,
    timeoutMs = 10_000,
  ): Promise<T> {
    return this.call(
      this.http.post<T>(`${this.baseUrl}${path}`, body, {
        headers: this.publicHeaders(tenantId),
        timeout: timeoutMs,
      }),
    );
  }

  async patchForPublic<T>(path: string, body: unknown, tenantId: string): Promise<T> {
    return this.call(
      this.http.patch<T>(`${this.baseUrl}${path}`, body, {
        headers: this.publicHeaders(tenantId),
        timeout: 10_000,
      }),
    );
  }

  private async call<T>(observable: Observable<AxiosResponse<T>>): Promise<T> {
    try {
      const { data } = await firstValueFrom(observable);
      return data;
    } catch (err) {
      if (err instanceof AxiosError && err.response) {
        throw new HttpException(err.response.data as object, err.response.status);
      }
      if (err instanceof AxiosError) {
        throw throwProblemDetail(
          HttpStatus.SERVICE_UNAVAILABLE,
          BffErrorCode.UPSTREAM_UNAVAILABLE,
          'Backend service unavailable',
        );
      }
      throw err;
    }
  }

  private headers(): Record<string, string> {
    return {
      ...buildBackendHeaders(this.req),
      'X-Internal-Key': this.config.getOrThrow('INTERNAL_API_KEY'),
    };
  }

  private tenantlessHeaders(): Record<string, string> {
    const correlationId = this.req.headers['x-correlation-id'] as string | undefined;
    return {
      ...(correlationId ? { 'X-Correlation-ID': correlationId } : {}),
      'X-Internal-Key': this.config.getOrThrow('INTERNAL_API_KEY'),
    };
  }

  private publicHeaders(tenantId: string): Record<string, string> {
    return {
      'X-Tenant-ID': tenantId,
      'X-Internal-Key': this.config.getOrThrow('INTERNAL_API_KEY'),
    };
  }
}
