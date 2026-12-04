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

CRM (onboarding, 04/12/2026) : un client non reconnu ne laisse plus une campagne orpheline. `/api/onboarding-start` retrouve le Compte qui porte exactement le nom de société déclaré, sinon crée le Compte (token et slug du dashboard, ad account 129 par défaut, domaine email seulement s'il est propre à l'équipe : jamais gmail.com ni les domaines partagés des majors et distributeurs, umusic.com, warnermusic.com, believe.com…). Il rattache, complète (fiche créée à la main après le call, nom seul) ou crée le Contact, avance son Statut pipe à « 3. Onboarding reçu », et ajoute l'artiste principal aux Artistes suivis avec le titre en amorce Spotify. Code : `api/_crm.js`. Un échec d'écriture CRM ne bloque jamais le client : la campagne passe, marquée « à vérifier ».

Drive (onboarding) : un dossier par campagne, à plat dans le dossier racine (« Ad Campaigns Assets »), nommé « AAAA-MM-JJ - Artiste - Titre » (date de Paris). Tous les fichiers y vont ensemble, sans dossier client ni sous-dossiers ; la cover est préfixée `ARTWORK -`.

Vidéos des ads (étape 3, 25/11/2026) : le client choisit entre « Send us videos » (dark posts : au moins une vidéo déposée, un lien peut la compléter, pas la remplacer) et « Use posts from the artist's Instagram » (au moins un lien de post ou Reel, 10 max, vidéos facultatives). Écrit dans Campagnes → `Créas` et `Posts Instagram à diffuser` (liens normalisés, un par ligne), repris dans le mail « New submission » et le Fanlink Generator. Le client est prévenu qu'un post dont la musique vient de la bibliothèque Instagram (même le titre de l'artiste) ne peut pas tourner en ads : il faut le son « Original audio ».

Vidéos déposées : 50 secondes max (pas de clips complets), durée lue dans le navigateur à l'ajout. Durée illisible (ProRes, codec non pris en charge) : acceptée jusqu'à 1 Go, refusée au-delà.

Variables d'environnement : voir `.env.example`. Aucun secret dans le repo.
Le mot de passe d'accès (`TOOLS_PASSWORD`) et la clé de signature sont volontairement séparés : un lien client signé ne permet pas de retrouver le mot de passe.
Template des campagnes Meta : `config/meta-template.json`. Sources du dashboard : `config/sources.json`.
