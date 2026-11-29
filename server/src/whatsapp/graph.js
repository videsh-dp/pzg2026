// Minimal Meta Graph API client.
export const graphVersion = () => process.env.WA_GRAPH_VERSION || 'v23.0';

export async function graph(method, path, { token, query, body } = {}) {
  const url = new URL(`https://graph.facebook.com/${graphVersion()}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined) url.searchParams.set(k, v);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error?.error_user_msg || data.error?.message || `Meta API error ${res.status}`;
    throw Object.assign(new Error(msg), { status: 502, meta: data.error });
  }
  return data;
}

// Embedded Signup returns a short-lived code (about 30 seconds). Swap it for the business's token.
export async function exchangeCode(code) {
  const { META_APP_ID, WA_APP_SECRET } = process.env;
  const data = await graph('GET', 'oauth/access_token', { query: { client_id: META_APP_ID, client_secret: WA_APP_SECRET, code } });
  if (!data.access_token) throw Object.assign(new Error('Meta did not return an access token'), { status: 502 });
  return data.access_token;
}
