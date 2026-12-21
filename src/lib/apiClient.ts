/**
 * Central API URL helper so SmartCab works both:
 * 1) Same-origin (Express serving dist/ directly) -> VITE_API_BASE_URL empty -> "/api/..."
 * 2) Split hosting (e.g., static frontend on GitHub Pages + Express backend on Cloud Run/Render/Railway)
 *    -> VITE_API_BASE_URL="https://api.example.com" -> "https://api.example.com/api/..."
 */
const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
export const API_BASE_URL = RAW_BASE.trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(input), init);
}

export function isSplitFrontendMode(): boolean {
  return Boolean(API_BASE_URL);
}
