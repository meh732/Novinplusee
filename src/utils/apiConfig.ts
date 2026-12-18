/**
 * Universal Server API URL resolver for Desktop (Tauri), Mobile, and Web
 */

export function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI__' in window ||
      '__TAURI_INTERNALS__' in window ||
      window.location.hostname === 'tauri.localhost' ||
      window.location.protocol === 'tauri:')
  );
}

export function getServerUrl(): string {
  if (typeof window === 'undefined') return '';
  
  // Custom server URL configured by user
  const saved = localStorage.getItem('meh_custom_server_url');
  if (saved && saved.trim()) {
    return saved.trim().replace(/\/+$/, '');
  }

  // If running inside Tauri desktop app
  if (isTauriEnvironment()) {
    // If user has not set a custom IP yet, default to local machine server
    return 'http://localhost:3000';
  }

  // Normal browser (uses relative paths based on current web origin)
  return '';
}

export function setServerUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) {
    localStorage.setItem('meh_custom_server_url', clean);
  } else {
    localStorage.removeItem('meh_custom_server_url');
  }
}

export function getApiUrl(endpoint: string): string {
  const base = getServerUrl();
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return base ? `${base}${cleanEndpoint}` : cleanEndpoint;
}
