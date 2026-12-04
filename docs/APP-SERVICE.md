# Deploying the site to the GameBase App Service

> **This is the site's earlier host, and nothing deploys to it any more.** The
> pipeline moved to a Static Web App on 2026-10-16 and its first deploy went
> through on 2026-12-03;
> [STATIC-WEB-APP.md](STATIC-WEB-APP.md#this-sites-own-static-web-app) is how
> the site is deployed now. The App Service still exists, still serves the
> last thing put on it (2.0.40), and still holds the custom domain
> `gamebase.max12charact.com` until that DNS record is moved — the three steps
> are in that section. What follows is the record of how this host worked,
> kept because the cross-organisation setup in it is still how the stub
> reaches this repository, and because the old app is not yet retired.

The site had a second home: an Azure App Service called **GameBase**, serving
the same drop at its own root. This is the hosting side only — nothing here is
about the packages, and nothing here changes how the arcade gets its copy.

[STATIC-WEB-APP.md](STATIC-WEB-APP.md) is the other host, and reading it first
costs two minutes and explains why this one existed.

## Two hosts, and why that is not a mistake

The arcade's Static Web App serves this site under `/GameBase/`, staged there by
the **games repository's** pipeline. That arrangement was forced: a Static Web
App deploy replaces the whole site, so a second pipeline aimed at that app would
take the three games down every time it ran.

A second *host* has none of that problem. This app service holds only this site,
this pipeline is the only thing that writes to it, and the two deploys cannot see
each other's files. The arcade copy stays exactly as it was.

So the site is published twice, on purpose:

| | serves | deployed by | replaced by |
|---|---|---|---|
| arcade Static Web App | `/GameBase/` | games repo, from a clone of `main` | that repo's whole-site deploy |
| **GameBase App Service** | its own root | `azure-pipelines-site.yml`, from this repo | this pipeline |

Both are built from `site-dist/`, so they cannot drift in content — only in when
they were last run.

## Why the site needs a server at all

The site is static, every byte of it. App Service is not a static host.

The app is **Linux** on **`NODE|24-lts`**, and that closes both of the usual
escape routes. There is no IIS, so the `web.config` answer — the one every
article about static content on App Service gives you — is for the Windows plan
and does nothing here. And there is no PM2 either: Microsoft removed it from the
Node images at 18, so `pm2 serve /home/site/wwwroot` is dead advice on this app
too.

What the container will run is a Node process. So [`deploy/appservice/server.mjs`](../deploy/appservice/server.mjs)
ships in the payload and is that process: zero dependencies, `node:` builtins
only, nothing to install at boot.

It is **not** `scripts/serve-site.mjs`. That one serves the repository root, so
`site/assets/skins.js` reaches `packages/arcade` by the relative path it is
written with, and it binds loopback because `.git` is inside the tree it serves.
Both are exactly wrong for a deployed site.

## The payload

```
/home/site/wwwroot/
  server.mjs        the host
  package.json      no dependencies; `start` is a fallback, see below
  site/             site-dist/, verbatim
```

The nesting is the point: the server serves `site/`, so `/server.mjs` and
`/package.json` are not addresses on the public site. Flattened together they
answer 200, and a website serving its own web server's source reads as a mistake
because it is one.

`site-dist/` itself is left alone — it is the portable drop the games repository
also stages onto the Static Web App, and a `server.mjs` riding along into that
deploy would be inert, unserved and confusing to come across. The pipeline
assembles the payload; `build-site.mjs` does not.

## One-time setup, in Morrison Hotel / Main

The app service and `gamebase-servcon` live in the **Morrison Hotel**
organisation, project **Main**. A service connection cannot be used from outside
the project that owns it, so the pipeline runs there and the source comes from
here. Four things, once:

1. **A repository in Main to hold the stub.** Any repository; the pipeline needs
   a `self` to be registered against, and a YAML pipeline's own repository has to
   be in its own organisation.

2. **An Azure Repos service connection pointing at ccllc.** Project settings →
   Service connections → New → **Azure Repos/Team Foundation Server**, token
   based, with a PAT minted in *ccllc* scoped to **Code (Read)**. Name it
   `GameBase-site-servcon` — it is a **second, different connection** from
   `gamebase-servcon`, which is the ARM one that reaches the app service, and
   the stub's `endpoint:` has to match whatever you call it.

   Connection URL `https://dev.azure.com/ccllc/`. The repository's git remote
   is the older `https://ccllc.visualstudio.com/` form and both address the same
   organisation; the `dev.azure.com` one is what the rest of this repository
   already uses for the feed and the PAT page, so prefer it for consistency.

   > **Verify fails here, and you should save anyway.** Both URL forms answer
   > it with
   >
   > ```text
   > Failed to query service connection API: 'https://dev.azure.com/ccllc/_apis/projects'.
   > Error Message: 'The task attempted to reach untrusted host:
   > spsprodeus23.vssps.visualstudio.com'
   > ```
   >
   > That is not a verdict on the PAT or on the connection. The check runs
   > server-side inside Azure DevOps, where outbound calls are restricted to an
   > allow-list, and resolving an identity in another organisation goes through
   > a regional shared-platform host that is not on it. Swapping the URL does
   > not move it, because the block is on the hop *after* the one you typed —
   > which is exactly why the message names a host nobody entered and reads like
   > a network fault.
   >
   > **The dropdown beside "Verify and save" has "Save without verification".**
   > Use it. `checkout:` does not go through that path at all: it runs on the
   > hosted agent, with ordinary outbound internet, using the credential the
   > endpoint provisions. So the pipeline is the test that means something, and
   > a green Verify would not have proved the checkout works anyway.
   >
   > If the first run *does* fail to check out, then suspect the PAT, and
   > confirm it separately rather than by reading this dialog again: it must be
   > minted in **ccllc** rather than Morrison Hotel, carry **Code (Read)**, and
   > not have expired.

   This connection is the piece with no substitute. A hand-rolled `git clone`
   presenting `$(System.AccessToken)` answers `TF401019` however many Read
   grants you add, because that token does not carry the resource-scoped
   credential Azure provisions for a declared repository. The agent's own
   `checkout:` does.

   Leave **Grant access permission to all pipelines** unchecked if you like —
   the first run then pauses once for an explicit authorisation, which is a
   click, not a failure.

3. **The stub**, committed to the repository from step 1:

```yaml
resources:
  repositories:
    - repository: gamebase          # the alias is load-bearing
      type: git
      name: Games/GameBase
      endpoint: GameBase-site-servcon      # the connection from step 2
      ref: refs/heads/main

trigger: none
pr: none

extends:
  template: azure-pipelines-site.yml@gamebase
```

   That is the whole file. Everything it does is in
   [`azure-pipelines-site.yml`](../azure-pipelines-site.yml) in this repository,
   which keeps the deploy under review beside the thing it deploys, and leaves
   the other organisation holding six lines that almost never change.

4. **Register it** — Pipelines → New → the repository from step 1 → existing
   YAML. `gamebase-servcon` needs **Website Contributor** on the app (or
   Contributor on its resource group): the deploy sets the startup command and an
   app setting, not just file contents. The first run creates the
   `GameBase-Site` environment, which is where a manual approval goes if this
   ever wants one.

## Running it

**Nothing triggers on a push.** Azure Pipelines fires CI triggers for a
`resources.repositories` entry only when that repository is in the same
organisation as the pipeline, and this one is not — a push to ccllc `main` is
invisible in Morrison Hotel. The deploy is a run somebody starts. If you want it
unattended, add a `schedules:` block with `always: true` to the stub; without
`always` it will not run, because the stub's own repository never changes.

**The site has since moved to a Static Web App** (2026-10-16; the header of
`azure-pipelines-site.yml` is now the reference). Until then the stub was never
registered, and every deploy to this App Service was the hand ceremony
JOURNAL.md records for 2.0.4, 2.0.24, 2.0.25, 2.0.30 and 2.0.40: the
template's steps run locally from a worktree at the tag — `npm ci`,
`build:npm`, `build:site`, the payload assembled as below, zipped by
`System32\tar.exe -a` (not GNU tar), checked from its own central directory —
then `az webapp deploy --type zip` without `--clean`. The 2.0.43 deploy was
prepared that way and never ran. On 2026-10-27 the stub for the Static Web
App was committed to Morrison Hotel / Main / `GameBaseSite` and registered as
the `GameBase-Site` pipeline. Its first successful run was on 2026-12-03 (run
712, publishing 2.0.46), once the two things its header names were in place:
the Azure Repos connection, whose PAT had expired in the meantime and refused
the run with `VS30063` until it was replaced, and the deployment-token
variable.

The run checks itself. After the deploy it asks the live site for its home page,
asserts the version in it is the version just built, and fetches the skin import
that `build-site.mjs` repoints — so a green run means the site answered, not just
that the upload finished.

To look at the bytes without deploying them: `npm run build:site` here, or
download the `site-appservice` artifact, which is published *before* the deploy
step so it exists even on runs where the deploy is what failed.

## Sharp edges

- **The version on the pages is whatever `main` says**, because the pipeline runs
  no `resolve-version` step. Deploying `main` documents `main`, which is the same
  policy the games repository uses. Point the stub's `ref` at a tag if the site
  should track releases rather than code.
- **`0.0.0.0`, not loopback.** The platform reaches the process from outside the
  container, so a loopback bind produces a container that starts cleanly, logs
  nothing wrong, and is failed for not answering HTTP pings.
- **No SPA fallback, deliberately.** A missing file 404s. Rewriting misses to
  `index.html` is what the arcade's `navigationFallback` does, and
  [STATIC-WEB-APP.md](STATIC-WEB-APP.md) already records the cost: on a
  multi-page site every missing asset stops being an error and becomes a silent
  copy of the home page.
- **Nothing is content-hashed.** `assets/site.js` keeps its name across every
  deploy, so the host revalidates rather than caching far-future, and pays for it
  with an ETag. Do not "optimise" that into a long `max-age` without hashing the
  filenames first.
- **`npm ci` needs no feed credential**, and that is worth not breaking. `.npmrc`
  redirects the `@ccllc` scope at ccllc's Azure Artifacts feed, which Morrison
  Hotel's build service cannot reach — but those four packages are workspaces
  here, so the lockfile resolves them to links on disk. Give this repository a
  real dependency *on* the feed and that step is where it stops.
- **Always On is off**, so the app unloads after about twenty minutes idle and
  the next visitor pays the cold start. It is a checkbox on the Basic plan if
  that ever matters; it costs nothing extra and is not currently set.
