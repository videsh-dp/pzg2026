// Minimal Meta Graph API client.
import { env } from '../env.js';

export const graphVersion = () => env('WA_GRAPH_VERSION') || 'v23.0';

// body: JSON object · form: object sent as x-www-form-urlencoded · multipart: FormData (file uploads)
export async function graph(method, path, { token, query, body, form, multipart } = {}) {
  const url = new URL(`https://graph.facebook.com/${graphVersion()}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined) url.searchParams.set(k, v);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (multipart) payload = multipart;
  else if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(url, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error?.error_user_msg || data.error?.message || `Meta API error ${res.status}`;
    throw Object.assign(new Error(msg), { status: 502, meta: data.error });
  }
  return data;
}

// Embedded Signup returns a short-lived code (about 30 seconds). Swap it for the business's token.
export async function exchangeCode(code) {
  const data = await graph('GET', 'oauth/access_token', { query: { client_id: env('META_APP_ID'), client_secret: env('WA_APP_SECRET'), code } });
  if (!data.access_token) throw Object.assign(new Error('Meta did not return an access token'), { status: 502 });
  return data.access_token;
}
