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

// Comptes que le token System User ne lit pas (CR2 et ERA ne sont pas partagés au BM 129) :
// second essai avec le token de lecture de la vitrine (META_ONAIR_TOKEN, scope ads_read, voir
// on-air.js). Sans lui, tous les liens CR2 et ERA répondaient meta_10 (constaté le 21/12/2026).
// Il expire (60 jours max) : le vrai remède est de partager ces deux comptes au System User.
const DENIED = new Set([10, 200, 272, 273]);   // codes Meta « pas de permission »
async function graphAny(path, params) {
  try { return { data: await graph(path, params), token: null }; }
  catch (e) {
    const perso = process.env.META_ONAIR_TOKEN;
    if (!perso || !DENIED.has(e.metaCode)) throw e;
    // L'erreur du second essai est la plus utile : 190 = token de la vitrine expiré.
    return { data: await graph(path, params, perso), token: perso };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const METRICS = 'spend,impressions,reach,frequency,cpm,inline_link_clicks,actions';
const WINNERS = 4;
const JUDGEABLE_SPEND = 10;   // une créa n'est jugée qu'à partir de 10 (devise du compte)
const DAMPING_SPEND = 50;     // amortit le gain des créas peu diffusées (devise du compte)
const TOP_COUNTRIES = 8;

const CAMP_FIELDS = [
  F.campagne.name, F.campagne.artist, F.campagne.trackName, F.campagne.status,
  F.campagne.startDate, F.campagne.endDate, F.campagne.currency, F.campagne.metaBudget,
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
async function creativesMeta(ids, tokenOf) {
  const one = async (id) => {
    const tok = tokenOf(id);
    try { return await graph(id, { fields: 'id,preview_shareable_link,creative.thumbnail_width(600).thumbnail_height(600){thumbnail_url,image_url}' }, tok); }
    catch { return graph(id, { fields: 'id,preview_shareable_link,creative{thumbnail_url,image_url}' }, tok).catch(() => ({ id })); }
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

    step = 'campaigns';
    // Une lecture par campagne (comme /api/report) : un ID mort n'empêche pas les autres.
    // Token qui lit chaque compte : null = System User. Reste côté serveur, jamais dans la réponse.
    const tokens = new Map();
    const metas = await Promise.all(ids.map(id =>
      graphAny(id, { fields: 'id,name,account_id,status,effective_status,start_time,stop_time' })
        .then(({ data, token }) => { tokens.set(String(data.account_id), token); return data; })
        .catch(e => ({ _err: e }))));
    const found = metas.filter(c => !c._err);
    if (!found.length) throw metas.find(c => c._err)?._err || new Error(`aucune campagne lisible : ${ids.join(',')}`);

    // Comptes : celui de la fiche (« Compte Meta ») d'abord, puis ceux des autres IDs. Cas réel :
    // une campagne relancée sur un nouveau compte après la désactivation de l'ancien (Montemarco,
    // #2 → #3) garde ses deux campagnes dans « IDs campagnes Meta », et la dépense des deux compte.
    const accIds = [...new Set([accountId, ...found.map(c => String(c.account_id))])]
      .filter(a => found.some(c => String(c.account_id) === a));
    const accs = await Promise.all(accIds.map(a =>
      // Compte désactivé ou en revue : on continue sans ses réglages plutôt que d'échouer.
      graph(`act_${a}`, { fields: 'currency,timezone_name' }, tokens.get(a)).catch(() => ({}))));
    const currency = accs.find(a => a.currency)?.currency || String(cf[F.campagne.currency] || '');
    // Jamais d'additions entre devises : un compte dans une autre devise est laissé de côté.
    const groups = accIds.map((a, i) => ({ act: `act_${a}`, token: tokens.get(a), acc: accs[i], camps: found.filter(c => String(c.account_id) === a) }))
      .filter(g => !g.acc.currency || g.acc.currency === currency);
    const camps = groups.flatMap(g => g.camps);
    const campIds = camps.map(c => c.id);

    const tz = accs.find(a => a.timezone_name)?.timezone_name || 'Europe/Paris';
    const today = dayIn(tz);
    const starts = camps.map(c => c.start_time && dayIn(tz, new Date(c.start_time))).filter(Boolean).sort();
    const startDay = starts[0] || cf[F.campagne.startDate] || today;
    const since = startDay > today ? today : startDay;

    step = 'insights';
    const pull = async (g) => {
      const scope = {
        time_range: JSON.stringify({ since, until: today }),
        filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: g.camps.map(c => c.id) }]),
      };
      const [totals, daily, countries, ads, perCampaign, adStatus] = await Promise.all([
        graph(`${g.act}/insights`, { ...scope, fields: METRICS }, g.token),
        // Jour par jour ET par campagne : sert au total du jour et à la part Explore / Scale.
        graph(`${g.act}/insights`, { ...scope, level: 'campaign', fields: `campaign_id,${METRICS},date_start`, time_increment: '1', limit: '500' }, g.token),
        graph(`${g.act}/insights`, { ...scope, fields: METRICS, breakdowns: 'country', limit: '250' }, g.token),
        graph(`${g.act}/insights`, { ...scope, level: 'ad', fields: `ad_id,ad_name,${METRICS}`, limit: '500' }, g.token),
        graph(`${g.act}/insights`, { ...scope, level: 'campaign', fields: `campaign_id,${METRICS}`, limit: '50' }, g.token),
        // Statut des pubs : une créa coupée ne s'affiche pas en gagnante tant que la campagne tourne.
        graph(`${g.act}/ads`, { filtering: scope.filtering, fields: 'id,effective_status', limit: '500' }, g.token).catch(() => null),
      ]);
      return { token: g.token, totals: totals.data || [], daily: daily.data || [], countries: countries.data || [], ads: ads.data || [],
        perCampaign: perCampaign.data || [], adStatus: adStatus ? adStatus.data || [] : null };
    };
    const [pulls, streams] = await Promise.all([
      // Le compte principal doit répondre ; un ancien compte illisible est ignoré.
      Promise.all(groups.map((g, i) => i === 0 ? pull(g) : pull(g).catch(e => { console.warn('[live] compte ignoré', g.act, e.message); return null; }))),
      streamsFor(campIds, startDay),
    ]);
    const P = pulls.filter(Boolean);
    const rows = (k) => P.flatMap(p => p[k]);

    // Totaux : sommes ; la portée de deux comptes s'additionne (léger surcompte des personnes vues deux fois).
    const parts = rows('totals').map(shape);
    const t = parts.length ? parts.reduce((a, b) => ({ ...a,
      spend: a.spend + b.spend, impressions: a.impressions + b.impressions, reach: a.reach + b.reach,
      link_clicks: a.link_clicks + b.link_clicks, results: a.results + b.results, result_type: a.result_type || b.result_type })) : shape();
    t.frequency = t.reach ? t.impressions / t.reach : 0;
    t.cpm = t.impressions ? t.spend / t.impressions * 1000 : 0;

    const campById = Object.fromEntries(camps.map(c => [c.id, c]));
    const byDay = {};
    for (const r of rows('daily')) {
      const s = shape(r), d = (byDay[r.date_start] ||= { date: r.date_start, spend: 0, impressions: 0, link_clicks: 0, results: 0, by: {} });
      d.spend += s.spend; d.impressions += s.impressions; d.link_clicks += s.link_clicks; d.results += s.results;
      const ph = phaseOf(campById[r.campaign_id]?.name);
      const b = (d.by[ph] ||= { spend: 0, results: 0 });
      b.spend += s.spend; b.results += s.results;
    }
    // Part Explore / Scale par jour, seulement quand les deux phases existent.
    const split = ['Explore', 'Scale'].every(ph => Object.values(byDay).some(d => d.by[ph]));
    const days = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)).map(({ by, ...d }) =>
      split ? { ...d, explore: by.Explore || { spend: 0, results: 0 }, scale: by.Scale || { spend: 0, results: 0 } } : d);

    const byCountry = {};
    for (const r of rows('countries')) {
      const s = shape(r), c = (byCountry[r.country] ||= { country: r.country, spend: 0, results: 0, impressions: 0, link_clicks: 0 });
      c.spend += s.spend; c.results += s.results; c.impressions += s.impressions; c.link_clicks += s.link_clicks;
    }
    const ads = { data: rows('ads') };
    const perCampaign = { data: rows('perCampaign') };
    const countries = { list: Object.values(byCountry) };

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

    // Créas gagnantes (règle d'Antoine, 09/12/2026) : coût bas ET volume. Classement par
    // redirections gagnées = redirections obtenues − celles qu'aurait données la même dépense au
    // coût moyen de la campagne. Amorti sur les petites dépenses : une créa à 15 € et 0,17 € ne
    // passe pas devant une créa à 360 € et 0,19 €. Seules les créas au-dessus de la moyenne sont
    // « gagnantes ». Tant que la campagne tourne, une créa coupée (en pause) n'apparaît pas.
    const rate = t.spend ? t.results / t.spend : 0;
    const statusRows = P.every(p => p.adStatus) ? P.flatMap(p => p.adStatus) : null;
    const adOn = statusRows ? new Set(statusRows.filter(a => a.effective_status === 'ACTIVE').map(a => a.id)) : null;
    const adRows = (ads.data || []).map(r => ({ id: r.ad_id, name: r.ad_name, ...shape(r) })).filter(a => a.results > 0);
    for (const a of adRows) {
      a.gain = a.results - a.spend * rate;
      a.score = a.gain * a.spend / (a.spend + DAMPING_SPEND);
    }
    const running = camps.some(isOn);
    const judgeable = adRows.filter(a => a.spend >= JUDGEABLE_SPEND && (!running || !adOn || adOn.has(a.id)));
    const ahead = judgeable.filter(a => a.score > 0).sort((a, b) => b.score - a.score);
    const winners = (ahead.length ? ahead : judgeable.sort((a, b) => b.score - a.score).slice(0, 1)).slice(0, WINNERS);
    step = 'creatives';
    const adToken = new Map(P.flatMap(p => p.ads.map(r => [r.ad_id, p.token])));
    const am = await creativesMeta(winners.map(a => a.id), id => adToken.get(id));
    // Pas de nom de pub côté client : ce sont des noms internes (« Re-Use3 - topPErf4 ») ou des
    // noms de fichiers (« v26044gc0000… »). La vignette et l'aperçu suffisent. Le JSON est public
    // (le jeton suffit) : le nom n'y figure pas non plus.
    const creatives = winners.map(a => {
      const m = am[a.id] || {};
      return {
        gain: Math.round(a.gain),
        thumbnail: https(m.creative?.image_url || m.creative?.thumbnail_url),
        preview: https(m.preview_shareable_link),
        spend: a.spend, results: a.results, impressions: a.impressions, link_clicks: a.link_clicks,
      };
    });

    // Budget : uniquement le champ « Budget Meta » (budget pub HORS honoraires). Jamais le
    // « Budget demandé », qui peut inclure les honoraires 129 selon la campagne. Vide = pas de barre.
    // Et seulement si la devise Airtable est celle du compte (jamais d'euros contre des dollars).
    const budget = Number(cf[F.campagne.metaBudget] || 0);
    const cur = String(cf[F.campagne.currency] || '');
    let pacing = null;
    if (budget > 0 && cur === currency) {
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

    // Phases (Explore / Scale) : une campagne relancée ailleurs reste dans sa phase, on additionne.
    const byId = Object.fromEntries(camps.map(c => [c.id, c]));
    const byPhase = {};
    for (const r of perCampaign.data || []) {
      const c = byId[r.campaign_id] || {}, s = shape(r), label = phaseOf(c.name);
      const p = (byPhase[label] ||= { label, on: false, start: null, spend: 0, impressions: 0, link_clicks: 0, results: 0 });
      p.on ||= isOn(c);
      const st = c.start_time ? dayIn(tz, new Date(c.start_time)) : null;
      if (st && (!p.start || st < p.start)) p.start = st;
      p.spend += s.spend; p.impressions += s.impressions; p.link_clicks += s.link_clicks; p.results += s.results;
    }
    const phases = Object.values(byPhase).sort((a, b) => String(a.start).localeCompare(String(b.start)));
    // Phase en cours, pour le bandeau « où en est la campagne » : Scale dès qu'une Scale tourne.
    const hasPh = (l) => byPhase[l] || camps.some(c => phaseOf(c.name) === l);
    const onPh = (l) => camps.some(c => phaseOf(c.name) === l && isOn(c));
    // Le Scale est une décision manuelle et financière (rallonge, souvent sur la même campagne) :
    // le statut Airtable « Live — Scale » fait foi, en plus d'une campagne SCALE qui tourne.
    const phase_now = status === 'ended' ? 'ended' : (onPh('Scale') || /scale/i.test(airStatus)) ? 'Scale'
      : (onPh('Explore') || hasPh('Explore')) ? (hasPh('Scale') && !onPh('Explore') ? 'Scale' : 'Explore') : null;

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      ...base,
      currency,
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
      phase_now,
      phase_split: split,
      avg_cpr: t.results ? t.spend / t.results : null,
      countries: countries.list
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
