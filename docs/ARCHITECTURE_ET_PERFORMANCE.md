# NewsFoundry — architecture, API et performance

**Application déployée** [NewsFoundry en production](https://opc-14-newsfoundry.vercel.app/).

## Documentation technique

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

## Améliorations de performances

### Recherche et architecture des agents

Le chat classe implicitement les demandes par action. Il répond directement, exploite la sélection existante ou appelle l’outil de recherche. Il ne classe pas les articles par sujet avec une taxonomie dédiée. L’agent de revue intervient ensuite sur le catalogue du chat. Il sélectionne des identifiants de sources, puis le serveur rattache les dates et les liens d’origine. Ce contrôle protège la provenance des références de la revue. Les citations du chat sont produites en texte libre et leur correspondance avec le catalogue reste à vérifier côté serveur.

**Trois tours avec les fournisseurs réels, le 18 décembre 2026.** Les mesures vont de l’entrée de la fonction de génération du chat à sa réponse complète. Le chat démarre vide.

| Demande | Exécution observée | Temps |
|---|---|---:|
| Salutation sans demande d’actualité | 1 appel modèle et chargement initial de 8 articles. Aucun outil de recherche ciblée. Cette sélection n’était pas utile à la salutation. | 2,22 s |
| Actualités françaises sur les pompes à chaleur | 2 appels modèle et 1 recherche ciblée. Sur 5 résultats, la réponse a retenu un article directement pertinent. Sa date et son lien correspondent à la source. | 4,77 s |
| Recherche d’un terme fictif | 2 appels modèle et 1 recherche avec 0 résultat. Le chat signale l’absence de résultat et propose d’élargir. | 7,23 s |

Le deuxième appel modèle reprend les résultats de l’outil pour produire la réponse. Sur ces deux tours, le fournisseur d’articles a répondu en 0,42 s et 0,53 s. Le temps restant comprend l’inférence, l’orchestration et les échanges réseau. Ces trois observations vérifient les branches attendues, avec un coût visible pour le premier tour et pour les recherches vides.

**Qualité de la recherche.** La référence est la requête utilisée par l’application, en français avec sources françaises, sur 7 jours et jusqu’à 5 résultats triés par date décroissante. La pertinence ci-dessous est jugée manuellement sur les titres. Un titre indirectement lié peut contenir un passage utile et l’exhaustivité n’a pas été mesurée. Chaque ligne compare une requête à une variante.

| Requête | Référence | Variante | Observation |
|---|---|---|---|
| Pompes à chaleur | 1 titre directement pertinent sur 5 | Recherche dans les titres, 2 sur 2 | Meilleure précision observée, avec moins de résultats et une sélection plus ancienne. |
| Transition énergétique | 2 titres directement pertinents sur 5 | Recherche dans les titres, 5 sur 5 | Le sujet est central dans les cinq titres remontés. |
| Agrivoltaïsme Normandie | 0 sur 1 | Fenêtre de 30 jours, 0 sur 5 | Élargir la période seule augmente le nombre de résultats et le bruit. |
| Hydroélectricité Suisse | Aucun résultat | Retrait du filtre de pays, toujours 0 | L’Office fédéral suisse de l’énergie publiait pourtant le 14 décembre un point pertinent sur la force hydraulique. |
| Terme fictif | Aucun résultat | — | Le cas vide fonctionne. |

Le filtrage par titre et la syntaxe des mots-clés sont disponibles chez le fournisseur actuel. Le communiqué suisse illustre la couverture qu’une source institutionnelle ciblée pourrait ajouter. [WorldNewsAPI, Search News](https://worldnewsapi.com/docs/search-news/) · [Office fédéral de l’énergie suisse, communiqué du 14 décembre 2026](https://www.bfe.admin.ch/fr/newnsb/MBHlwJkqIjx3)

**Choix proposé.** Garder les deux agents et un seul outil de recherche côté modèle. Charger la sélection au premier besoin d’actualité. Faire porter à l’outil les mots-clés, la période, la langue et le pays lorsque la demande le précise. Pour un sujet précis, privilégier les titres, puis autoriser au plus une relance par synonymes ou recherche dans le corps si les résultats sont insuffisants. Par exemple, essayer « force hydraulique » pour « hydroélectricité ». Si des lacunes géographiques persistent, tester une source institutionnelle par thème ou pays derrière le même outil. En revue, distinguer un communiqué d’un article de presse et conserver titre, date, lien et provenance. La revue continue à travailler sur les sources réunies dans le chat, ce qui conserve les choix éditoriaux et évite un nouvel appel de recherche à la génération.

Pour comparer ces options, rejouer au moins 20 demandes annotées, couvrant salutations, actualité générale, sujets précis, zones étrangères, absence de résultat et panne. Relever les sources pertinentes parmi les 5 premières, les résultats vides à tort, la diversité des éditeurs, le nombre d’appels, le temps total et les liens vérifiés. Suivre séparément la part de résultats pertinents parmi les articles effectivement retournés et le nombre moyen de résultats pertinents, pour détecter les variantes qui gagnent en précision en réduisant trop la couverture.

### Benchmark du chat et des revues

**Protocole des revues.** Le 18 décembre 2026, 12 appels à la route FastAPI de création d’une revue ont été mesurés en local avec Python 3.13.5, SQLite en mémoire et le modèle réel `openai/gpt-6-luna` via OpenRouter. Trois répétitions par scénario, dans un ordre alterné. Les discussions et articles sont fictifs. L’agent reçoit le même sujet et les mêmes choix éditoriaux. Le temps inclut la génération via le fournisseur, le contrôle des sources et la sauvegarde. Les temps de navigation entre Vercel et Railway nécessitent une mesure en production.

| Scénario | Échanges / sources envoyées | Temps moyen | Médiane | Min. à max. | Tokens d’entrée |
|---|---:|---:|---:|---:|---:|
| Court | 2 / 8 | 4,01 s | 4,09 s | 3,10 à 4,84 s | 1 156 |
| Moyen | 12 / 38 | 4,22 s | 3,19 s | 3,17 à 6,29 s | 5 407 |
| Long | 30 / 108 | 3,71 s | 3,93 s | 3,27 à 3,95 s | 14 548 |
| Même chat long, contexte réduit | 6 échanges récents, mémo / 16 | 3,36 s | 2,92 s | 2,76 à 4,40 s | 2 610 |

Les 12 créations ont renvoyé un statut HTTP 201 et respecté les deux sources retenues et la source exclue dans ce scénario. Sur les neuf appels de référence, **le temps moyen est de 3,98 s**, avec un maximum de 6,29 s. C’est acceptable pour une action ponctuelle avec un indicateur d’attente, sous réserve d’une validation en production. L’objectif produit proposé est une médiane sous 5 s et un p95 sous 8 s, à mesurer sur un échantillon plus large. Avec trois répétitions, la longueur ne prédit pas la durée. L’écart mesuré le plus net concerne le volume d’entrée, multiplié par 12,6 du chat court au long.

Dans le chat, le modèle reçoit aussi l’historique PydanticAI, avec les anciens retours de recherche. Le benchmark local antérieur à fournisseurs simulés a mesuré **31 849 puis 82 209 octets sérialisés par tour** à 10 et 30 échanges, en additionnant les deux appels modèle. Les articles répétés dans des retours d’outils peuvent alourdir cet historique avant la déduplication du catalogue de revue. Les anciens échanges peuvent aussi noyer les préférences de l'utilisateur et prendre de la place dans le contexte du modèle. La déduplication actuelle utilise l’URL exacte. Des URL de suivi ou deux articles qui couvrent le même événement peuvent encore coexister.

### Piste de performance mesurable

**Réduire le contexte transmis.** Le prototype reprend les six derniers échanges, un mémo des choix éditoriaux renseigné pour l’essai et 16 sources présélectionnées. Sur le même chat long, le prompt JSON est passé de 55 792 à 9 213 octets et les tokens d’entrée de **14 548 à 2 610 (−82 %)**. Les trois revues ont gardé les deux sources demandées et exclu la source écartée. La réduction du délai moyen de 3,71 à 3,36 s reste indicative. Le mémo a été fourni par le protocole. Son extraction et sa mise à jour par l’application restent à évaluer.

Pour le mettre en œuvre, conserver l’historique complet pour l’interface et constituer un contexte d’inférence à part. Maintenir les préférences explicites de Lina dans une synthèse courte, garder les échanges récents, puis présélectionner les sources par sujet, fraîcheur et géographie. Prioriser les sources retenues par Lina et conserver leurs identifiants. Normaliser prudemment les paramètres de suivi des URL et éviter de retenir plusieurs versions du même article. Valider sur des chats longs où une décision du début est corrigée plus tard, ainsi que sur des sources qui se ressemblent. Viser au moins 50 % de tokens d’entrée en moins et aucune perte des choix explicites sur les cas annotés.

### Affichage progressif des réponses

1. **FastAPI.** Ajouter un flux SSE à la route d’envoi authentifiée. PydanticAI fournit les événements via `run_stream_events()`. Relayer un état de recherche pendant l’outil, les fragments de la réponse finale, puis un événement de fin après validation et écriture de l’historique. En cas d’échec après l’ouverture du flux, envoyer un événement d’erreur. Conserver le contrôle de propriété et le contrôle de modification concurrente du chat.
2. **Next.js.** Le proxy transmet `response.body` et le type `text/event-stream` au lieu de lire et reconstruire le JSON. Le navigateur envoie son POST avec `fetch`, décode le flux, reconstitue les événements répartis sur plusieurs fragments réseau et ajoute le texte à la bulle au fur et à mesure. La bulle devient persistée à la confirmation de fin. Si le réseau se coupe, recharger l’état sauvegardé avant de proposer un nouvel envoi.
3. **Mesure.** Comparer le délai jusqu’au premier texte visible et le délai jusqu’au dernier fragment sur les mêmes questions, avec et sans outil, depuis l’application déployée. Un état « recherche d’articles » informe pendant l’attente avant le premier texte. Le streaming vise le délai perçu. La réduction de l’historique et du nombre d’appels vise le délai total et le volume de données transmis. [PydanticAI, événements de streaming](https://pydantic.dev/docs/ai/core-concepts/agent/) · [FastAPI, StreamingResponse](https://fastapi.tiangolo.com/advanced/custom-response/#streamingresponse) · [Next.js, Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route)
