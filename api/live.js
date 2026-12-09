// GET /live/<slug>/<token>  ->  /api/live?k=<token>
//
// Suivi live d'une campagne client, sans authentification : le jeton (UUID
// aléatoire, Campagnes → Token live) tient lieu d'accès. Vider le champ dans
// Airtable coupe le lien (au plus 5 min de cache CDN).
//
// Une ligne Campagnes = un lien, quel que soit le nombre de campagnes Meta
// derrière (EXPLORE, SCALE, relances : champ « IDs campagnes Meta »). Ajouter
// la SCALE dans Airtable l'intègre au lien existant, sans renvoyer de lien.
//
// Statut affiché (règle d'Antoine, 09/12/2026) : on lit le statut CONFIGURÉ de
// chaque campagne Meta, jamais l'état du compte pub. Compte désactivé ou en
// revue, campagne ACTIVE = « Live ». Seule une campagne en pause / supprimée
// passe la page en « Inactive ». Le client ne voit jamais l'état du compte.
//
// « Temps réel » = rafraîchi toutes les 5 min. Meta publie ses chiffres avec
// quelques heures de retard et réajuste les 2-3 derniers jours (attribution).
// Les streams viennent de 129 - Reporting (relevé Make quotidien, J-2).

import { graph, extractResults, primaryResult } from './_meta.js';
import { T, F, FN, find, get, q, metaIdList, slugify } from './_airtable.js';
import { streamsFor } from './_streams.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METRICS = 'spend,impressions,reach,frequency,cpm,inline_link_clicks,actions';
const WINNERS = 4;
const JUDGEABLE_SPEND = 10;   // une créa n'est jugée qu'à partir de 10 (devise du compte)
const TOP_COUNTRIES = 8;

const CAMP_FIELDS = [
  F.campagne.name, F.campagne.artist, F.campagne.trackName, F.campagne.status,
  F.campagne.startDate, F.campagne.endDate, F.campagne.currency, F.campagne.budgetRequested,
  F.campagne.metaIds, F.campagne.metaAccount, F.campagne.artwork, F.campagne.track,
  F.campagne.spotifyUrl,
];

// Date du jour (AAAA-MM-JJ) dans le fuseau du compte pub : c'est le fuseau des
// dates que renvoie Meta, donc celui de « aujourd'hui » pour les insights.
function dayIn(tz, d = new Date()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d); }
  catch { return d.toISOString().slice(0, 10); }
}
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

function shape(row = {}) {
  const r = primaryResult(extractResults(row.actions));
  return {
    spend: Number(row.spend || 0),
    impressions: Number(row.impressions || 0),
    reach: Number(row.reach || 0),
    frequency: Number(row.frequency || 0),
    cpm: Number(row.cpm || 0),
    link_clicks: Number(row.inline_link_clicks || 0),
    results: r.count,
    result_type: r.type,
  };
}

function sum(rows) {
  const o = { spend: 0, impressions: 0, link_clicks: 0, results: 0 };
  for (const r of rows) for (const k in o) o[k] += r[k];
  return o;
}

const phaseOf = (name = '') =>
  /scale/i.test(name) ? 'Scale' : /explore/i.test(name) ? 'Explore' : /beatport/i.test(name) ? 'Beatport' : 'Campaign';

function artworkOf(fields) {
  const a = Array.isArray(fields) ? fields[0] : null;
  return a?.thumbnails?.large?.url || a?.url || null;
}

const https = (u) => (/^https:\/\//i.test(String(u || '')) ? String(u) : null);

// Grandes vignettes si Meta accepte le modificateur, sinon les vignettes standard.
async function creativesMeta(ids) {
  const one = async (id) => {
    try { return await graph(id, { fields: 'id,preview_shareable_link,creative.thumbnail_width(600).thumbnail_height(600){thumbnail_url,image_url}' }); }
    catch { return graph(id, { fields: 'id,preview_shareable_link,creative{thumbnail_url,image_url}' }).catch(() => ({ id })); }
  };
  const rows = await Promise.all(ids.map(one));
  return Object.fromEntries(rows.map((r, i) => [ids[i], r]));
}

export default async function handler(req, res) {
  const k = String(req.query.k || '').trim();
  if (!UUID.test(k)) return res.status(404).json({ error: 'not_found' });

  let rec;
  try {
    const rows = await find(T.campagnes, `${FN.campLiveToken} = ${q(k)}`, { maxRecords: 1, fields: CAMP_FIELDS });
    rec = rows[0];
  } catch (e) {
    console.error('[live] airtable', e.message);
    return res.status(502).json({ error: 'unavailable' });
  }
  if (!rec) {
    res.setHeader('Cache-Control', 's-maxage=60');
    return res.status(404).json({ error: 'not_found' });
  }

  const cf = rec.fields;
  const ids = metaIdList(cf).slice(0, 10);
  let step = 'artwork';  // étape en cours, renvoyée (sans détail) si la page échoue
  const accountId = String(cf[F.campagne.metaAccount] || '').replace(/^act_/, '').trim();

  try {
    // Pochette : celle de la campagne, sinon celle du track lié.
    let artwork = artworkOf(cf[F.campagne.artwork]);
    if (!artwork && cf[F.campagne.track]?.[0]) {
      const tr = await get(T.tracks, cf[F.campagne.track][0]).catch(() => null);
      artwork = artworkOf(tr?.fields?.[F.track.artwork]);
    }

    const base = {
      generated_at: new Date().toISOString(),
      campaign: {
        title: cf[F.campagne.trackName] || cf[F.campagne.name] || '',
        artist: cf[F.campagne.artist] || '',
        slug: slugify(`${cf[F.campagne.artist] || ''} ${cf[F.campagne.trackName] || ''}`),
        artwork,
        spotify: /^https:\/\/open\.spotify\.com\//.test(cf[F.campagne.spotifyUrl] || '') ? cf[F.campagne.spotifyUrl] : null,
      },
    };

    // Lien créé avant le lancement : on montre la page, sans chiffres.
    if (!ids.length || !/^\d{5,25}$/.test(accountId)) {
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
      return res.status(200).json({ ...base, campaign: { ...base.campaign, status: 'scheduled' }, totals: null });
    }

    const act = `act_${accountId}`;
    step = 'campaigns';
    const [account, metas] = await Promise.all([
      // Compte en revue ou restreint : on continue avec la devise Airtable plutôt que d'échouer.
      graph(act, { fields: 'currency,timezone_name' }).catch(() => ({ currency: String(cf[F.campagne.currency] || '') })),
      // Une lecture par campagne (comme /api/report) : un ID mort n'empêche pas les autres.
      Promise.all(ids.map(id => graph(id, { fields: 'id,name,account_id,status,effective_status,start_time,stop_time' }).catch(e => ({ _err: e })))),
    ]);
    const firstErr = metas.find(c => c._err)?._err;

    // Un ID qui n'appartient pas au compte de la campagne est ignoré.
    const camps = metas.filter(c => !c._err && String(c.account_id) === accountId);
    if (!camps.length && firstErr) throw firstErr;
    if (!camps.length) throw new Error(`aucune campagne de ${ids.join(',')} sur ${act}`);
    const campIds = camps.map(c => c.id);

    const tz = account.timezone_name || 'Europe/Paris';
    const today = dayIn(tz);
    const starts = camps.map(c => c.start_time && dayIn(tz, new Date(c.start_time))).filter(Boolean).sort();
    const startDay = starts[0] || cf[F.campagne.startDate] || today;
    const since = startDay > today ? today : startDay;

    const scope = {
      time_range: JSON.stringify({ since, until: today }),
      filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: campIds }]),
    };

    step = 'insights';
    const [totals, daily, countries, ads, perCampaign, streams] = await Promise.all([
      graph(`${act}/insights`, { ...scope, fields: METRICS }),
      graph(`${act}/insights`, { ...scope, fields: `${METRICS},date_start`, time_increment: '1', limit: '500' }),
      graph(`${act}/insights`, { ...scope, fields: METRICS, breakdowns: 'country', limit: '250' }),
      graph(`${act}/insights`, { ...scope, level: 'ad', fields: `ad_id,ad_name,${METRICS}`, limit: '500' }),
      campIds.length > 1
        ? graph(`${act}/insights`, { ...scope, level: 'campaign', fields: `campaign_id,${METRICS}`, limit: '50' })
        : Promise.resolve({ data: [] }),
      streamsFor(campIds, startDay),
    ]);

    const t = shape(totals.data?.[0]);
    const days = (daily.data || [])
      .map(r => { const s = shape(r); return { date: r.date_start, spend: s.spend, impressions: s.impressions, link_clicks: s.link_clicks, results: s.results }; })
      .sort((a, b) => a.date.localeCompare(b.date));

    const complete = days.filter(d => d.date < today);
    const last7 = complete.slice(-7);

    // Statut : statut configuré des campagnes, jamais celui du compte pub.
    const now = Date.now();
    const isOn = (c) => c.status === 'ACTIVE' && (!c.stop_time || Date.parse(c.stop_time) > now);
    const airStatus = String(cf[F.campagne.status] || '');
    const finished = camps.every(c => (c.stop_time && Date.parse(c.stop_time) < now) || ['ARCHIVED', 'DELETED'].includes(c.status));
    let status = 'off';
    if (/clôtur/i.test(airStatus) || finished) status = 'ended';
    else if (startDay > today) status = 'scheduled';
    else if (camps.some(isOn)) status = 'live';

    const stops = camps.map(c => c.stop_time && dayIn(tz, new Date(c.stop_time))).filter(Boolean).sort();
    const endDay = cf[F.campagne.endDate] || (stops.length === camps.length ? stops.at(-1) : null);
    const lastDay = status === 'ended' ? (days.at(-1)?.date || today) : today;

    // Winning ads : créas jugeables (assez dépensé) au meilleur coût par résultat.
    // Les créas testées puis coupées n'apparaissent pas.
    const adRows = (ads.data || []).map(r => ({ id: r.ad_id, name: r.ad_name, ...shape(r) })).filter(a => a.results > 0);
    const judgeable = adRows.filter(a => a.spend >= JUDGEABLE_SPEND);
    const winners = (judgeable.length ? judgeable.sort((a, b) => a.spend / a.results - b.spend / b.results)
      : adRows.sort((a, b) => b.results - a.results)).slice(0, WINNERS);
    step = 'creatives';
    const am = await creativesMeta(winners.map(a => a.id));
    const creatives = winners.map(a => {
      const m = am[a.id] || {};
      return {
        name: a.name || '',
        thumbnail: https(m.creative?.image_url || m.creative?.thumbnail_url),
        preview: https(m.preview_shareable_link),
        spend: a.spend, results: a.results, impressions: a.impressions, link_clicks: a.link_clicks,
      };
    });

    // Budget : comparé au « Budget demandé » uniquement si la devise de la
    // campagne Airtable est celle du compte pub (jamais d'euros contre des dollars).
    const budget = Number(cf[F.campagne.budgetRequested] || 0);
    const cur = String(cf[F.campagne.currency] || '');
    let pacing = null;
    if (budget > 0 && cur === account.currency) {
      const pace3 = complete.slice(-3);
      const perDay = pace3.length ? pace3.reduce((s, d) => s + d.spend, 0) / pace3.length : 0;
      const left = Math.max(0, budget - t.spend);
      pacing = {
        budget,
        spent: t.spend,
        projected_end: status === 'live' && !endDay && perDay > 0 && left > 0
          ? addDays(today, Math.ceil(left / perDay)) : null,
      };
    }

    const byId = Object.fromEntries(camps.map(c => [c.id, c]));
    const phases = (perCampaign.data || []).map(r => {
      const c = byId[r.campaign_id] || {};
      return { label: phaseOf(c.name), on: isOn(c), start: c.start_time ? dayIn(tz, new Date(c.start_time)) : null, ...sum([shape(r)]) };
    }).sort((a, b) => String(a.start).localeCompare(String(b.start)));

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      ...base,
      currency: account.currency,
      timezone: tz,
      today,
      campaign: {
        ...base.campaign,
        status,
        start_date: startDay,
        end_date: endDay,
        day: Math.max(1, daysBetween(startDay, lastDay) + 1),
      },
      totals: t,
      last7: last7.length ? { ...sum(last7), days: last7.length } : null,
      complete: complete.length ? { ...sum(complete), days: complete.length } : null,
      daily: days,
      phases: phases.length > 1 ? phases : [],
      countries: (countries.data || []).map(r => ({ country: r.country, ...shape(r) }))
        .filter(c => c.impressions > 0)
        .sort((a, b) => b.results - a.results || b.impressions - a.impressions)
        .slice(0, TOP_COUNTRIES)
        .map(({ country, spend, results, impressions, link_clicks }) => ({ country, spend, results, impressions, link_clicks })),
      creatives,
      pacing,
      streams,
    });
  } catch (e) {
    // Détail dans les logs Vercel uniquement : la route est publique.
    // Code Meta et étape seulement : assez pour diagnostiquer (190 = token, 200/272 = accès
    // au compte, 100 = paramètre), rien du message brut.
    console.error('[live]', rec.id, step, e.message);
    // Pour un code 100 (paramètre refusé), le nom du paramètre aide et ne contient rien de sensible.
    const detail = e.metaCode === 100 ? String(e.message).replace(/^\[Meta[^\]]*\]\s*/, '').slice(0, 140) : undefined;
    return res.status(502).json({ error: 'unavailable', step, code: e.metaCode ? `meta_${e.metaCode}` : 'other', detail });
  }
}
