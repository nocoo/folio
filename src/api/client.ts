import type { Album, Auth, Index, Model, Settings } from './types';
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export function createClient(
  fetcher: Fetcher = (input, init) => fetch(input, init),
) {
  async function request<T>(
    url: string,
    options: RequestInit = {},
  ): Promise<T> {
    const response = await fetcher(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
    const data = await response.json();
    if (!response.ok)
      throw new ApiError(data.error || 'Request failed', response.status);
    return data as T;
  }
  const post = <T>(url: string, value?: unknown) =>
    request<T>(url, {
      method: 'POST',
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
    });
  return {
    auth: () => request<Auth>('/api/auth/status'),
    unlock: (pin: string) => post<{ ok: boolean }>('/api/auth/unlock', { pin }),
    lock: () => post<{ ok: boolean }>('/api/auth/lock'),
    index: () => request<Index>('/api/index'),
    scan: () => post<Index>('/api/scan'),
    health: () =>
      request<{
        ok: boolean;
        version: string;
        scanning: boolean;
        ready: boolean;
      }>('/api/health'),
    settings: () => request<Settings>('/api/settings'),
    saveSettings: (patch: Partial<Settings>) =>
      request<Settings>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    model: (id: string) => request<Model>(`/api/models/${id}`),
    album: (id: string) => request<Album>(`/api/albums/${id}`),
  };
}
export type Client = ReturnType<typeof createClient>;
export const thumb = (album: string, index = 0, width = 480) =>
  `/api/thumb/${album}/${index}?w=${width}`;
export const full = (album: string, index: number) =>
  `/api/image/${album}/${index}`;
