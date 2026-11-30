import { decrypt } from '../secretbox.js';
import { env } from '../env.js';
import { graph } from './graph.js';
import { TEMPLATE_LANG } from './messages.js';

// Which token to use for a business: its own (from Embedded Signup), else the dev token in .env (Meta test number).
export function tokenFor(business) {
  const box = business?.waCloud?.accessToken;
  if (box) return decrypt(box);
  return env('WA_ACCESS_TOKEN');
}

// The WhatsApp Business Account that owns the number (templates and flows live there).
export const wabaFor = (business) => business?.waCloud?.wabaId || (business?.waCloud?.mode === 'test' ? env('WA_TEST_WABA_ID') : '');

async function send(business, to, message) {
  const token = tokenFor(business);
  if (!token) throw new Error('No WhatsApp token: connect WhatsApp in Settings, or set WA_ACCESS_TOKEN for the test number');
  if (!business?.waCloud?.phoneNumberId) throw new Error('WhatsApp is not connected');
  const data = await graph('POST', `${business.waCloud.phoneNumberId}/messages`, {
    token,
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message },
  });
  return data.messages?.[0]?.id || null;
}

// Free-form text: only allowed within 24h of the customer's last message (service window).
export const sendText = (business, to, body) => send(business, to, { type: 'text', text: { preview_url: false, body } });

// Approved template: works any time. `flow` adds the token for a template's FLOW button.
export function sendTemplate(business, to, name, params, { flow } = {}) {
  const components = [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }];
  if (flow) {
    components.push({
      type: 'button', sub_type: 'flow', index: '0',
      parameters: [{ type: 'action', action: { flow_token: flow.token, flow_action_data: flow.data } }],
    });
  }
  return send(business, to, { type: 'template', template: { name, language: { code: TEMPLATE_LANG }, components } });
}

// A form (WhatsApp Flow) as an interactive message. Like free-form text, only inside the 24h window.
export function sendFlow(business, to, { flowId, token, cta, body, screen, data }) {
  return send(business, to, {
    type: 'interactive',
    interactive: {
      type: 'flow',
      body: { text: body.slice(0, 1024) },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_token: token,
          flow_id: flowId,
          flow_cta: cta,
          flow_action: 'navigate',
          flow_action_payload: { screen, data },
        },
      },
    },
  });
}
