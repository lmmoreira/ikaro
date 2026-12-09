import 'client-only';
import axios from 'axios';
import { ApiError, AuthError, ForbiddenError, parseRetryAfterSeconds } from './errors';

export const bffClient = axios.create({
  baseURL: '/v1',
  withCredentials: true,
});

bffClient.interceptors.response.use(
  (res) => res,
  (err: unknown) => {
    if (!axios.isAxiosError(err)) return Promise.reject(err);
    const status = err.response?.status ?? 0;
    const data = err.response?.data as { detail?: string } | undefined;
    const clientDetail =
      status >= 400 && status < 500 ? (data?.detail ?? err.message) : err.message;
    if (status === 401) return Promise.reject(new AuthError(clientDetail, err.response?.data));
    if (status === 403) return Promise.reject(new ForbiddenError(clientDetail, err.response?.data));
    return Promise.reject(
      new ApiError(
        status,
        status >= 500 ? 'Internal server error' : clientDetail,
        status >= 500 ? undefined : err.response?.data,
        parseRetryAfterSeconds(err.response?.headers?.['retry-after']),
      ),
    );
  },
);
