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
| `/client-report?…&sig=…` | Rapport client en lecture seule | Lien signé |
| `/api/*` | Fonctions serveur | Mot de passe, jeton client ou jeton d'upload signé |

Mail « New submission » : à chaque formulaire d'onboarding clôturé, `/api/onboarding-finish` envoie à Antoine et Sacha (`NOTIFY_EMAILS`) un récap complet relu dans Airtable (client, track, campagne, fichiers, notes, liens Airtable / Drive / generator). Transport : l'application Apps Script de `tools/google-apps-script/` (MailApp). Un échec est noté dans la Campagne, jamais montré au client.

Drive (onboarding) : un dossier par campagne, à plat dans le dossier racine (« Ad Campaigns Assets »), nommé « AAAA-MM-JJ - Artiste - Titre » (date de Paris). Tous les fichiers y vont ensemble, sans dossier client ni sous-dossiers ; la cover est préfixée `ARTWORK -`.

Vidéos des ads (étape 3, 25/11/2026) : le client choisit entre « Send us videos » (dark posts : au moins une vidéo déposée, un lien peut la compléter, pas la remplacer) et « Use posts from the artist's Instagram » (au moins un lien de post ou Reel, 10 max, vidéos facultatives). Écrit dans Campagnes → `Créas` et `Posts Instagram à diffuser` (liens normalisés, un par ligne), repris dans le mail « New submission » et le Fanlink Generator. Le client est prévenu qu'un post dont la musique vient de la bibliothèque Instagram (même le titre de l'artiste) ne peut pas tourner en ads : il faut le son « Original audio ».

Vidéos déposées : 50 secondes max (pas de clips complets), durée lue dans le navigateur à l'ajout. Durée illisible (ProRes, codec non pris en charge) : acceptée jusqu'à 1 Go, refusée au-delà.

Variables d'environnement : voir `.env.example`. Aucun secret dans le repo.
Le mot de passe d'accès (`TOOLS_PASSWORD`) et la clé de signature sont volontairement séparés : un lien client signé ne permet pas de retrouver le mot de passe.
Template des campagnes Meta : `config/meta-template.json`. Sources du dashboard : `config/sources.json`.

## Compte pub 129 (08/12/2026)

Les campagnes clients 129 tournent sur **« 129 Agency #3 » (act_1079499741779589)**, créé dans le portefeuille ERA (214989970884932) et partagé avec le portefeuille 129 (2931318437227206). Pixel inchangé : 2629940044189850 (Fanlinkhub, préfixe de slug `129`).
Comptes désactivés par Meta, à ne plus référencer : « 129 Agency Ad Account » (1438949328152890, 24/11/2026) et « 129 Agency #2 » (1888457492341026).

Changer de compte pub 129 = modifier les trois fichiers ci-dessous **et** la fiche « 129 » de la table Ad accounts (base Clients, Airtable), que lisent l'onboarding et le Fanlink Generator :
- `config/sources.json` (Ads Dashboard, rapports clients)
- `config/on-air.json` (section On air de la home)
- `config/meta-template.json` (`exclude_custom_audiences`, création des campagnes en pause)

Le System User du token Vercel doit avoir le compte assigné dans le Business Manager ERA, sinon `/api/health` renvoie une erreur Meta 200/272 sur la source 129.
