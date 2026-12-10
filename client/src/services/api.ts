export const API_BASE = (import.meta as any).env?.VITE_API_URL?.replace(/\/$/, '') || '';

const ACCESS_TOKEN_KEY = 'mfg_erp_token';
const REFRESH_TOKEN_KEY = 'mfg_erp_refresh_token';

export function getStoredAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function storeSessionTokens(accessToken: string, refreshToken?: string | null): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
}

export function clearStoredSessionTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

export async function parseJsonSafe(response: Response): Promise<any> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Backend API server is not connected (received non-JSON response). Verify the backend server and PostgreSQL connection.'
    );
  }
  return response.json();
}

let activeRefreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      const storedRefresh = getStoredRefreshToken();
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
      });

      if (!res.ok) {
        clearStoredSessionTokens();
        return null;
      }

      const data = await parseJsonSafe(res);
      if (data?.token) {
        storeSessionTokens(data.token, data.refreshToken);
        return data.token as string;
      }
      clearStoredSessionTokens();
      return null;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  allowRetry = true
): Promise<T> {
  const token = getStoredAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  // Attempt transparent refresh-token rotation once on 401 for protected API endpoints
  if (
    response.status === 401 &&
    allowRetry &&
    !endpoint.includes('/api/auth/login') &&
    !endpoint.includes('/api/auth/refresh')
  ) {
    const rotatedToken = await refreshAccessToken();
    if (rotatedToken) {
      return apiRequest<T>(endpoint, options, false);
    }
  }

  if (!response.ok) {
    let errorMsg = 'An error occurred during API request.';
    try {
      const errorData = await parseJsonSafe(response);
      errorMsg = errorData.message || errorData.error || errorMsg;
    } catch (e: any) {
      if (e?.message) errorMsg = e.message;
    }
    throw new Error(errorMsg);
  }

  return parseJsonSafe(response);
}

export async function downloadCsv(
  endpoint: string,
  filename: string,
  allowRetry = true
): Promise<void> {
  const token = getStoredAccessToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers,
  });

  if (response.status === 401 && allowRetry) {
    const rotatedToken = await refreshAccessToken();
    if (rotatedToken) {
      return downloadCsv(endpoint, filename, false);
    }
  }

  if (!response.ok) {
    let errorMsg = 'Failed to download CSV export.';
    try {
      const errorData = await parseJsonSafe(response);
      errorMsg = errorData.message || errorData.error || errorMsg;
    } catch {
      // ignore non-json error body
    }
    throw new Error(errorMsg);
  }

  const blob = await response.blob();
  const objectUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(objectUrl);
}
