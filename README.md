# NewsFoundry

Application de revue de presse assistée par IA, réalisée à partir du [starter officiel OpenClassrooms](https://github.com/OpenClassrooms-Student-Center/P14DevIA).

L’application permet de se connecter, d’explorer l’actualité dans un chat et de générer une revue avec des sources datées et cliquables. Le parcours complet fonctionne en local. Au dernier contrôle, la version publique servait l’authentification.

## Stack

| Brique | Technologie |
|---|---|
| Frontend | Next.js 16.4.4, React 19.3, TypeScript, Tailwind CSS |
| Backend | Python 3.13.5, FastAPI, SQLModel |
| Données | PostgreSQL 17 |
| Intelligence artificielle | PydanticAI et OpenRouter, agents de chat et de revue |
| Actualités | WorldNewsAPI |
| Gestion des dépendances | npm et uv, fichiers de verrouillage inclus |

## Prérequis

- **Node.js 24.11.1**, version utilisée pour les vérifications. Le frontend utilise Node 24 en local et sur Vercel.
- **uv**, avec Python **3.13.5** disponible ou installable par uv.
- **Windows / PowerShell** pour les commandes automatiques ci-dessous. Un démarrage manuel est décrit plus bas pour les autres systèmes.
- Docker est **optionnel en local** : le projet fournit aussi PostgreSQL 17 via une dépendance npm.

## Installation sur Windows

```powershell
git clone https://github.com/Jojostimabl/OpC_14_NewsFoundry.git
cd OpC_14_NewsFoundry

# Dépendances et caches conservés dans ce dossier.
npm ci --cache .npm-cache
npm --prefix frontend ci --cache .npm-cache

$env:UV_CACHE_DIR = "$PWD/.uv-cache"
Push-Location backend
uv sync --locked --no-dev
Pop-Location

# Créer les configurations privées et un secret JWT aléatoire.
# Les fichiers déjà présents sont conservés.
& ./backend/.venv/Scripts/python.exe ./scripts/setup-env.py
```

Les commandes créent `backend/.env` et `frontend/.env.local` à partir des exemples. Ces fichiers sont ignorés par Git. Le secret JWT est généré localement et n’est pas affiché.

Pour utiliser le chat et les revues en mode API, configurez le modèle LLM, OpenRouter et WorldNewsAPI dans l’environnement backend. Le mode de démonstration du chat fonctionne sans ces clés.

## Démarrer et arrêter

Depuis la racine du projet :

```powershell
./scripts/dev.ps1 Start
./scripts/dev.ps1 Status
./scripts/dev.ps1 Stop
```

`Start` lance les trois services en arrière-plan. Les journaux sont dans `.logs/`. `Stop` arrête les processus de cette session et ferme proprement PostgreSQL, en conservant les données.

| Service | Adresse |
|---|---|
| Application | http://127.0.0.1:3014 |
| Documentation de l’API | http://127.0.0.1:8014/docs |
| Santé de l’API et connexion DB | http://127.0.0.1:8014/health |
| Vérification frontend → API → DB | http://127.0.0.1:3014/api/health |
| PostgreSQL | `127.0.0.1:55414`, base `newsfoundry` |

La création des tables et du compte de démonstration `test@test.com` / `test` est idempotente. Son mot de passe est haché avec bcrypt.

## Lancement manuel

Après installation et création des fichiers d’environnement, ouvrir trois terminaux.

**1. PostgreSQL**, depuis la racine :

```powershell
npm run db:local
```

**2. Backend** :

```powershell
cd backend
uv run --locked --no-dev uvicorn src.main:app --host 127.0.0.1 --port 8014 --reload --reload-dir src
```

**3. Frontend** :

```powershell
cd frontend
npm run dev
```

Sur Linux/macOS, les mêmes commandes manuelles s’appliquent ; après `uv sync --locked --no-dev` dans `backend`, créer les configurations avec `backend/.venv/bin/python scripts/setup-env.py` depuis la racine. Les commandes `scripts/dev.ps1` restent destinées à Windows.

## Alternative PostgreSQL avec Docker

```powershell
docker compose up -d --wait
docker compose down
```

Le service écoute sur le même port **55414** : choisir le mode npm ou Docker et ne pas les lancer simultanément. Le mode npm conserve ses données dans `.local-postgres/` ; Docker utilise un volume distinct. Le passage d’un mode à l’autre ne transfère pas les données. Les identifiants des exemples sont destinés au développement local.

## Variables d’environnement

| Fichier | Variable | Usage |
|---|---|---|
| `backend/.env` | `DATABASE_URL` | Connexion PostgreSQL |
| | `CORS_ORIGINS` | Origines du frontend autorisées, séparées par des virgules |
| | `JWT_SECRET` | Clé privée de signature JWT, au moins 32 caractères |
| | `JWT_ACCESS_TOKEN_MINUTES` | Durée de session en minutes, 30 par défaut |
| | `LLM_MODEL` | Identifiant du modèle OpenRouter utilisé pour le chat et les revues |
| | `OPENROUTER_API_KEY` | Clé OpenRouter pour les fonctionnalités IA |
| | `WORLD_NEWS_API_KEY` | Clé WorldNewsAPI pour la collecte et la recherche d’articles |
| `frontend/.env.local` | `NEXT_PUBLIC_API_URL` | URL publique du backend, sans secret |
| | `NEXT_PUBLIC_CHAT_MODE` | `api` pour le parcours réel, `demo` pour les discussions simulées |

Les exemples sont publiés ; les valeurs privées, bases de données, caches et dépendances installées restent locales.

## Authentification

Ouvrir l’application puis se connecter avec **`test@test.com` / `test`**. Aucune inscription n’est proposée. Un rechargement conserve la session ; **Se déconnecter** efface le token du navigateur, y compris dans les autres onglets.

- `POST /login` : corps JSON `{"email":"test@test.com","password":"test"}`. Réponse : `access_token`, `token_type`, `expires_in`, `expires_at` et `user`.
- `GET /me` : exige `Authorization: Bearer <token>` ; renvoie uniquement l’identifiant et l’e-mail.
- Les réponses privées ne sont pas mises en cache. Identifiants incorrects ou token absent, falsifié ou expiré : HTTP 401. Données invalides : 422. Service indisponible : 503.
- Les routes Next.js `/api/auth/login` et `/api/auth/me` transmettent les appels au backend. Le navigateur reste sur l’origine du frontend ; cela permet aussi la connexion dans les aperçus Vercel.

Conformément à la consigne pédagogique, seul le JWT est conservé dans le local storage, sous `newsfoundry.access_token` ; aucun mot de passe n’y est enregistré. Le navigateur surveille son expiration et l’API valide sa signature HS256, son émetteur, son destinataire, son expiration et l’existence de l’utilisateur. Le décodage côté navigateur sert uniquement à l’expérience utilisateur. La déconnexion supprime la copie locale : le token reste techniquement valide jusqu’à son expiration, sans mécanisme de révocation à cette étape. Le local storage reste accessible au JavaScript de la page ; une application hors de ce cadre pourrait préférer une session en cookie HttpOnly.

Les routes privées utilisent `CurrentUser` et filtrent les chats et les revues sur l’utilisateur authentifié.

## Structure

```text
backend/
  src/                  API, configuration et accès à la base
  pyproject.toml        Dépendances Python
  uv.lock               Versions Python verrouillées
  Dockerfile            Image du backend
frontend/
  src/app/              Écrans Next.js, proxy API et santé
  src/components/       Chat, formulaire et liste des revues
  src/lib/              Appels API et contrats frontend
  package.json          Dépendances frontend
  package-lock.json     Versions Node verrouillées
scripts/
  setup-env.py          Création des configurations privées
  local-postgres.mjs    PostgreSQL local
  dev.ps1               Démarrage, état et arrêt sous Windows
compose.yaml            Alternative PostgreSQL avec Docker
package.json            Outils locaux et commandes racine
```

## Compilation et préparation du déploiement

Frontend, depuis `frontend/` :

```powershell
npm run build
```

Backend, depuis la racine :

```powershell
docker build -t newsfoundry-backend ./backend
```

Le contexte Docker est **backend/**. L’image respecte la variable `PORT` de l’hébergeur, avec 8000 par défaut. La construction locale nécessite un moteur Docker actif.

Le frontend est relié au projet Vercel `opc-14-newsfoundry`, avec `frontend/` comme dossier racine, Node 24, `npm ci` et `npm run build`. Chaque push sur `main` déclenche un déploiement de production ; les autres branches et pull requests produisent des aperçus.

Le backend est déployé sur Railway depuis `backend/` avec le Dockerfile, un contrôle de disponibilité `/health` et des redémarrages sur échec. Le service pointe vers `main` et surveille `/backend/**`. L’autodéploiement backend nécessite d’autoriser l’application GitHub Railway sur ce dépôt puis d’activer le déclencheur `main` ; cette autorisation reste à finaliser. Le backend actuel a été déployé manuellement depuis le dépôt public. La base PostgreSQL de production (version 18) utilise un volume persistant et le réseau privé Railway ; elle est distincte de PostgreSQL 17 en local.

| Service de production | Adresse |
|---|---|
| Frontend Vercel | https://opc-14-newsfoundry.vercel.app |
| API Railway | https://backend-production-d63f.up.railway.app |
| Documentation API | https://backend-production-d63f.up.railway.app/docs |
| Vérification frontend → API → DB | https://opc-14-newsfoundry.vercel.app/api/health |

`NEXT_PUBLIC_API_URL` est configurée dans Vercel pour la production et les aperçus. Cette URL est publique ; les secrets et la référence `DATABASE_URL` vers PostgreSQL restent sur Railway. `CORS_ORIGINS` autorise les domaines de production Vercel. Pour appeler directement l’API depuis le navigateur sur une URL d’aperçu supplémentaire, ajouter son origine exacte à cette liste. Toute modification d’une variable Vercel nécessite un nouveau déploiement pour être appliquée.

## Dépannage rapide

- **Port occupé :** exécuter `./scripts/dev.ps1 Status` et arrêter la session existante avant de relancer `Start`.
- **API indisponible :** vérifier `.logs/backend.stderr.log` et le démarrage de PostgreSQL.
- **Erreur de base :** contrôler `DATABASE_URL`, le mode PostgreSQL choisi et le port 55414.
- **Dépendances absentes :** reprendre les commandes d’installation avec les fichiers de verrouillage.
- **Docker indisponible :** utiliser le mode local `npm run db:local`.

Les fichiers d’étude et les supports de formation restent locaux.

## Intégration continue

Le [workflow CI](.github/workflows/ci.yml) s’exécute sur les pull requests vers `main` et à chaque push sur `main`. Dans [Actions → CI](https://github.com/Jojostimabl/OpC_14_NewsFoundry/actions/workflows/ci.yml), **Run workflow** permet aussi de le lancer manuellement.

- **Backend** : Ruff et pytest. Les tests utilisent une base SQLite temporaire et simulent les services d’actualités et d’IA.
- **Frontend** : installation avec le lockfile npm, ESLint, vérification TypeScript et build Next.js.

## Frontend de discussions

Après connexion, créer une discussion, envoyer des messages et reprendre un historique depuis la barre latérale. Le mode de démonstration simule les réponses localement. Les discussions sont conservées dans `sessionStorage`, par utilisateur, pendant la vie de l’onglet ; elles survivent au rechargement mais ne sont pas enregistrées en base.

`NEXT_PUBLIC_CHAT_MODE=demo` active cette simulation. Pour activer les discussions réelles et la génération de revues, définissez `NEXT_PUBLIC_CHAT_MODE=api` dans `frontend/.env.local` et redémarrez Next.js (reconstruisez pour la production). Le frontend transmet le JWT au backend via son relais `/api/chats`.

Après un échange dans une discussion, **Générer une revue de presse** ouvre le formulaire de sujet. Les revues enregistrées sont consultables depuis l’onglet **Revue de presse**, où elles peuvent être copiées avec leurs liens et leurs dates de publication.

## API et sources

L’architecture, les contrats API, les prompts et les mesures de performance sont détaillés dans la [documentation technique](docs/ARCHITECTURE_ET_PERFORMANCE.md).

Le chat conserve le fil de la discussion et la sélection d’actualités chargée au premier échange. L’agent peut lancer une recherche WorldNewsAPI complémentaire si le contexte le demande. L’agent de revue utilise le sujet, les messages et un catalogue de sources validées. Le backend associe chaque référence au titre, à la date et au lien réellement présents dans le catalogue avant de sauvegarder la revue.

| Route FastAPI | Rôle |
|---|---|
| `GET /chats` et `POST /chats` | Lister et créer les discussions du compte |
| `GET /chats/{id}` | Relire une discussion |
| `POST /chats/{id}/messages` | Envoyer un message et obtenir une réponse |
| `POST /chats/{id}/reviews` | Générer une revue. Envoyer le sujet dans le champ `content` |
| `GET /reviews` | Relire les revues enregistrées du compte |

En cas d’erreur, `401` indique une session invalide, `404` une discussion inaccessible, `409` un état de discussion incompatible avec l’action, `422` une requête invalide, `502` un échec de génération pris en charge et `503` une indisponibilité de service. Les contrats sont visibles dans Swagger.
