// GET  /api/share-links                    -> campagnes avec IDs Meta + leur lien live
// POST /api/share-links {id, action}       -> action « create » (crée le jeton s'il manque)
//                                             ou « revoke » (vide le jeton : lien coupé)
// Header requis : Authorization: Bearer <TOOLS_PASSWORD>
//
// Le lien porte le « Token live » de la campagne (UUID aléatoire, jamais le Record ID) :
//   https://129agency.com/live/<artiste-titre>/<token>
// À la création, le lien est aussi écrit dans « Lien report » si ce champ est vide.

import crypto from 'crypto';
import { requireAdmin } from './_meta.js';
import { T, F, FN, find, get, update, metaIdList, slugify } from './_airtable.js';
import { readJson } from './_onboarding.js';

function siteBase(req) {
  if (process.env.PUBLIC_SITE_BASE) return process.env.PUBLIC_SITE_BASE.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
}

const linkFor = (req, cf, tok) =>
  `${siteBase(req)}/live/${slugify(`${cf[F.campagne.artist] || ''} ${cf[F.campagne.trackName] || ''}`) || 'campaign'}/${tok}`;

const ORDER = ['Live — Scale', 'Live — Explore', 'En pause', 'Brief', 'Clôturée'];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const auth = requireAdmin(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.message });

  try {
    if (req.method === 'GET') {
      const rows = await find(T.campagnes, `${FN.campMetaIds} != ''`, {
        maxRecords: 300,
        fields: [F.campagne.name, F.campagne.status, F.campagne.metaIds, F.campagne.metaAccount,
          F.campagne.artist, F.campagne.trackName, F.campagne.startDate, F.campagne.liveToken],
      });
      const items = rows.map(r => {
        const cf = r.fields;
        return {
          id: r.id,
          name: cf[F.campagne.name] || '(sans nom)',
          status: cf[F.campagne.status] || '',
          account: cf[F.campagne.metaAccount] || '',
          metaCount: metaIdList(cf).length,
          start: cf[F.campagne.startDate] || null,
          link: cf[F.campagne.liveToken] ? linkFor(req, cf, cf[F.campagne.liveToken]) : null,
        };
      }).sort((a, b) => {
        const oa = ORDER.indexOf(a.status), ob = ORDER.indexOf(b.status);
        return (oa < 0 ? 9 : oa) - (ob < 0 ? 9 : ob) || String(b.start).localeCompare(String(a.start));
      });
      return res.status(200).json({ items });
    }

    if (req.method === 'POST') {
      const { id, action } = await readJson(req);
      if (!/^rec[A-Za-z0-9]{14}$/.test(String(id || ''))) return res.status(400).json({ error: 'Campagne inconnue.' });
      const rec = await get(T.campagnes, id);
      const cf = rec.fields;

      if (action === 'revoke') {
        const fields = { [F.campagne.liveToken]: '' };
        if (String(cf[F.campagne.reportLink] || '').includes('/live/')) fields[F.campagne.reportLink] = null;
        await update(T.campagnes, id, fields);
        return res.status(200).json({ link: null });
      }

      if (!metaIdList(cf).length) return res.status(400).json({ error: 'Aucun ID de campagne Meta sur cette campagne.' });
      let tok = cf[F.campagne.liveToken];
      const fields = {};
      if (!tok) { tok = crypto.randomUUID(); fields[F.campagne.liveToken] = tok; }
      const link = linkFor(req, cf, tok);
      if (!cf[F.campagne.reportLink]) fields[F.campagne.reportLink] = link;
      if (Object.keys(fields).length) await update(T.campagnes, id, fields);
      return res.status(200).json({ link });
    }

    return res.status(405).json({ error: 'GET ou POST.' });
  } catch (e) {
    console.error('[share-links]', e);
    return res.status(500).json({ error: e.message });
  }
}
