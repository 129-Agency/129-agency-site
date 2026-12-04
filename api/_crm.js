// CRM : ce que le formulaire d'onboarding écrit dans Comptes, Contacts et Artistes suivis
// quand le client n'est pas (ou pas entièrement) reconnu. Décision d'Antoine du 04/12/2026 :
// tout nouvel onboarding doit laisser un Compte, un Contact et ses artistes suivis, sans saisie à la main.
//
// Règles :
//   - Compte : d'abord le Compte qui porte exactement le nom de société déclaré (insensible à la casse),
//     sinon un nouveau Compte. Le domaine de l'email n'est enregistré que s'il est propre à l'équipe
//     (ni gmail.com & co, ni umusic.com & co : voir isTeamDomain).
//   - Contact : l'email connu est rattaché ; sinon on reprend la fiche créée à la main après le call
//     (même nom, sans email) ; sinon on crée la fiche. Le Statut pipe avance à « 3. Onboarding reçu ».
//   - Artiste suivi : l'artiste principal (premier crédité) du titre, rattaché au Compte, avec le titre
//     comme amorce Spotify pour que le job scout-129 retrouve son artist ID.
// Rien ici ne doit bloquer le client : l'appelant attrape les erreurs et les note dans la Campagne.

import crypto from 'crypto';
import { T, F, FN, find, create, update, q, slugify } from './_airtable.js';
import { emailDomain, isTeamDomain } from './_onboarding.js';

const PIPE_EARLY = ['', '1. Call fait', '2. Onboarding envoyé'];
const lower = (s) => String(s || '').trim().toLowerCase();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const frDate = (iso) => iso.split('-').reverse().join('/');
const ids = (v) => (Array.isArray(v) ? v : []).map(x => (typeof x === 'string' ? x : x?.id)).filter(Boolean);
const withLink = (current, id) => [...new Set([...ids(current), id])];

// « Solto,  Salif Keita , Danny Roma x Manrix » -> ['Solto', 'Salif Keita', 'Danny Roma', 'Manrix'].
// « x » n'est un séparateur qu'entouré d'espaces (pour ne pas couper « Alex Kennon » ou « XXL »).
export function splitArtists(s) {
  return String(s || '')
    .split(/\s*(?:,|&|\+|\/|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bvs\b\.?|\swith\s|\sx\s|\sX\s)\s*/i)
    .map(a => a.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// Compte au nom exact (casse et espaces ignorés). Deux homonymes : on ne devine pas.
export async function compteByName(name) {
  const n = lower(name).replace(/\s+/g, ' ');
  if (!n) return null;
  const rows = await find(T.comptes, `LOWER(TRIM(${FN.compteName})) = ${q(n)}`, { maxRecords: 2 });
  return rows.length === 1 ? rows[0] : null;
}

async function defaultAdAccountId() {
  try {
    const rows = await find(T.adAccounts, `LOWER(TRIM(${FN.adAccountPrefix})) = "129"`, { maxRecords: 1 });
    return rows[0]?.id || null;
  } catch { return null; }
}

// Renvoie { compte, created, via } : via = 'nom' (compte existant retrouvé) ou 'créé'.
export async function ensureCompte({ company, email, artist, currency }) {
  const existing = await compteByName(company);
  if (existing) return { compte: existing, created: false, via: 'nom' };

  const name = String(company).trim().replace(/\s+/g, ' ').slice(0, 160);
  const domain = emailDomain(email);
  const day = today();
  const isArtist = splitArtists(artist).some(a => lower(a) === lower(name));
  const fields = {
    [F.compte.name]: name,
    [F.compte.emailMain]: String(email || '').trim().toLowerCase(),
    [F.compte.status]: 'Onboardé — sans campagne',
    [F.compte.onboardingDate]: day,
    [F.compte.token]: crypto.randomUUID(),
    [F.compte.slug]: slugify(name) || 'client',
    [F.compte.notes]: `Créé automatiquement par le formulaire d'onboarding le ${frDate(day)} : email ${String(email || '').toLowerCase()} non reconnu, société déclarée « ${name} ». À compléter : type de compte, source, apporté par, owner, fee si deal spécial.`,
  };
  if (isTeamDomain(domain)) fields[F.compte.domains] = domain;
  if (['EUR', 'USD', 'GBP'].includes(currency)) fields[F.compte.currency] = currency;
  if (isArtist) fields[F.compte.type] = 'Artist ';    // libellé exact de l'option, espace final compris
  const adAccount = await defaultAdAccountId();
  if (adAccount) fields[F.compte.defaultAdAccount] = [adAccount];

  try {
    return { compte: await create(T.comptes, fields), created: true, via: 'créé' };
  } catch (e) {
    // Option de liste renommée dans Airtable (Type, Statut, Devise) : on recrée sans les listes.
    if (!/INVALID_MULTIPLE_CHOICE|select option|choice/i.test(e.message)) throw e;
    delete fields[F.compte.type]; delete fields[F.compte.status]; delete fields[F.compte.currency];
    return { compte: await create(T.comptes, fields), created: true, via: 'créé' };
  }
}

// Contact de la personne qui remplit le formulaire, rattaché au Compte. Renvoie la fiche (ou null).
export async function ensureContact({ compte, contact, name, email, created, via }) {
  const e = String(email || '').trim().toLowerCase();
  const day = frDate(today());

  // 1. Email déjà connu : rattacher au Compte s'il ne l'est pas, faire avancer le pipe.
  if (contact) {
    const cf = contact.fields || {};
    const patch = {};
    if (!ids(cf[F.contact.compte]).includes(compte.id)) patch[F.contact.compte] = withLink(cf[F.contact.compte], compte.id);
    if (PIPE_EARLY.includes(cf[F.contact.pipe]?.name ?? cf[F.contact.pipe] ?? '')) patch[F.contact.pipe] = '3. Onboarding reçu';
    if (Object.keys(patch).length) await update(T.contacts, contact.id, patch).catch(err => console.error('[crm] contact', err.message));
    return contact;
  }
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!n) return null;

  // 2. Fiche créée à la main après le call de qualification (nom seul, sans email) : on la complète
  //    plutôt que d'en créer une seconde (doublon « Zak Benjamin » / « zak benjamin », nov. 2026).
  const sameName = await find(T.contacts, `AND(LOWER(TRIM(${FN.contactName})) = ${q(lower(n))}, ${FN.contactEmail} = '')`, { maxRecords: 5 });
  const reusable = sameName.filter(r => {
    const linked = ids(r.fields?.[F.contact.compte]);
    return !linked.length || linked.includes(compte.id);
  });
  if (reusable.length === 1) {
    const r = reusable[0];
    const prev = r.fields?.[F.contact.notes] || '';
    const patch = {
      [F.contact.email]: e,
      [F.contact.compte]: withLink(r.fields?.[F.contact.compte], compte.id),
      [F.contact.notes]: `${prev ? prev + '\n' : ''}Email ajouté par le formulaire d'onboarding le ${day}.`,
    };
    if (PIPE_EARLY.includes(r.fields?.[F.contact.pipe]?.name ?? r.fields?.[F.contact.pipe] ?? '')) patch[F.contact.pipe] = '3. Onboarding reçu';
    return update(T.contacts, r.id, patch);
  }

  // 3. Nouvelle fiche.
  const how = created ? 'nouveau compte créé' : via === 'domaine' ? 'domaine reconnu' : via === 'nom' ? 'société déclarée = compte existant' : 'lien client';
  const fields = {
    [F.contact.name]: n.slice(0, 120),
    [F.contact.email]: e,
    [F.contact.compte]: [compte.id],
    [F.contact.pipe]: '3. Onboarding reçu',
    [F.contact.notes]: `Créé par le formulaire d'onboarding le ${day} (${how}). Vérifier le rôle.`,
  };
  if (created) fields[F.contact.decisionMaker] = true;   // seule personne connue du nouveau compte
  return create(T.contacts, fields);
}

// Ajoute l'artiste principal aux Artistes suivis du Compte. Renvoie 'créé', 'rattaché', 'déjà suivi' ou null.
export async function followArtist({ compte, artist, spotifyTrackId }) {
  const main = splitArtists(artist)[0];
  if (!main || !compte) return null;
  // Un duo déjà suivi (« Coco & Breezy ») se retrouve par le nom complet avant d'être découpé.
  const full = String(artist).replace(/\s+/g, ' ').trim();
  const names = [...new Set([full, full.split(',')[0].trim(), main].map(lower))];
  const rows = await find(T.artistes, `OR(${names.map(n => `LOWER(TRIM(${FN.artisteName})) = ${q(n)}`).join(', ')})`, { maxRecords: 3 });
  rows.sort((a, b) => names.indexOf(lower(a.fields?.[F.artiste.name])) - names.indexOf(lower(b.fields?.[F.artiste.name])));
  if (rows.length) {
    const r = rows[0];
    const af = r.fields || {};
    const patch = {};
    if (!ids(af[F.artiste.compte]).includes(compte.id)) patch[F.artiste.compte] = withLink(af[F.artiste.compte], compte.id);
    if (!af[F.artiste.spotifyArtistId] && !af[F.artiste.seedTrack] && spotifyTrackId) patch[F.artiste.seedTrack] = spotifyTrackId;
    if (!Object.keys(patch).length) return 'déjà suivi';
    await update(T.artistes, r.id, patch);   // « Actif » décoché à la main : on ne le recoche pas
    return 'rattaché';
  }
  const cr2 = /^cr2\b/i.test(String(compte.fields?.[F.compte.name] || '')) || lower(compte.fields?.[F.compte.slug]) === 'cr2';
  const fields = {
    [F.artiste.name]: main.slice(0, 120),
    [F.artiste.active]: true,
    [F.artiste.origin]: cr2 ? 'CR2 Records' : 'Agence',
    [F.artiste.compte]: [compte.id],
  };
  if (spotifyTrackId) fields[F.artiste.seedTrack] = spotifyTrackId;
  await create(T.artistes, fields);
  return 'créé';
}
