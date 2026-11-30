// "Set up messages & forms": everything a business's WhatsApp account needs for automation.
//   1. upload our forms public key to the phone number
//   2. create + publish the booking and licence forms (Flows) with our endpoint
//   3. create the message templates (Meta reviews them; usually minutes, sometimes a day)
import { env } from '../env.js';
import { httpError } from '../util.js';
import { graph } from './graph.js';
import { tokenFor, wabaFor } from './send.js';
import { META_TEMPLATES, templateDefinition } from './messages.js';
import { FLOW_DEFS, flowJson } from './flows.js';
import { flowKeyReady, flowPublicKeyPem } from './flowkeys.js';

const log = (...a) => console.log('[whatsapp]', ...a);
export const flowEndpointUrl = () => (env('PUBLIC_BASE_URL') ? `${env('PUBLIC_BASE_URL').replace(/\/+$/, '')}/api/whatsapp/flow` : '');

async function ensureFlow(token, wabaId, kind) {
  const def = FLOW_DEFS[kind];
  const endpoint = flowEndpointUrl();
  const list = await graph('GET', `${wabaId}/flows`, { token, query: { fields: 'id,name,status', limit: 100 } });
  const found = (list.data || []).find((f) => f.name === def.name && f.status !== 'DEPRECATED');

  if (!found) {
    const created = await graph('POST', `${wabaId}/flows`, {
      token,
      body: { name: def.name, categories: def.categories, flow_json: JSON.stringify(flowJson(kind)), endpoint_uri: endpoint, publish: true },
    });
    const errs = created.validation_errors || [];
    if (errs.length) throw new Error(`form "${def.name}" was created but not published: ${errs[0].message || errs[0].error}`);
    return { id: created.id, status: 'PUBLISHED' };
  }
  if (found.status === 'PUBLISHED') {
    // Keep the endpoint current (e.g. a new ngrok address). Published content itself can't change.
    try { await graph('POST', found.id, { token, body: { endpoint_uri: endpoint } }); } catch (e) { log(`could not update form endpoint: ${e.message}`); }
    return { id: found.id, status: 'PUBLISHED' };
  }
  // Draft (e.g. an earlier publish failed): refresh content and endpoint, then publish.
  const fd = new FormData();
  fd.append('name', 'flow.json');
  fd.append('asset_type', 'FLOW_JSON');
  fd.append('file', new Blob([JSON.stringify(flowJson(kind))], { type: 'application/json' }), 'flow.json');
  await graph('POST', `${found.id}/assets`, { token, multipart: fd });
  await graph('POST', found.id, { token, body: { endpoint_uri: endpoint } });
  await graph('POST', `${found.id}/publish`, { token });
  return { id: found.id, status: 'PUBLISHED' };
}

export async function listTemplates(biz) {
  const token = tokenFor(biz);
  const wabaId = wabaFor(biz);
  if (!token || !wabaId) return [];
  const res = await graph('GET', `${wabaId}/message_templates`, { token, query: { fields: 'name,status,category,language,rejected_reason', limit: 200 } });
  const ours = new Map(Object.entries(META_TEMPLATES).map(([kind, t]) => [t.name, kind]));
  return (res.data || []).filter((t) => ours.has(t.name)).map((t) => ({
    kind: ours.get(t.name), name: t.name, status: t.status, category: t.category,
    reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : '',
  }));
}

export async function setupBusiness(biz) {
  const token = tokenFor(biz);
  const phoneId = biz.waCloud?.phoneNumberId;
  const wabaId = wabaFor(biz);
  if (!token || !phoneId) throw httpError(400, 'Connect WhatsApp first');
  if (!wabaId) throw httpError(400, 'WhatsApp account ID missing. For the Meta test number, set WA_TEST_WABA_ID in server/.env.');

  const result = { forms: {}, templates: [], errors: [] };
  const formsReady = flowKeyReady() && !!flowEndpointUrl() && !!env('WA_APP_SECRET');

  if (formsReady) {
    try {
      await graph('POST', `${phoneId}/whatsapp_business_encryption`, { token, form: { business_public_key: flowPublicKeyPem() } });
    } catch (e) {
      result.errors.push(`Forms key: ${e.message}`);
    }
    for (const kind of Object.keys(FLOW_DEFS)) {
      try {
        const f = await ensureFlow(token, wabaId, kind);
        biz.set(`waCloud.flows.${kind}`, f.id);
        result.forms[kind] = f;
      } catch (e) {
        result.errors.push(`Form ${kind}: ${e.message}`);
      }
    }
  } else {
    result.errors.push('Forms skipped: set PUBLIC_BASE_URL and WA_FLOW_PRIVATE_KEY_FILE (npm run flow-keys) in server/.env');
  }

  let existing = [];
  try { existing = await listTemplates(biz); } catch (e) { result.errors.push(`Templates: ${e.message}`); }
  const have = new Set(existing.map((t) => t.kind));
  for (const kind of Object.keys(META_TEMPLATES)) {
    if (have.has(kind)) continue;
    const flowId = META_TEMPLATES[kind].flowButton ? biz.waCloud?.flows?.[META_TEMPLATES[kind].flowButton.kind] : null;
    if (META_TEMPLATES[kind].flowButton && !flowId) continue; // needs the licence form first
    try {
      await graph('POST', `${wabaId}/message_templates`, { token, body: templateDefinition(kind, flowId) });
    } catch (e) {
      result.errors.push(`Template ${META_TEMPLATES[kind].name}: ${e.message}`);
    }
  }
  try { result.templates = await listTemplates(biz); } catch { result.templates = existing; }

  biz.set('waCloud.setupAt', new Date());
  await biz.save();
  log(`setup for ${biz.name}: forms ${Object.keys(result.forms).join(', ') || 'none'}, ${result.templates.length} templates, ${result.errors.length} problems`);
  return result;
}
