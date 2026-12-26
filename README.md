# 129 Agency — site (proposition B)

Static site, no build step. Deploy as-is (Vercel: framework "Other", output = root).

- `index.html` — whole site (CSS + JS inline)
- `img/` — covers and partner logos

To plug in:
- **On air (home)**: `/api/on-air` lit les campagnes en diffusion sur les comptes 129, CR2 et ERA (`config/on-air.json`) et renvoie titre / artistes / label / pochette / jour de campagne, sans aucun chiffre. Règle : spend > 0 sur 3 jours ET nom en « Artiste - Titre — EXPLORE|SCALE ». Corrections de titre, pochette ou masquage d'un client : bloc `overrides` du même fichier. Cache CDN 1 h.
- **Book a call**: paste the Lemcal embed inside `#lemcal-embed`. Bookings → Airtable via Lemcal webhook (or Make/Zapier).

## Internal tools (fusionnés depuis 129-Agency/internal-tools, 20/10/2026)

Même projet Vercel que le site : un seul jeu de variables d'environnement.

| URL | Rôle | Accès |
|---|---|---|
| `/internal-tools` | Hub des outils | Page sans données |
| `/internal-tools/fanlink` | Generator V2 : prompt Lovable, réécriture Airtable, création Meta en pause, liens formulaire client | Mot de passe `TOOLS_PASSWORD` |
| `/internal-tools/ads` | Ads Dashboard (sources 129 et CR2) | Mot de passe `TOOLS_PASSWORD` |
| `/onboarding?k=…` | Formulaire client (anglais), un lien par client | Jeton du client |
| `/client-report?…&sig=…` | Ancien rapport client (IDs figés dans l'URL), remplacé par `/live` | Lien signé |
| `/internal-tools/live` | Création / copie / coupure des liens live clients | Mot de passe `TOOLS_PASSWORD` |
| `/live/<artiste-titre>/<token>` | Suivi live client (charte 129, EN/FR) | Jeton de la campagne |
| `/api/*` | Fonctions serveur | Mot de passe, jeton client ou jeton d'upload signé |

Mail « New submission » : à chaque formulaire d'onboarding clôturé, `/api/onboarding-finish` envoie à Antoine et Sacha (`NOTIFY_EMAILS`) un récap complet relu dans Airtable (client, track, campagne, fichiers, notes, liens Airtable / Drive / generator). Transport : l'application Apps Script de `tools/google-apps-script/` (MailApp). Un échec est noté dans la Campagne, jamais montré au client.

CRM (onboarding, 04/12/2026) : un client non reconnu ne laisse plus une campagne orpheline. `/api/onboarding-start` retrouve le Compte qui porte exactement le nom de société déclaré, sinon crée le Compte (token et slug du dashboard, ad account 129 par défaut, domaine email seulement s'il est propre à l'équipe : jamais gmail.com ni les domaines partagés des majors et distributeurs, umusic.com, warnermusic.com, believe.com…). Il rattache, complète (fiche créée à la main après le call, nom seul) ou crée le Contact, avance son Statut pipe à « 3. Onboarding reçu », et ajoute l'artiste principal aux Artistes suivis avec le titre en amorce Spotify. Code : `api/_crm.js`. Un échec d'écriture CRM ne bloque jamais le client : la campagne passe, marquée « à vérifier ».

Drive (onboarding) : un dossier par campagne, à plat dans le dossier racine (« Ad Campaigns Assets »), nommé « AAAA-MM-JJ - Artiste - Titre » (date de Paris). Tous les fichiers y vont ensemble, sans dossier client ni sous-dossiers ; la cover est préfixée `ARTWORK -`.

Vidéos des ads (étape 3, 25/11/2026) : le client choisit entre « Send us videos » (dark posts : au moins une vidéo déposée, un lien peut la compléter, pas la remplacer) et « Use posts from the artist's Instagram » (au moins un lien de post ou Reel, 10 max, vidéos facultatives). Écrit dans Campagnes → `Créas` et `Posts Instagram à diffuser` (liens normalisés, un par ligne), repris dans le mail « New submission » et le Fanlink Generator. Le client est prévenu qu'un post dont la musique vient de la bibliothèque Instagram (même le titre de l'artiste) ne peut pas tourner en ads : il faut le son « Original audio ».

Vidéos déposées : 50 secondes max (pas de clips complets), durée lue dans le navigateur à l'ajout. Durée illisible (ProRes, codec non pris en charge) : acceptée jusqu'à 1 Go, refusée au-delà.

Variables d'environnement : voir `.env.example`. Aucun secret dans le repo.
Le mot de passe d'accès (`TOOLS_PASSWORD`) et la clé de signature sont volontairement séparés : un lien client signé ne permet pas de retrouver le mot de passe.
Template des campagnes Meta : `config/meta-template.json`. Sources du dashboard : `config/sources.json`.

## Suivi live client (09/12/2026)

`/live/<artiste-titre>/<token>` : page publique en lecture seule, un lien par ligne de **Campagnes** (base Clients).
- Jeton : champ « Token live » (UUID). Toute campagne a son lien, écrit dans « Lien report » :
  - formulaire d'onboarding → dès la création de la campagne ;
  - campagne saisie à la main dans Airtable → sous 10 min, par le cron Vercel `/api/cron-live-links` (vercel.json → crons) ;
  - ou tout de suite depuis `/internal-tools/live`.
  Avant le lancement Meta, la page affiche « Programmée ». Vider « Token live » coupe le lien ; un nouveau est recréé au passage suivant du cron. Sécurité du cron : définir `CRON_SECRET` dans Vercel (recommandé). Vider le champ coupe le lien (cache CDN 5 min).
- Campagnes Meta suivies : toutes celles de « IDs campagnes Meta », sur le compte de « Compte Meta ». Ajouter la SCALE dans Airtable l'ajoute au lien existant.
- Statut affiché : statut configuré des campagnes Meta, jamais l'état du compte pub (compte restreint + campagne ACTIVE = « Live » ; campagne en pause = « Inactive / Désactivée »).
- Budget : barre « dépensé sur » alimentée UNIQUEMENT par le champ « Budget Meta » (budget pub hors honoraires 129), et seulement si la devise Airtable = devise du compte. Jamais le « Budget demandé », qui peut inclure les honoraires. Vide = pas de barre.
- Plusieurs comptes : une campagne relancée sur un nouveau compte (ex. Montemarco, #2 → #3) garde ses anciens IDs dans « IDs campagnes Meta » ; la dépense des deux comptes est additionnée (même devise seulement). Un ancien compte illisible est ignoré.
- Streams : base « 129 - Reporting », table Songs, rattachée par les IDs de campagne (Tracks → campaign_id_explore / campaign_id_scale). Il faut `spotify_id` rempli sur le titre et un token Airtable qui lit cette base : `AIRTABLE_REPORTING_TOKEN`, ou ajouter la base au PAT de `AIRTABLE_TOKEN`. Sans ça, la page s'affiche sans le bloc streams.
- Données : Meta en direct (6 à 8 appels par rafraîchissement, cache CDN 5 min par lien) ; streams J-2 (relevé Make du matin).
- Jamais montré : état du compte pub, créas coupées, structure des ad sets.

## Compte pub 129 (08/12/2026)

Les campagnes clients 129 tournent sur **« 129 Agency #3 » (act_1079499741779589)**, créé dans le portefeuille ERA (214989970884932) et partagé avec le portefeuille 129 (2931318437227206). Pixel inchangé : 2629940044189850 (Fanlinkhub, préfixe de slug `129`).
Comptes désactivés par Meta, à ne plus référencer : « 129 Agency Ad Account » (1438949328152890, 24/11/2026) et « 129 Agency #2 » (1888457492341026).

Changer de compte pub 129 = modifier les trois fichiers ci-dessous **et** la fiche « 129 » de la table Ad accounts (base Clients, Airtable), que lisent l'onboarding et le Fanlink Generator :
- `config/sources.json` (Ads Dashboard, rapports clients)
- `config/on-air.json` (section On air de la home)
- `config/meta-template.json` (`exclude_converters` : audience « déjà convertis » par titre créée au lancement et exclue de l'Explore ; création des campagnes en pause)

Le System User du token Vercel doit avoir le compte assigné dans le Business Manager ERA, sinon `/api/health` renvoie une erreur Meta 200/272 sur la source 129.

### Page live : règles d'affichage (09/12/2026)

- **Redirections DSP** = résultats Meta (Website content views) : personnes envoyées de la pub vers le titre sur leur plateforme. Coût par redirection = dépense ÷ redirections.
- **Créas gagnantes** : classées par *redirections gagnées* = redirections − dépense × (redirections ÷ dépense de la campagne), amorti par dépense ÷ (dépense + 50). Seules les créas au-dessus de la moyenne, ≥ 10 de dépense, et actives tant que la campagne tourne. Aucun nom de pub côté client (noms internes ou de fichiers), ni dans la page ni dans le JSON.
- **Phases** : Explore / Scale déduits du nom des campagnes Meta ; le Scale est aussi déclenché par le statut Airtable « Live — Scale » (rallonge sur la même campagne : décision manuelle et financière). Journal et graphique séparés par phase quand il y a deux campagnes ; sinon une note « Phase en cours ». Bloc « Notre process » (5 étapes du site, étape en cours en bleu, Scale « sur rallonge »).
- **Langue** : anglais par défaut ; FR via le bouton (mémorisé) ou `?lang=fr`.
- **Pays** : drapeaux auto-hébergés (`img/flags`, flag-icons, MIT) et pastille de coût face à la moyenne (±5 %).
- Boutons ⓘ : ouvrent la méthodologie à la section ou à la définition concernée.
