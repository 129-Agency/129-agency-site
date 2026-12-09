// GET /api/cron-live-links  — Vercel Cron, toutes les 10 minutes (vercel.json → crons).
//
// Donne un lien de suivi live à toute ligne de Campagnes qui n'en a pas : campagnes
// saisies à la main dans Airtable (celles du formulaire d'onboarding l'ont dès leur
// création). Écrit « Token live » (UUID aléatoire) et « Lien report », sauf si ce dernier
// contient un autre lien que le nôtre.
//
// Vider « Token live » coupe l'ancien lien ; un nouveau lien est recréé au passage
// suivant (à ne transmettre au client qu'au besoin).
//
// Accès : Vercel Cron seulement. Si CRON_SECRET est défini dans Vercel, Vercel l'envoie
// en « Authorization: Bearer … » et il est exigé ; sinon, l'agent « vercel-cron » l'est.

import crypto from 'crypto';
import { T, F, FN, find, update, liveLink } from './_airtable.js';

const BASE = (process.env.PUBLIC_SITE_BASE || 'https://129agency.com').replace(/\/$/, '');

function allowed(req) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
    return crypto.timingSafeEqual(h(req.headers.authorization || ''), h(`Bearer ${secret}`));
  }
  return /^vercel-cron\//i.test(String(req.headers['user-agent'] || ''));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!allowed(req)) return res.status(401).json({ error: 'unauthorized' });

  try {
    const rows = await find(T.campagnes, `AND(${FN.campLiveToken} = '', ${FN.campName} != '')`, {
      maxRecords: 50,
      fields: [F.campagne.name, F.campagne.artist, F.campagne.trackName, F.campagne.reportLink, F.campagne.liveToken],
    });
    let created = 0;
    for (const r of rows) {
      const cf = r.fields;
      const tok = crypto.randomUUID();
      const artist = cf[F.campagne.artist] || '';
      const title = cf[F.campagne.trackName] || (artist ? '' : cf[F.campagne.name] || '');
      const link = liveLink(BASE, artist, title, tok);
      const fields = { [F.campagne.liveToken]: tok };
      const prev = String(cf[F.campagne.reportLink] || '');
      if (!prev || prev.includes('/live/')) fields[F.campagne.reportLink] = link;
      await update(T.campagnes, r.id, fields);
      created++;
    }
    return res.status(200).json({ created });
  } catch (e) {
    console.error('[cron-live-links]', e.message);
    return res.status(500).json({ error: 'failed' });
  }
}
