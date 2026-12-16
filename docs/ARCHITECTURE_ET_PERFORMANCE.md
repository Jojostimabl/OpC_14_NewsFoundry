# NewsFoundry — architecture, API et performance

Projet OpenClassrooms, option B. Mise à jour du 15 décembre 2026. Ce document s’appuie sur les fonctionnalités présentes dans le code local. Le [README](../README.md) contient les commandes d’installation, les variables d’environnement et les adresses de déploiement.

## Étape 9 — Documentation technique

### Architecture et structure

```text
Navigateur → Next.js → relais /api/auth et /api/chats → FastAPI
                                                         ├─ SQLModel → PostgreSQL
                                                         └─ PydanticAI → OpenRouter
                                                              └─ outil du chat → WorldNewsAPI
```

| Emplacement | Responsabilité |
|---|---|
| `frontend/src/app` | Écrans Next.js, routes de relais et contrôle de santé. Le navigateur appelle sa propre origine et le relais transmet le JWT à FastAPI. |
| `frontend/src/components` | Authentification, discussions, formulaire et liste des revues. Le chat et la revue partagent le rendu Markdown. |
| `frontend/src/lib` | Contrats TypeScript, requêtes au relais, gestion des erreurs HTTP et mode démo du chat. |
| `backend/src/main.py`, `auth.py`, `chats.py`, `review_routes.py` | Cycle de vie FastAPI, authentification, actions sur les discussions et consultation des revues du propriétaire. |
| `backend/src/news.py`, `llm.py`, `reviews.py` | Accès aux actualités, agents, catalogue et validation des structures de revue. |
| `backend/src/models.py`, `database.py` | Modèles SQLModel, sessions de base de données et création des tables et du compte démo au démarrage. |
| `docs` | Documentation technique et mesures de performance. |
| `scripts`, `compose.yaml` | Démarrage local et choix entre PostgreSQL fourni avec npm ou Docker. |

### Choix techniques et compromis

- **Next.js et FastAPI.** Next.js gère l’interface et le relais HTTP de même origine. FastAPI expose les opérations métier et leur schéma dans Swagger. Les clés des fournisseurs sont lues par le backend.
- **SQLModel et PostgreSQL.** Les relations utilisateur → chat → revue permettent le filtrage par propriétaire. Les messages visibles, l’historique PydanticAI et le contexte d’actualité sont conservés dans le chat. Les articles d’une revue sont conservés dans un instantané JSON pour retrouver le titre, la date et l’URL utilisés lors de sa création. Le stockage JSON facilite la restitution du document, au prix d’un accès moins direct à des recherches SQL par article.
- **JWT et bcrypt.** Bcrypt sert à vérifier le mot de passe haché. La consigne demande le stockage du JWT dans le navigateur. FastAPI valide sa signature et son expiration, retrouve l’utilisateur puis filtre la ressource demandée. La déconnexion retire le jeton du stockage du navigateur. Les jetons déjà émis expirent selon leur durée de validité.
- **PydanticAI et OpenRouter.** Les deux agents ont chacun une instruction et un schéma de sortie adaptés. Ils partagent le modèle sélectionné par `LLM_MODEL`. Le modèle configuré doit prendre en charge les appels d’outils et la génération structurée.
- **WorldNewsAPI.** La sélection initiale et l’outil de recherche filtrent les sources françaises et les articles en français. La normalisation élimine les URL dupliquées et valide les titres, dates et liens. Les agents traitent les métadonnées et résumés des articles.
- **Vercel et Railway.** Vercel héberge Next.js et Railway héberge FastAPI et PostgreSQL, conformément à l’environnement demandé. Le contrôle du 15 décembre 2026 a confirmé l’authentification publique. Le parcours complet du chat et des revues a été vérifié en local.

### Contrat API

Les routes métier utilisent le JWT dans l’en-tête `Authorization: Bearer <token>`. Les chemins ci-dessous sont ceux de FastAPI. Le relais Next.js expose `/api/auth/login`, `/api/auth/me` et les chemins métier sous `/api/chats`. Le listing `/api/chats/reviews` relaie `GET /reviews`.

| Méthode et route | Entrée principale | Réponse |
|---|---|---|
| `GET /` | Aucune | `200`, informations sur le service. |
| `GET /health` | Aucune | `200`, disponibilité API et connexion DB. |
| `POST /login` | `email`, `password` | `200`, jeton, durée de validité et utilisateur. |
| `GET /me` | JWT | `200`, identifiant et e-mail. |
| `POST /chats` | `title`, 1 à 100 caractères | `201`, discussion vide. |
| `GET /chats` | JWT | `200`, résumés des discussions du compte. |
| `GET /chats/{id}` | ID de discussion | `200`, discussion et messages visibles. |
| `POST /chats/{id}/messages` | `content`, 1 à 10 000 caractères | `200`, discussion mise à jour avec le message et la réponse. |
| `POST /chats/{id}/reviews` | `content`, sujet de 1 à 160 caractères | `201`, revue enregistrée avec ID, sujet, titre, synthèse et articles enrichis. |
| `GET /reviews` | JWT | `200`, revues du compte triées de la plus récente à la plus ancienne. |

| Statut | Situation et traitement |
|---|---|
| `401` | Identifiants rejetés, jeton absent ou invalide. Le frontend revient à la connexion lorsque la session expire. |
| `404` | Discussion absente ou appartenant à un autre compte. Le relais utilise aussi ce statut pour un chemin non reconnu. |
| `409` | Un autre envoi a modifié la discussion ou le catalogue d’une revue est vide. En cas de catalogue vide, la modale affiche la consigne de chercher des articles. |
| `422` | Corps ou champ invalide, par exemple un sujet vide, trop long ou un ID mal formé. |
| `502` | Échec de génération pris en charge par l’agent ou référence produite hors du catalogue. Le serveur refuse l’enregistrement d’une revue portant une référence inconnue. |
| `503` | Configuration du modèle absente, indisponibilité SQL ou erreur du relais vers l’API, par exemple un délai réseau dépassé. |

Une erreur FastAPI expose un champ `detail`. Les échecs WorldNewsAPI sont traités à part dans le chat. Un résultat vide et une indisponibilité ont des statuts distincts dans le contexte, afin que le modèle puisse expliquer la situation. Le frontend montre un état de chargement lors des appels lents. La modale conserve le sujet après une erreur pour faciliter la relance.

### Construction et justification des prompts

| Élément | Données transmises et effet recherché |
|---|---|
| Agent de chat | Les instructions demandent une réponse en français, des dates et des liens et limitent les affirmations d’actualité aux sources du chat. Les articles sont présentés comme des données externes. Le premier échange utilise jusqu’à huit titres et résumés issus de `top-news`. La sélection datée et le prompt système sont persistés pour garder un cadre stable dans la discussion. |
| Outil `search_articles` | L’agent peut demander des mots-clés et une période si la sélection initiale ne suffit pas. Le backend valide de 3 à 100 caractères et de 1 à 30 jours, autorise un appel WorldNewsAPI par message et retourne jusqu’à cinq articles. Les états vide, indisponible et invalide aident l’agent à expliquer le résultat. |
| Agent de revue | La demande JSON sépare le sujet, les messages et le catalogue de sources. Les messages transmettent les choix éditoriaux exprimés dans la discussion. Les identifiants `S1`, `S2` et suivants donnent au modèle un moyen de sélectionner les sources. |
| Validation côté serveur | `ReviewDraft` impose un titre, une synthèse et une sélection de 1 à 8 entrées. Le backend vérifie ensuite chaque identifiant et reprend le titre, la date et l’URL dans le catalogue. Le résumé rédigé par l’agent reste associé à cette source. |

### Vérifications et exploitation

- La suite de validation locale compte 31 tests. Elle couvre notamment l’authentification, les droits sur les chats et les revues et les références d’articles. Les fixtures simulent les fournisseurs.
- Le parcours Chrome a validé en local la connexion, la création d’un chat, la génération d’une revue, la copie et la relecture.
- Pour une génération réelle, configurer `LLM_MODEL`, `OPENROUTER_API_KEY` et `WORLD_NEWS_API_KEY` dans le backend et sélectionner `NEXT_PUBLIC_CHAT_MODE=api` côté frontend. La documentation Swagger locale est à l’adresse `http://127.0.0.1:8014/docs`.

## Étape 10 — Mesures et améliorations

### Piste de performance mesurable

**Optimisation appliquée.** Le fond de la connexion est servi en WebP sans perte. La ressource d’origine exportée de Figma portait l’extension PNG et contenait en réalité du JPEG. Les deux fichiers ont une définition de 4 096 × 2 341.

| Mesure | Original Figma | WebP servi |
|---|---:|---:|
| Taille du fichier | 436 098 octets | 27 782 octets |
| Objectif fixé avant l’essai | 218 049 octets maximum | Atteint |
| Gain de transfert par chargement de la ressource | — | 408 316 octets, soit 93,6 % |

L’empreinte RGBA issue de FFmpeg est identique. Un rendu Chrome du fond avec le cadrage `cover` et l’opacité `0,2` donne un écart maximal de 1 sur 255. Cet écart concerne 16 pixels à 1 440 × 992 et 6 pixels à 375 × 812. La feuille de style conserve le cadrage d’origine.

Le WebP servi par l’application est accessible dans le dépôt. La conversion de l’original a utilisé FFmpeg et `libwebp` avec `-lossless 1 -compression_level 6 -quality 100`. Le contrôle utilise `ffmpeg -i <image> -pix_fmt rgba -f hash -hash sha256 -` sur chaque fichier. [Ressource WebP](../frontend/public/newsfoundry/grid.webp)

### Benchmark du chat et des revues

**Protocole.** FastAPI et les agents PydanticAI du projet tournent sous Windows avec Python 3.13.5, SQLite en mémoire et des fournisseurs simulés. Pour chaque longueur d’historique, le script chauffe le parcours une fois puis mesure 20 envois et 20 générations de revue. Chaque échantillon part d’un chat distinct, préparé hors chronométrage. La discussion courte charge la sélection initiale. Les discussions moyenne et longue traitent la même demande de recherche sur un chat qui possède déjà une sélection. Le p95 correspond au 19ᵉ résultat sur 20 après tri.

> Les temps couvrent le traitement local de la requête FastAPI, la persistance et l’orchestration PydanticAI. Les octets de chat correspondent aux messages sérialisés par PydanticAI et sont additionnés sur les appels d’un même tour. Les octets de revue correspondent à son prompt JSON. Les latences réseau, les tokens facturés et le coût OpenRouter nécessitent une campagne séparée avec les fournisseurs réels.

| Historique avant l’envoi | Chat médiane / p95 | Revue médiane / p95 | Chat, octets médians | Revue, octets médians | Appels modèle chat / revue | Appels d’actualités par chat |
|---|---:|---:|---:|---:|---:|---|
| Court, 0 échanges | 16,20 / 19,63 ms | 17,48 / 19,17 ms | 3 816 | 2 612 | 1 / 1 | 1 `top-news` |
| Moyen, 10 échanges | 23,92 / 26,07 ms | 17,49 / 33,56 ms | 31 849 | 8 691 | 2 / 1 | 1 `search-news` |
| Long, 30 échanges | 32,53 / 34,86 ms | 18,75 / 20,87 ms | 82 209 | 18 111 | 2 / 1 | 1 `search-news` |

Les 120 requêtes mesurées ont renvoyé le statut attendu. Pour chaque revue, le test retrouve les deux URL attendues dans le catalogue. Les cas moyen et long font le même nombre d’appels, tandis que le volume de messages et le prompt de revue augmentent avec l’historique.

Pour reproduire le scénario, préparer un chat avec 0, 10 ou 30 paires de messages dans SQLite, simuler une sélection de 8 articles et une recherche de 5 résultats, puis mesurer les routes d’envoi et de création de revue avec `time.perf_counter()`. Les scénarios moyen et long appellent une fois `search_articles`. Vérifier les statuts et les deux URL attendues dans la réponse de chaque revue.

### Améliorations proposées

| Priorité | Situation observée | Mise en œuvre | Objectif de vérification |
|---|---|---|---|
| Réduire le contexte transmis | Entre 10 et 30 échanges, le volume sérialisé par tour passe de 31 849 à 82 209 octets. Le prompt de revue passe de 8 691 à 18 111 octets. | Garder les échanges récents, condenser les anciens en conservant les choix éditoriaux et garder le catalogue d’articles séparé. Rejouer les scénarios et des cas de préférences exprimées au début d’un chat. | Réduire d’au moins 30 % le volume du cas long, avec les mêmes références autorisées et sans perte des choix éditoriaux contrôlés. Relever les tokens réels lors d’un essai OpenRouter. |
| Mutualiser la sélection initiale | Les 20 nouveaux chats du scénario court chargent chacun une sélection de même pays et langue. La sélection est ensuite réutilisée dans chaque chat. | Ajouter un cache de 15 minutes pour la sélection partagée, identifié par pays et langue. Chaque chat conserve son instantané daté. Ajouter un contrôle concurrent pour un cache froid. | Sur 20 ouvertures dans la même fenêtre, passer de 20 à 2 appels fournisseur au maximum. Vérifier la fraîcheur à l’expiration et le traitement d’une panne. |
