// Streams Spotify quotidiens d'un titre client, lus dans la base « 129 - Reporting »
// (table Songs, une ligne = un titre x un jour, alimentée chaque matin par le
// scénario Make streams). Lecture seule.
//
// Rattachement : la campagne Airtable (base Clients) porte ses IDs de campagnes Meta ;
// la table Tracks de 129 - Reporting porte les mêmes IDs (campaign_id_explore /
// campaign_id_scale). C'est la clé commune, plus fiable qu'un nom de titre.
//
// Env vars Vercel :
//   AIRTABLE_REPORTING_TOKEN    - optionnel : PAT avec data.records:read sur 129 - Reporting.
//                                 A defaut, AIRTABLE_TOKEN (il faut alors lui ajouter la base).
//   AIRTABLE_REPORTING_BASE_ID  - optionnel, defaut appE9u6IAG8fFzh0L (129 - Reporting).
//
// Tout échec renvoie null : la page client s'affiche sans le bloc streams.

import { q } from './_airtable.js';

const BASE = process.env.AIRTABLE_REPORTING_BASE_ID || 'appE9u6IAG8fFzh0L';
const TRACKS = 'tblTULbIUvGWy1XmT';
const SONGS = 'tblXQN1C8NxusmfyA';
const TF = { name: 'fld5LUcCVL5Ab3POr', spotify: 'fldBMSANKW4thoVUF' };
const SF = { date: 'fldl8LmxQ7PwFIldP', daily: 'fldczfTk8YMiwB7CF' };

// En dessous, la moyenne « avant campagne » n'a pas de sens (sortie récente, titre neuf).
const MIN_BASELINE_DAYS = 5;
const MIN_BASELINE_AVG = 30;

async function list(table, formula, fields, max = 400) {
  const token = process.env.AIRTABLE_REPORTING_TOKEN || process.env.AIRTABLE_TOKEN;
  if (!token) throw new Error('aucun token Airtable');
  const out = [];
  let offset;
  do {
    const p = new URLSearchParams({ filterByFormula: formula, pageSize: '100', returnFieldsByFieldId: 'true' });
    fields.forEach(f => p.append('fields[]', f));
    if (offset) p.set('offset', offset);
    const r = await fetch(`https://api.airtable.com/v0/${BASE}/${table}?${p}`, { headers: { Authorization: `Bearer ${token}` } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`[Airtable reporting ${r.status}] ${d?.error?.message || d?.error?.type || r.statusText}`);
    out.push(...(d.records || []));
    offset = d.offset;
  } while (offset && out.length < max);
  return out;
}

const mean = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

// campaignIds : IDs Meta de la campagne. startDay : premier jour de diffusion (AAAA-MM-JJ).
export async function streamsFor(campaignIds, startDay, baselineDays = 14) {
  if (!campaignIds.length || !startDay) return null;
  try {
    const cond = campaignIds.flatMap(id => [`{campaign_id_explore}=${q(id)}`, `{campaign_id_scale}=${q(id)}`]).join(',');
    const tracks = await list(TRACKS, `OR(${cond})`, [TF.name, TF.spotify], 5);
    const track = tracks[0];
    if (!track) return { status: 'no_track', days: [] };
    if (!track.fields[TF.spotify]) return { status: 'not_tracked', days: [] };

    const since = new Date(Date.parse(startDay) - baselineDays * 86400000).toISOString().slice(0, 10);
    const rows = await list(SONGS,
      `AND(ARRAYJOIN({Track})=${q(track.fields[TF.name])}, NOT(IS_BEFORE({Date}, ${q(since)})))`,
      [SF.date, SF.daily]);

    const days = rows
      .map(r => ({ date: r.fields[SF.date], streams: r.fields[SF.daily] }))
      .filter(d => d.date && typeof d.streams === 'number' && d.streams >= 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    const before = days.filter(d => d.date < startDay).map(d => d.streams);
    const during = days.filter(d => d.date >= startDay).map(d => d.streams);
    const baselineOk = before.length >= MIN_BASELINE_DAYS && mean(before) >= MIN_BASELINE_AVG;

    return {
      status: days.length ? 'ok' : 'waiting',
      latest: days.at(-1)?.date || null,
      days,
      before: baselineOk ? { avg: mean(before), days: before.length } : null,
      during: during.length ? { avg: mean(during), days: during.length } : null,
    };
  } catch (e) {
    console.warn('[streams]', e.message);
    return null;
  }
}
