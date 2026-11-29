// WhatsApp Embedded Signup in the browser.
// Flow: load Facebook JS SDK → FB.login with the Embedded Signup configuration → Meta's popup posts
// session info (phone_number_id, waba_id) to this window → FB.login gives a short-lived code →
// we send both to our server (/api/whatsapp/connect), which swaps the code for the business's token.

// Parse one window "message" event from the signup popup. Returns null if it isn't ours.
export function parseSignupMessage(origin, data) {
  let host;
  try { host = new URL(origin).hostname; } catch { return null; }
  if (!/(^|\.)facebook\.com$/.test(host)) return null;
  let d = data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return null; } }
  if (!d || d.type !== 'WA_EMBEDDED_SIGNUP') return null;
  const ev = String(d.event || '');
  if (ev === 'CANCEL') return { cancelled: true, step: d.data?.current_step || '', error: d.data?.error_message || '' };
  if (ev === 'ERROR') return { error: d.data?.error_message || 'WhatsApp signup failed' };
  if (ev.startsWith('FINISH')) {
    return {
      finished: true,
      event: ev,
      phoneNumberId: d.data?.phone_number_id || '',
      wabaId: d.data?.waba_id || '',
      businessId: d.data?.business_id || '',
      coexistence: ev === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
    };
  }
  return null;
}

let sdk;
export function loadFacebookSdk(appId, version) {
  if (window.FB) { window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); return Promise.resolve(window.FB); }
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true;
    s.defer = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => { sdk = null; reject(new Error('Could not load Facebook. Check your internet, or turn off an ad blocker for this page.')); };
    document.body.appendChild(s);
  });
  return sdk;
}

// Opens Meta's signup popup. Resolves { code, phoneNumberId, wabaId, mode }.
export async function runEmbeddedSignup({ appId, configId, version, coexistence = true }) {
  const FB = await loadFacebookSdk(appId, version);
  return new Promise((resolve, reject) => {
    let session = null;
    const onMessage = (e) => {
      const parsed = parseSignupMessage(e.origin, e.data);
      if (parsed) session = parsed;
    };
    window.addEventListener('message', onMessage);

    const finish = (code) => {
      window.removeEventListener('message', onMessage);
      if (session?.error && !session.finished) return reject(new Error(session.error));
      if (session?.cancelled || !code) {
        return reject(new Error(session?.step ? `Signup was closed at step "${session.step}". You can start again any time.` : 'Signup was closed before it finished.'));
      }
      if (!session?.phoneNumberId || !session?.wabaId) return reject(new Error('Meta did not send the WhatsApp number details. Please try again.'));
      resolve({ code, phoneNumberId: session.phoneNumberId, wabaId: session.wabaId, mode: session.coexistence || coexistence ? 'coexistence' : 'cloud' });
    };

    const extras = { setup: {}, sessionInfoVersion: '3' };
    if (coexistence) extras.featureType = 'whatsapp_business_app_onboarding';

    // FB.login needs a plain (non-async) callback.
    FB.login((response) => {
      const code = response?.authResponse?.code;
      // The session message usually arrives before this callback; give it a moment if not.
      let waited = 0;
      const tick = () => {
        if (session || waited >= 3000) return finish(code);
        waited += 150;
        setTimeout(tick, 150);
      };
      tick();
    }, { config_id: configId, response_type: 'code', override_default_response_type: true, extras });
  });
}
