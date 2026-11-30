// Reads a setting from server/.env. Placeholders like "<your-meta-app-secret>" count as not set,
// so a half-filled .env never looks ready.
export function env(name) {
  const v = String(process.env[name] ?? '').trim();
  return !v || /^<.*>$/.test(v) ? '' : v;
}

// Names from the list that are not set yet.
export const missingEnv = (...names) => names.filter((n) => !env(n));
