// Creation Meta (ecriture). Separe de _meta.js, qui reste en lecture seule avec le
// token ads_read du dashboard.
//
// Env var Vercel : token System User avec ads_management. Nom accepte, par ordre :
//   META_SYSTEM_USER_TOKEN, META_SYSTEM_USER, META_WRITE_TOKEN
//
// Regle : tout est cree en PAUSED. Rien ne diffuse sans action humaine dans Ads Manager.

import fs from 'fs';
import path from 'path';
import { API_VERSION } from './_meta.js';

const TEMPLATE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'config/meta-template.json'), 'utf8'));
const TOKEN_NAMES = ['META_SYSTEM_USER_TOKEN', 'META_SYSTEM_USER', 'META_WRITE_TOKEN'];

export function writeTokenName() {
  return TOKEN_NAMES.find(n => process.env[n]) || null;
}

function writeToken() {
  const n = writeTokenName();
  if (!n) throw new Error(`Token d'écriture Meta absent des variables Vercel (attendu : ${TOKEN_NAMES.join(' ou ')}).`);
  return process.env[n];
}

async function post(objPath, params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    body.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  body.set('access_token', writeToken());
  const r = await fetch(`https://graph.facebook.com/${API_VERSION}/${objPath}`, { method: 'POST', body });
  const d = await r.json();
  if (d.error) {
    const e = d.error;
    const detail = e.error_user_msg || e.error_user_title || '';
    throw new Error(`[Meta ${e.code}${e.error_subcode ? '/' + e.error_subcode : ''}] ${e.message}${detail ? ' — ' + detail : ''}`);
  }
  return d;
}

const minor = (amount) => Math.round(Number(amount) * 100);

function targeting(role, convertersAudienceId) {
  const r = TEMPLATE[role];
  const t = {
    geo_locations: { countries: TEMPLATE.countries, location_types: TEMPLATE.location_types },
    age_min: r.age_min,
    age_max: r.age_max,
    device_platforms: TEMPLATE.device_platforms,
    publisher_platforms: TEMPLATE.publisher_platforms,
    facebook_positions: TEMPLATE.facebook_positions,
    instagram_positions: TEMPLATE.instagram_positions,
    targeting_automation: { advantage_audience: r.advantage_audience },
  };
  if (convertersAudienceId && (TEMPLATE.exclude_converters?.roles || []).includes(role)) {
    t.excluded_custom_audiences = [{ id: convertersAudienceId }];
  }
  return t;
}

export function templateDefaults() {
  return {
    explore_daily_budget: TEMPLATE.explore.daily_budget,
    scale_daily_budget: TEMPLATE.scale.daily_budget,
    scale_cost_cap: TEMPLATE.scale.cost_cap,
  };
}

// Cree campagne + ad set pour un role (EXPLORE ou SCALE). Renvoie les IDs.
async function createRole(role, { adAccountId, pixelId, baseName, dailyBudget, costCap, convertersAudienceId }) {
  const r = TEMPLATE[role];
  const label = role.toUpperCase();
  const campaign = await post(`act_${adAccountId}/campaigns`, {
    name: `${baseName.artistTitle} — ${label} — ${baseName.key}`,
    objective: TEMPLATE.objective,
    status: 'PAUSED',
    special_ad_categories: [],
    daily_budget: minor(dailyBudget),
    bid_strategy: r.bid_strategy,
  });
  // Si l'ad set echoue, on garde l'ID de campagne : elle existe chez Meta (en pause)
  // et doit etre tracee dans Airtable plutot que de devenir orpheline.
  try {
    const adset = await post(`act_${adAccountId}/adsets`, {
      name: `${label} — ${r.age_min}-${r.age_max} — Reels + Stories`,
      campaign_id: campaign.id,
      status: 'PAUSED',
      billing_event: 'IMPRESSIONS',
      optimization_goal: TEMPLATE.optimization_goal,
      destination_type: 'WEBSITE',
      promoted_object: { pixel_id: pixelId, custom_event_type: TEMPLATE.conversion_event },
      bid_amount: r.bid_strategy === 'COST_CAP' ? minor(costCap) : undefined,
      targeting: targeting(role, convertersAudienceId),
    });
    return { campaignId: campaign.id, adsetId: adset.id };
  } catch (e) {
    return { campaignId: campaign.id, adsetId: null, adsetError: e.message };
  }
}

// Audience « déjà convertis » d'UN titre : personnes ayant cliqué vers une plateforme depuis ce
// fanlink (ViewContent dont content_ids contient le slug). Jamais une audience par compte : le
// pixel est partagé entre les clients, on exclurait les fans d'un autre artiste.
// Ne bloque jamais la création : en cas d'échec, la campagne part sans exclusion (signalé).
export async function createConvertersAudience({ adAccountId, pixelId, slug, artistTitle }) {
  const cfg = TEMPLATE.exclude_converters;
  if (!cfg || !(cfg.roles || []).length) return { id: null, note: null };
  if (!slug || !pixelId) return { id: null, note: 'Exclusion des déjà convertis non appliquée : slug ou pixel manquant.' };
  const days = Number(cfg.retention_days) || 30;
  const rule = {
    inclusions: {
      operator: 'or',
      rules: [{
        event_sources: [{ type: 'pixel', id: String(pixelId) }],
        retention_seconds: days * 86400,
        filter: {
          operator: 'and',
          filters: [
            { field: 'event', operator: 'eq', value: cfg.event || 'ViewContent' },
            { field: 'content_ids', operator: 'i_contains', value: String(slug) },
          ],
        },
      }],
    },
  };
  try {
    const a = await post(`act_${adAccountId}/customaudiences`, {
      name: `EXCL — Déjà convertis ${days}j — ${artistTitle}`,
      description: `Clics vers une plateforme depuis fanlinkhub.com/${slug}. Créée par le générateur 129, exclue de : ${cfg.roles.join(', ')}.`,
      rule,
      prefill: 1,
    });
    return { id: a.id, note: `Audience « déjà convertis ${days}j » ${a.id} créée, exclue de : ${cfg.roles.map(r => r.toUpperCase()).join(', ')}.` };
  } catch (e) {
    return { id: null, note: `Exclusion des déjà convertis non appliquée : ${e.message}` };
  }
}

// existing : { explore: campaignId|null, scale: campaignId|null } — on ne recree jamais.
export async function createCampaigns({ adAccountId, pixelId, artistTitle, key, slug, budgets, existing = {} }) {
  const out = { explore: null, scale: null, errors: [], notes: [], convertersAudienceId: null };
  // Audience créée seulement si un rôle à exclure reste à créer.
  const exclRoles = TEMPLATE.exclude_converters?.roles || [];
  let convertersAudienceId = null;
  if (exclRoles.some(r => !existing[r])) {
    const ca = await createConvertersAudience({ adAccountId, pixelId, slug, artistTitle });
    convertersAudienceId = out.convertersAudienceId = ca.id;
    if (ca.note) out.notes.push(ca.note);
  }
  const base = { adAccountId, pixelId, baseName: { artistTitle, key }, convertersAudienceId };
  for (const role of ['explore', 'scale']) {
    if (existing[role]) { out[role] = { campaignId: existing[role], skipped: true }; continue; }
    try {
      out[role] = await createRole(role, {
        ...base,
        dailyBudget: role === 'explore' ? budgets.explore : budgets.scale,
        costCap: budgets.costCap,
      });
      if (out[role].adsetError) out.errors.push(`${role.toUpperCase()} ad set : ${out[role].adsetError} (campagne ${out[role].campaignId} créée sans ad set)`);
    } catch (e) {
      out.errors.push(`${role.toUpperCase()} : ${e.message}`);
    }
  }
  return out;
}
