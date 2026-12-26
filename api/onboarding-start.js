// POST /api/onboarding-start   (public — lien générique /onboarding, ou lien prérempli ?k=)
//
// 1. Identifie le client : jeton ?k= si présent, sinon email -> Contact -> Compte, sinon domaine.
//    Client non reconnu (04/12/2026) : Compte retrouvé par le nom de société déclaré, ou créé ;
//    Contact créé ou complété ; artiste principal ajouté aux Artistes suivis (api/_crm.js).
//    Si l'écriture CRM échoue, la campagne est quand même créée, sans Compte, marquée « à vérifier ».
// 2. Crée le dossier Drive de la campagne (si Google est configuré) : un seul dossier à plat,
//    directement dans le dossier racine, nommé « AAAA-MM-JJ - Artiste - Titre » (date de Paris).
//    Ni dossier client, ni sous-dossiers : tous les fichiers y vont ensemble (décision du 16/11/2026).
// 3. Crée (ou réutilise, à ISRC égal) la fiche Track, puis la fiche Campagne, avec son lien
//    de suivi live (Token live + Lien report).
// 4. Ouvre une session d'upload Drive par fichier et renvoie un jeton signé par fichier,
//    plus un jeton de soumission pour /api/onboarding-finish.

import crypto from 'crypto';
import { T, F, FN, find, create, update, q, slugify, liveLink, siteBase } from './_airtable.js';
import { ensureFolder, rootFolderId, startResumable, putChunk, driveConfigured } from './_google.js';
import { identify, signUpload, readJson, clean, cleanUrl, spotifyIdFrom, artworkUrlFrom, igPostUrl } from './_onboarding.js';
import { ensureCompte, ensureContact, followArtist } from './_crm.js';

const RELEASE_TYPES = ['Single', 'EP', 'Album', 'Compilation'];
const GENRES = ['afro_house', 'afrobeat', 'dance', 'deep_house', 'downtempo', 'house', 'indie_dance',
  'melodic_techno', 'organic_house', 'pop', 'progressive', 'slap_house'];
const LANGS = ['en', 'fr', 'es', 'pt', 'de', 'it', 'instrumental'];
const CURRENCIES = ['EUR', 'USD', 'GBP'];
const ACTIONS = ['Radio', 'Pitch playlist éditorial', 'Playlists tierces', 'TikTok / UGC', 'Influence',
  'Presse', 'Autre agence ads', 'Aucune'];
const KINDS = ['audio', 'video', 'visual', 'artwork', 'other'];
const MAX_FILES = 40;
const PAGE_ACCESS = {
  in_place: 'Déjà en place',
  done: 'Donné par le client',
  // « Demande à envoyer par 129 » retiré le 23/11/2026 : les demandes se perdent dans Meta,
  // c'est l'artiste qui invite 129 (Business ID + tuto vidéo à l'étape 4).
  help: "Besoin d'aide",
};
const MAX_FILE_BYTES = 5 * 1024 ** 3;
const IG_MAX = 10;
const CREAS = { upload: 'Dark posts (vidéos envoyées)', instagram: 'Posts Instagram existants' };
// Versions de 129agency.com/terms. Le formulaire envoie la version affichée sous le bouton d'envoi
// (« By submitting this form, you agree to our terms ») : c'est la preuve d'acceptation.
const TERMS = { v1: 'v1 · 26/10/2026', 'v1.1': 'v1.1 · 29/10/2026' };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only.' });

  let b;
  try { b = await readJson(req); } catch (e) { return res.status(e.status || 400).json({ error: 'Unreadable request.' }); }

  try {
    // --- Validation -------------------------------------------------------
    const who = b.identity || {}, t = b.track || {}, c = b.campaign || {};
    const idEmail = clean(who.email, 200).toLowerCase();
    const artist = clean(t.artist, 200), title = clean(t.title, 200);
    const errors = [];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(idEmail)) errors.push('Your email');

    // Client reconnu (email dans les Contacts, ou lien ?k=) : nom et société viennent d'Airtable.
    let { compte, contact, via } = errors.length ? { compte: null, contact: null, via: null } : await identify({ k: b.k, email: idEmail });
    let cf = compte?.fields || {};
    const idName = clean(who.name, 120) || clean(contact?.fields?.[F.contact.name], 120);
    const idCompany = clean(who.company, 160) || clean(cf[F.compte.name], 160);
    if ((!compte || !contact) && !idName) errors.push('Your name');
    if (!compte && !idCompany) errors.push('Label / company');
    if (!artist) errors.push('Artist');
    if (!title) errors.push('Title');
    if (!RELEASE_TYPES.includes(t.releaseType)) errors.push('Release type');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(t.releaseDate || ''))) errors.push('Release date');
    if (!GENRES.includes(t.genre)) errors.push('Genre');
    if (!LANGS.includes(t.language)) errors.push('Language');
    const budget = Number(c.budget);
    if (!Number.isFinite(budget) || budget <= 0) errors.push('Budget');
    const currency = CURRENCIES.includes(c.currency) ? c.currency : null;
    if (!currency) errors.push('Currency');

    const drive = driveConfigured();
    const filesLink = cleanUrl(c.filesLink);
    const artworkUrl = b.hasArtwork ? null : artworkUrlFrom(t.artworkUrl);
    // Sans Drive, seuls les métadonnées et l'artwork (inline, copié dans Airtable) passent.
    const files = drive && Array.isArray(b.files) ? b.files : [];
    if (files.length > MAX_FILES) errors.push(`Maximum ${MAX_FILES} files`);
    if (!b.hasArtwork && !artworkUrl && !filesLink) errors.push('Artwork (or a link to your files)');
    // Audio requis pour chaque release : un fichier audio déposé, ou un lien vers les fichiers.
    if (!files.some(f => f.kind === 'audio') && !filesLink) errors.push('Audio (or a link to your files)');
    // Créas (25/11/2026) : soit le client envoie ses vidéos (dark posts), soit on fait tourner
    // des posts déjà publiés sur l'Instagram de l'artiste — au moins un lien de post valide.
    const igMode = c.adSource === 'instagram';
    const igPosts = igMode && Array.isArray(c.igPosts)
      ? [...new Set(c.igPosts.slice(0, 20).map(igPostUrl).filter(Boolean))].slice(0, IG_MAX) : [];
    if (igMode && !igPosts.length) errors.push('At least one link to a post or Reel from the artist’s Instagram');
    // Mode vidéos : au moins une vidéo déposée (16/11/2026), un lien peut la compléter, pas la remplacer.
    if (drive && !igMode && !files.some(f => f.kind === 'video')) errors.push('At least one video for the ads');
    for (const f of files) {
      if (!KINDS.includes(f.kind) || !clean(f.name) || !(Number(f.size) > 0) || Number(f.size) > MAX_FILE_BYTES) {
        errors.push(`Invalid file: ${clean(f.name, 80) || '(no name)'}`);
      }
    }
    if (errors.length) return res.status(400).json({ error: 'Missing or invalid: ' + errors.join(', ') + '.' });

    // --- Client non reconnu : Compte retrouvé par le nom déclaré, ou créé -----------
    let crmNote = '';
    let compteCreated = false;
    if (!compte) {
      try {
        const r = await ensureCompte({ company: idCompany, email: idEmail, artist, currency });
        compte = r.compte; cf = compte.fields || {}; via = r.via; compteCreated = r.created;
        crmNote = r.created
          ? `ℹ Nouveau compte créé automatiquement (email non reconnu) : « ${clean(cf[F.compte.name], 160)} ». Vérifier type de compte, source, apporté par et fee avant de lancer.`
          : `ℹ Rattaché au compte existant « ${clean(cf[F.compte.name], 160)} » d'après la société déclarée (email non reconnu) : vérifier que la personne fait partie de ce compte.`;
      } catch (e) {
        console.error('[onboarding-start] compte', e.message);
        crmNote = `⚠ Compte non créé automatiquement (${clean(e.message, 300)}).`;
      }
    }

    // --- Identité déclarée ---------------------------------------------------------
    const declared = `${idName} — ${idEmail} — ${idCompany}`;

    // --- Clé track ---------------------------------------------------------
    const clientSlug = slugify(cf[F.compte.slug] || cf[F.compte.name] || idCompany) || 'client';
    const trackKey = `${clientSlug}/${slugify(`${artist} ${title}`)}`;

    // --- Drive ---------------------------------------------------------------
    // Un dossier par campagne, à plat dans la racine : « AAAA-MM-JJ - Artiste - Titre ».
    let campaignFolder = null;
    if (drive) {
      campaignFolder = await ensureFolder(`${parisDate()} - ${artist} - ${title}`, await rootFolderId());
    }

    // --- Track (réutilisée si même ISRC) ------------------------------------------
    const isrc = clean(t.isrc, 15).toUpperCase().replace(/[^A-Z0-9]/g, '');
    let trackRec = null;
    if (isrc) {
      const hits = await find(T.tracks, `${FN.trackIsrc} = ${q(isrc)}`, { maxRecords: 1 });
      trackRec = hits[0] || null;
    }
    const spotifyUrl = cleanUrl(t.spotifyUrl);
    if (!trackRec) {
      const tf = {
        [F.track.title]: title,
        [F.track.artist]: artist,
        [F.track.releaseType]: t.releaseType,
        [F.track.releaseDate]: t.releaseDate,
        [F.track.genre]: t.genre,
        [F.track.language]: t.language,
        [F.track.key]: trackKey,
        [F.track.dspStatus]: 'En attente',
        [F.track.discoveryMode]: t.discoveryMode === 'oui',
      };
      if (compte) tf[F.track.compte] = [compte.id];
      const opt = {
        [F.track.featuring]: clean(t.featuring, 200),
        [F.track.isrc]: isrc,
        [F.track.upc]: clean(t.upc, 20).replace(/[^0-9]/g, ''),
        [F.track.spotifyUrl]: spotifyUrl,
        [F.track.spotifyId]: spotifyIdFrom(spotifyUrl),
        [F.track.appleUrl]: cleanUrl(t.appleUrl),
        [F.track.deezerUrl]: cleanUrl(t.deezerUrl),
        [F.track.amazonUrl]: cleanUrl(t.amazonUrl),
        [F.track.youtubeUrl]: cleanUrl(t.youtubeUrl),
        [F.track.distributor]: clean(t.distributor, 120),
      };
      for (const [k, v] of Object.entries(opt)) if (v) tf[k] = v;
      trackRec = await create(T.tracks, tf);
    }

    // --- Campagne ----------------------------------------------------------------
    const actions = (Array.isArray(c.parallelActions) ? c.parallelActions : []).filter(a => ACTIONS.includes(a));
    const today = new Date().toISOString().slice(0, 10);
    const warn = compte ? '' : '⚠ Client non reconnu (email absent des Contacts) : rattacher cette campagne et sa Track à un Compte avant de lancer.\n\n';
    const returning = (cf[F.compte.campagnes] || []).length > 0;
    const access = PAGE_ACCESS[c.pageAccess] || null;
    const ig = clean(c.instagram, 120).replace(/^https?:\/\/(www\.)?instagram\.com\//i, '@').replace(/\/$/, '');
    const fb = clean(c.facebook, 300);
    const pageIgFb = [ig && `IG: ${ig.startsWith('@') ? ig : '@' + ig}`, fb && `FB: ${fb}`].filter(Boolean).join(' · ') || clean(c.pageIgFb, 300);
    const SFA = { done: 'invitation envoyée', later: 'à faire avant le lancement', help: "besoin d'aide" };
    const sfaNote = SFA[c.sfa] ? `Spotify for Artists (hello@129agency.com) : ${SFA[c.sfa]}.` : '';
    const thirdParty = actions.includes('Playlists tierces') ? clean(c.thirdPartyStrategy, 2000) : '';
    const thirdNote = thirdParty ? `Stratégie playlists tierces (à nous signaler avant chaque push) :\n${thirdParty}` : '';
    const cfields = {
      [F.campagne.name]: `${artist} - ${title}`,
      [F.campagne.track]: [trackRec.id],
      [F.campagne.status]: 'Brief',
      [F.campagne.context]: compte && returning ? 'Client existant' : 'Nouveau client',
      [F.campagne.type]: t.releaseDate < today ? 'Catalogue' : 'Release',
      [F.campagne.artist]: artist,
      [F.campagne.trackName]: title,
      [F.campagne.releaseDate]: t.releaseDate,
      [F.campagne.currency]: currency,
      [F.campagne.budgetRequested]: budget,
      [F.campagne.declaredIdentity]: declared,
    };
    // Lien de suivi live créé avec la campagne (page « Programmée » jusqu'au lancement Meta).
    const liveToken = crypto.randomUUID();
    cfields[F.campagne.liveToken] = liveToken;
    cfields[F.campagne.reportLink] = liveLink(siteBase(req), artist, title, liveToken);
    if (TERMS[b.terms]) {
      cfields[F.campagne.termsAcceptedAt] = new Date().toISOString();
      cfields[F.campagne.termsVersion] = TERMS[b.terms];
    }
    const copt = {
      [F.campagne.driveFolder]: campaignFolder?.webViewLink,
      [F.campagne.clientFilesLink]: filesLink,
      [F.campagne.spotifyUrl]: spotifyUrl,
      [F.campagne.objective]: clean(c.objective, 200) || 'Streams',
      [F.campagne.territories]: clean(c.territories, 1000),
      [F.campagne.pageIgFb]: pageIgFb,
      [F.campagne.pageAccess]: access,
      [F.campagne.creas]: CREAS[igMode ? 'instagram' : 'upload'],
      [F.campagne.igPosts]: igPosts.join('\n'),
      [F.campagne.artwork]: artworkUrl ? [{ url: artworkUrl, filename: `${slugify(`${artist} ${title}`)}-cover.jpg` }] : null,
      [F.campagne.notes]: [warn.trim(), crmNote, clean(c.notes, 4000), sfaNote, thirdNote].filter(Boolean).join('\n\n'),
      [F.campagne.startDate]: /^\d{4}-\d{2}-\d{2}$/.test(String(c.startDate || '')) ? c.startDate : null,
      [F.campagne.parallelActions]: actions.length ? actions : null,
    };
    for (const [k, v] of Object.entries(copt)) if (v) cfields[k] = v;
    if (compte) {
      cfields[F.campagne.compte] = [compte.id];
      if (cf[F.compte.defaultAdAccount]?.length) cfields[F.campagne.adAccount] = cf[F.compte.defaultAdAccount];
    }
    // Contact de la personne : rattaché s'il existe, complété s'il a été créé à la main après le call
    // (nom seul), créé sinon. Elle sera accueillie par son prénom la prochaine fois.
    let submitter = contact;
    const crmWarnings = [];
    if (compte) {
      try {
        submitter = await ensureContact({ compte, contact, name: idName, email: idEmail, created: compteCreated, via });
      } catch (e) { console.error('[onboarding-start] contact', e.message); crmWarnings.push('contact non créé : ' + e.message); }
    }
    if (submitter) cfields[F.campagne.submittedBy] = [submitter.id];
    const campaign = await create(T.campagnes, cfields);

    // Pochette trouvée en ligne : copiée sur la Track (Airtable la télécharge) et sur Drive.
    const notesExtra = [...crmWarnings];

    // Artiste principal ajouté aux Artistes suivis du compte (veille des sorties, job scout-129).
    if (compte) {
      try { await followArtist({ compte, artist, spotifyTrackId: trackRec.fields?.[F.track.spotifyId] || spotifyIdFrom(spotifyUrl) }); }
      catch (e) { notesExtra.push('artiste suivi : ' + e.message); }
    }
    if (artworkUrl) {
      if (!trackRec.fields?.[F.track.artwork]?.length) {
        try { await update(T.tracks, trackRec.id, { [F.track.artwork]: [{ url: artworkUrl }] }); } catch (e) { notesExtra.push('artwork Track : ' + e.message); }
      }
      if (campaignFolder) {
        try { await copyToDrive(artworkUrl, `ARTWORK (plateforme) - ${artist} - ${title}.jpg`, campaignFolder.id); }
        catch (e) { notesExtra.push('artwork Drive : ' + e.message); }
      }
    }
    if (notesExtra.length) {
      const prev = cfields[F.campagne.notes] || '';
      await update(T.campagnes, campaign.id, { [F.campagne.notes]: (prev + '\n' + notesExtra.map(n => '⚠ ' + n).join('\n')).trim() }).catch(() => {});
    }

    // Statut d'onboarding du compte : on ne fait qu'avancer un compte encore en début de parcours.
    if (compte && ['', 'Non démarré', 'Formulaire envoyé'].includes(cf[F.compte.onboardingStatus] || '')) {
      const next = access === 'Déjà en place' || access === 'Donné par le client' ? 'Formulaire reçu' : 'Accès Meta en attente';
      await update(T.comptes, compte.id, { [F.compte.onboardingStatus]: next }).catch(() => {});
    }

    // --- Sessions d'upload ---------------------------------------------------------
    // Ouvertes 6 par 6 : en série, 40 fichiers approchaient la limite de 30 s de la fonction,
    // alors que la Campagne est déjà créée (un timeout ici = doublon si le client renvoie).
    const uploads = await mapLimit(files, 6, async (f, i) => {
      const name = f.kind === 'artwork' ? `ARTWORK - ${clean(f.name, 180)}` : clean(f.name, 200);
      const session = await startResumable({ name, mimeType: clean(f.type, 120), size: Number(f.size), parentId: campaignFolder.id });
      return { index: i, token: signUpload({ u: session, c: campaign.id, s: Number(f.size) }) };
    });

    return res.status(200).json({
      ok: true,
      campaignId: campaign.id,
      submission: signUpload({ c: campaign.id, finish: true }, 24 * 3600),
      drive,
      recognized: Boolean(compte),
      uploads,
    });
  } catch (e) {
    console.error('[onboarding-start]', e);
    return res.status(500).json({ error: 'Server error. Try again in a few minutes; if it persists, let 129 know.', detail: e.message });
  }
}

// Date du jour à Paris, AAAA-MM-JJ : préfixe du dossier Drive (trié chronologiquement).
function parisDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Applique fn à chaque élément, n à la fois, en conservant l'ordre des résultats.
async function mapLimit(list, n, fn) {
  const out = new Array(list.length);
  let next = 0;
  const worker = async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
  return out;
}

async function copyToDrive(url, name, parentId) {
  const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`téléchargement ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!buf.length || buf.length > 8 * 1024 * 1024) throw new Error('taille inattendue');
  const mimeType = r.headers.get('content-type') || 'image/jpeg';
  const session = await startResumable({ name, mimeType, size: buf.length, parentId });
  await putChunk(session, buf, `bytes 0-${buf.length - 1}/${buf.length}`);
}
