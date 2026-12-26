// Acces Airtable (base « Clients » de 129) pour l'onboarding et le generator.
//
// Env vars Vercel :
//   AIRTABLE_TOKEN     - Personal Access Token Airtable, scopes data.records:read +
//                        data.records:write, limite a la seule base Clients.
//   AIRTABLE_BASE_ID   - optionnel, defaut appZkmKmtuYYq2lgG (base Clients).
//
// On ecrit par ID de champ, jamais par nom : les noms changent, les IDs non.

export const BASE_ID = process.env.AIRTABLE_BASE_ID || 'appZkmKmtuYYq2lgG';

export const T = {
  comptes: 'tblndA3q8annHNdb6',
  campagnes: 'tbl3dqIAgInVFTiwM',
  tracks: 'tbl8Zzd82BNwfbKoC',
  adAccounts: 'tblzEKqroa0U39fU3',
  contacts: 'tblspUGl1hm776Lte',
  artistes: 'tblYz9HbMqNBj8JyM',          // Artistes suivis (veille scout-129)
};

export const F = {
  compte: {
    name: 'fldk00XHfsGv3JREH',
    token: 'fldV2NTEWDVh5qRh5',          // Token dashboard (UUID)
    slug: 'fld53WPtsjr3QVXXD',           // Slug dashboard
    defaultAdAccount: 'fldUy5DMci5cDd8CG',
    onboardingStatus: 'fldy82WNBKB10eHxy',
    feeDefault: 'fldYrE5IGhbQVnf8T',
    currency: 'fld6uAJVSVz7UOAWY',
    campagnes: 'fldGvhNTOTNwbdq2p',     // lien inverse vers Campagnes
    domains: 'fldxNZuHJEazWj63n',       // Domaines email (ex. cr2records.com)
    type: 'fldynDY2ULe7ld21j',          // Type de compte : Label / Management Company / « Artist » (espace final)
    emailMain: 'fldTJWawIDcZlQ4h8',     // Email principal
    status: 'fldJ9LE49BNtha1UV',        // Statut compte
    onboardingDate: 'fldTr7thq3iDqJCLM', // Date onboarding
    notes: 'fldZLuHUsDMhxUSRH',         // Notes compte
    artistes: 'fldLgsxGNzwnC6wQa',      // Artistes suivis (lien)
  },
  track: {
    title: 'fldI8DeuYSNfnk1UR',
    artist: 'fldjArSvVWX742MUn',
    featuring: 'fldhmuENSh4gOhPpS',
    compte: 'fldx3FGyae7md76TH',
    releaseType: 'fldiFU2jqJ0daaKwF',
    releaseDate: 'fldq6zMjWWcibZE3m',
    isrc: 'fldB5d3005olGegC2',
    upc: 'fldon73v2hBjbt3Ja',
    spotifyUrl: 'fldlctmSaGpfLRtY2',
    spotifyId: 'fldiik46KEGVCChwD',
    appleUrl: 'fldJ9kUwCwju1dMq5',
    deezerUrl: 'fld5bxokY3IIHSzQr',
    amazonUrl: 'fldRYAaH0ZkAzPGDN',
    youtubeUrl: 'fld9eyiWZQhCliIq7',
    otherDsp: 'fldJveKBBXvz59v7s',
    dspStatus: 'fld0zuPAczNcM8Tpc',
    genre: 'fldMzNzIYLOLUxfje',
    language: 'fldXEE2oaM3Sp0UIo',
    distributor: 'fldrZ4wdCazY7SE5V',
    discoveryMode: 'fld0Hgifp6XAyR8il',
    artwork: 'fldH9qqP8ytqlxTj6',
    key: 'fldDAgcCNuFRMkWCX',
  },
  campagne: {
    name: 'fldhIpiplWBe2gVOK',
    compte: 'fldg2lhWS7VRHckcI',
    status: 'fldHvYHVkIHI3l3L1',
    context: 'fldkhxNKRqlBobxHU',
    type: 'fldbF9PCWXtsePav8',
    artist: 'fldMdLrd9TGQiEMW0',
    trackName: 'fldsTdQnF5T5EHxpU',
    spotifyUrl: 'fldsGgSzVNutMjG2n',
    fanlinkUrl: 'fldnjyabwWBUKsaC9',
    startDate: 'fld3V07woA4j90rj4',
    endDate: 'fldOonML1la8TY8jK',
    currency: 'fldfYiDglwRfzYRka',
    budgetRequested: 'fld2dPEK3yxG8kXJ6',
    objective: 'fldlzn4fYE0CPgJRk',
    notes: 'fldOsFHoNiHztGUBA',
    metaAccount: 'fldL23Ykfasogngrq',
    metaIds: 'fld6ZyHGcGYpsArX3',       // IDs campagnes Meta (EXPLORE, SCALE…), séparés par des virgules
    releaseDate: 'fldYbY2r0NH5j6PFK',
    pageIgFb: 'fld443uc64lrRDJ5v',
    artwork: 'fldosHCAYgQebaANV',
    track: 'fld8dKD2VmJfW5hgc',
    adAccount: 'fldIqmo589EsBWD25',
    territories: 'fldeVyxgeuLlqeOw2',
    parallelActions: 'fldQomonNN2gheLDl',
    driveFolder: 'flduEmLrCq22h1ScK',
    submittedBy: 'fldLCLKf8IFdN8wVf',
    declaredIdentity: 'fldzcMlYdQ7w2D91G',
    clientFilesLink: 'fldaHlg7koK3TWTg9',
    pageAccess: 'fldj3MnqQDsLwKzvj',     // Accès Page / IG
    creas: 'fldfRe2yDCK1SB9DZ',          // Créas : Dark posts (vidéos envoyées) / Posts Instagram existants
    igPosts: 'flde5ufkayvZz8daq',        // Posts Instagram à diffuser (un lien par ligne)
    termsAcceptedAt: 'fld2070ikBKfkopAU', // Conditions acceptées le (dateTime)
    termsVersion: 'fldDRos1wIVZTU124',    // Version conditions
    reportLink: 'fldGa11yMLpEm3KMC',      // Lien report (url)
    liveToken: 'fldCuLdYpER0oWZ7N',       // Token live (UUID du lien de suivi client, vide = lien coupé)
    metaBudget: 'fldq41QY9ay5AeyPB',      // Budget Meta : budget pub HORS honoraires, seul budget montré au client
  },
  contact: {
    name: 'fldBqZjkgn9SnqBDQ',
    email: 'fldCZTt0B8MwSw1lT',
    compte: 'fldzgWevxoo7qQHfk',
    notes: 'fldVXPExA6LLs5Tjh',         // Notes relation
    pipe: 'fldjTAzengXOZF6ks',          // Statut pipe
    decisionMaker: 'fldn0bhy7d06srZdf', // Décisionnaire
  },
  artiste: {
    name: 'fld1NObU4BiHdLqmA',
    spotifyArtistId: 'fld3aROCQ4Z9YGVd0',
    active: 'fldX9Br8NgKXdEUvJ',
    origin: 'fldaa3TOovDPp00qI',        // Agence / CR2 Records
    compte: 'fldZW6nYY99dU44Xv',
    seedTrack: 'fldhGLNGlzJN27GeL',     // Spotify track ID (amorce) : le job scout-129 en déduit l'artist ID
  },
  adAccount: {
    name: 'fldYT1TATC3euYTGM',
    metaId: 'fldCXX77Sdm5neXkr',
    currency: 'flddhOVhLpoHibONA',
    timezone: 'fldik6T1mIswGg2wX',
    pixelId: 'fldYTjnI3lbaMcZm5',
    slugPrefix: 'fldDh9866pWBhKgY7',
    conversionEvent: 'fldR6hZ77tH5l5N3L',
    status: 'fldyP92q0c8GG4S5G',
    notes: 'fldwpVGZ7AW6R79BT',
  },
};

// filterByFormula se lit par NOM de champ : on centralise les noms utilises dans
// les formules ici, pour n'avoir qu'un endroit a corriger si un champ est renomme.
// Champs Statut fanlink / Statut Meta / slug / mood tags / tracking Meta / Campaign ID
// EXPLORE / SCALE supprimés de Campagnes (11/2026). Les statuts se déduisent désormais :
//   fanlink : Fanlink rempli ou non ; slug = chemin de l'URL Fanlink ;
//   Meta    : IDs campagnes Meta (rôle de chaque ID retrouvé dans les Notes).
export function fanlinkStatus(cf) {
  return cf[F.campagne.fanlinkUrl] ? 'Prompt envoyé' : 'À générer';
}

export function slugOf(cf) {
  const m = String(cf[F.campagne.fanlinkUrl] || '').match(/fanlinkhub\.com\/(.+?)\/?$/);
  return m ? m[1] : '';
}

export function metaIdList(cf) {
  return String(cf[F.campagne.metaIds] || '').split(/[\s,;]+/).filter(id => /^\d+$/.test(id));
}

// { explore, scale } : IDs déjà créés par le generator, pour ne jamais recréer.
export function metaRoles(cf) {
  const ids = metaIdList(cf), notes = String(cf[F.campagne.notes] || ''), out = { explore: null, scale: null };
  for (const role of ['explore', 'scale']) {
    const re = new RegExp(`${role.toUpperCase()} : campagne (\\d+)`, 'g');
    for (const m of notes.matchAll(re)) if (ids.includes(m[1])) out[role] = m[1];
  }
  // IDs saisis à la main sans trace dans les Notes : ordre EXPLORE, SCALE.
  if (!out.explore && !out.scale && ids.length >= 2) { out.explore = ids[0]; out.scale = ids[1]; }
  return out;
}

export function metaStatus(cf) {
  const r = metaRoles(cf);
  if (r.explore && r.scale) return 'Créée en pause';
  return metaIdList(cf).length ? 'Incomplète' : 'À créer';
}

export const FN = {
  compteToken: '{Token dashboard}',
  trackIsrc: '{ISRC}',
  campTrack: '{Track}',
  campFanlink: '{Fanlink}',
  campMetaIds: '{IDs campagnes Meta}',
  campStatut: '{Statut}',
  campLiveToken: '{Token live}',
  campName: '{Nom campagne}',
  compteStatut: '{Statut compte}',
  contactEmail: '{Email}',
  compteDomains: '{Domaines email}',
  compteName: '{Name}',
  contactName: '{Nom}',
  artisteName: '{Artiste}',
  adAccountPrefix: '{Préfixe slug fanlink}',
};

function token() {
  const t = process.env.AIRTABLE_TOKEN;
  if (!t) throw new Error('AIRTABLE_TOKEN absent des variables Vercel.');
  return t;
}

async function call(method, path, body) {
  const r = await fetch(`https://api.airtable.com/v0/${BASE_ID}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = d?.error?.message || d?.error?.type || d?.error || r.statusText;
    throw new Error(`[Airtable ${r.status}] ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  return d;
}

// Echappe une valeur pour une formule Airtable entre guillemets doubles.
export function q(v) {
  return '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// Airtable renvoie au plus 100 enregistrements par page : au-delà, on suit `offset`
// jusqu'à maxRecords (sans ça, une recherche sur 200 comptes s'arrêtait en silence à 100).
export async function find(table, formula, { maxRecords = 100, fields } = {}) {
  const out = [];
  let offset;
  do {
    const params = new URLSearchParams({ filterByFormula: formula, maxRecords: String(maxRecords), pageSize: String(Math.min(100, maxRecords)), returnFieldsByFieldId: 'true' });
    if (fields) fields.forEach(f => params.append('fields[]', f));
    if (offset) params.set('offset', offset);
    const d = await call('GET', `${table}?${params}`);
    out.push(...(d.records || []));
    offset = d.offset;
  } while (offset && out.length < maxRecords);
  return out.slice(0, maxRecords);
}

export async function get(table, id) {
  return call('GET', `${table}/${id}?returnFieldsByFieldId=true`);
}

// Si un champ a été supprimé dans Airtable, l'API refuse TOUT l'enregistrement
// (422 « Unknown field name »). Plutôt que de bloquer un client sur le formulaire,
// on retire le champ fautif, on journalise, et on réessaie (au plus 5 champs).
async function writeTolerant(method, table, record) {
  const fields = { ...record.fields };
  for (let i = 0; ; i++) {
    try {
      const d = await call(method, table, { records: [{ ...record, fields }], returnFieldsByFieldId: true });
      return d.records[0];
    } catch (e) {
      const m = /Unknown field name: "([^"]+)"/.exec(e.message);
      if (!m || !(m[1] in fields) || i >= 5) throw e;
      console.warn(`[airtable] champ ${m[1]} absent de ${table} (supprimé ?) : ignoré pour cette écriture`);
      delete fields[m[1]];
    }
  }
}

export async function create(table, fields) {
  return writeTolerant('POST', table, { fields });
}

export async function update(table, id, fields) {
  return writeTolerant('PATCH', table, { id, fields });
}

// Upload direct d'une piece jointe (<= 5 Mo, limite de l'API Airtable).
export async function uploadAttachment(recordId, fieldId, { contentType, filename, base64 }) {
  const r = await fetch(`https://content.airtable.com/v0/${BASE_ID}/${recordId}/${fieldId}/uploadAttachment`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contentType, filename, file: base64 }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error(`[Airtable upload ${r.status}] ${d?.error?.message || r.statusText}`);
  }
  return r.json();
}

// Lien de suivi live d'une campagne : https://129agency.com/live/<artiste-titre>/<token>
// Lettres que NFD ne décompose pas (Pølaroit → polaroit) : translittérées ici seulement,
// pour ne pas changer les slugs déjà produits ailleurs par slugify.
const TRANSLIT = { 'ø': 'o', 'Ø': 'o', 'æ': 'ae', 'Æ': 'ae', 'œ': 'oe', 'Œ': 'oe', 'ß': 'ss', 'ł': 'l', 'Ł': 'l', 'đ': 'd', 'Đ': 'd' };
export function liveLink(base, artist, title, token) {
  const words = `${artist || ''} ${title || ''}`.replace(/[øØæÆœŒßłŁđĐ]/g, c => TRANSLIT[c]);
  return `${String(base).replace(/\/$/, '')}/live/${slugify(words) || 'campaign'}/${token}`;
}

export function siteBase(req) {
  if (process.env.PUBLIC_SITE_BASE) return process.env.PUBLIC_SITE_BASE.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
}

export function slugify(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
