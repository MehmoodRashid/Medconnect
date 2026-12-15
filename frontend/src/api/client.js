// All backend calls go through here. credentials:'include' sends the login cookies.
export class ApiError extends Error {
  constructor(message, status, fieldErrors) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors || {};
  }
}

// Called when a protected request still returns 401 after trying to refresh the session
// (refresh token expired, revoked, or account deactivated), so the app can show the login page.
let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

async function rawFetch(path, { method = 'GET', body } = {}) {
  try {
    return await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check that the backend is running.', 0);
  }
}

// One shared refresh at a time: many requests can fail together when the 15-minute access token ends.
let refreshing = null;
export function refreshSession() {
  if (!refreshing) {
    refreshing = rawFetch('/auth/refresh', { method: 'POST' })
      .then(async (r) => (r.ok ? (await r.json().catch(() => ({}))).user || null : null))
      .catch(() => null)
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}

export async function api(path, options = {}) {
  let res = await rawFetch(path, options);
  // Access token expired: get a new one with the refresh cookie and try once more.
  // (/auth/* calls handle 401 themselves, e.g. wrong password or "not logged in yet".)
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const user = await refreshSession();
    if (user) res = await rawFetch(path, options);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && unauthorizedHandler && !path.startsWith('/auth/')) unauthorizedHandler(data.message);
    throw new ApiError(data.message || 'Request failed.', res.status, data.errors);
  }
  return data;
}
