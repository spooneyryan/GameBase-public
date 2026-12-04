# Deploying a game site to Azure Static Web Apps

Standing up an Azure Static Web App (Free) and deploying plain HTML/JS games
to it from an Azure DevOps pipeline. Nothing here is about the packages — this
is the hosting side, kept with the rest of the docs so there is one place to
look.

## What already exists

The arcade site is a Static Web App on the Free plan, deployed by the **Shared
Games repository's** pipeline. GameBase's own site is served under
`/GameBase/` on that same app: the games repo's deploy clones this repository
and runs `build-site.mjs` itself, because a Static Web App deploy **replaces
the whole site** — a second pipeline aimed at the same app would take the
games down every time it ran. So: one app, one deploying pipeline, and nothing
this repository does can put a file on it.

That constraint is about the *app*, not about the site. The same drop is also
published to a Static Web App of its own — `gamebase`, at
<https://happy-coast-0d7687a0f.2.azurestaticapps.net> — at its own root, by
this repository's [`azure-pipelines-site.yml`](../azure-pipelines-site.yml).
That is a second **host**, which is safe precisely where a second pipeline
aimed at the *arcade* would not be, because the two deploys cannot see each
other's files. [The next section](#this-sites-own-static-web-app) is how it is
run. What is still true here is that `/GameBase/` on the arcade arrives only
through the games repository.

Until 2026-10-16 that second host was an App Service.
[APP-SERVICE.md](APP-SERVICE.md) is its record, and it is not quite gone: the
custom domain still points at it.

## This site's own Static Web App

How it stood on 2026-12-03, the day its first deploy went through.

**To deploy the site:** Azure DevOps, organisation *Morrison Hotel*, project
*Main* → Pipelines → **GameBase-Site** → Run pipeline. That is the whole
ceremony. The pipeline is a six-line stub in the `GameBaseSite` repository
that extends `azure-pipelines-site.yml` from this repository's `main`, so it
publishes whatever `main` holds when it is run. **Nothing runs it for you:** a
push here is invisible to a pipeline in another organisation.

The run installs, builds the workspaces, builds the site, asserts the drop,
deploys it, and then asks the live site for its home page and checks the
version in it — so a green run is the site answering, not just an upload
finishing. The first was run 712 (`#20261204.1`), which published 2.0.46.

Two things it needs, and each has stopped a run once:

| It needs | Where it lives | When it goes wrong |
|---|---|---|
| the Azure Repos service connection `GameBase-site-servcon` | Main → Project settings → Service connections | It holds a PAT minted in **ccllc** with **Code (Read)**, and PATs expire. An expired one refuses the run before it starts — the Run pipeline dialog answers with error `VS30063`, not authorized — and nothing in the message says which credential. Mint a new PAT in ccllc, edit the connection, paste it, and choose **Save without verification**: Verify fails on this connection whatever the PAT, for the reason [APP-SERVICE.md](APP-SERVICE.md#one-time-setup-in-morrison-hotel--main) records |
| the secret variable `AZURE_STATIC_WEB_APPS_API_TOKEN` | the GameBase-Site pipeline → Edit → Variables | It is the Static Web App's deployment token: portal → the `gamebase` Static Web App → Overview → Manage deployment token. Reset the token there and this variable has to be updated to match |

**The custom domain has not moved.** `gamebase.max12charact.com` still
resolves to the old App Service, which serves the last thing deployed to it
(2.0.40). Moving it is three steps, none of them in this repository:

1. Portal → the `gamebase` Static Web App → Custom domains → Add
   `gamebase.max12charact.com`. It names the DNS record it wants.
2. At the DNS host (GoDaddy), point the `gamebase` CNAME at
   `happy-coast-0d7687a0f.2.azurestaticapps.net`. The certificate is automatic.
3. Remove the custom-domain binding from the old **GameBase** Web App, then
   stop or delete it. `deploy/appservice/` can leave this repository in the
   same change.

The procedure below is for standing up a **new, separate** site — a second
arcade, a test host, anything — and as the reference for the knobs on the
existing one.

## Standing up a new Static Web App

Portal work, once:

1. **Resource group** — portal → Resource groups → Create. A name like
   `rg-game-arcade`; any nearby region. It is only a container.
2. **Static Web App** — portal → Static Web Apps → Create. Plan **Free**,
   deployment source **Other** (that is what lets Azure DevOps deploy with a
   token), the resource group from step 1. Nothing else is needed — no App
   Service, storage account, database or service connection.
3. **Deployment token** — open the new resource → Overview → **Manage
   deployment token** → copy. If it ever leaks, reset it from the same screen.

Repository side:

4. Keep everything to deploy in one directory (`site/`), and treat paths as
   **case-sensitive** — a folder named `Snake` linked as `/games/snake/` works
   on your disk and 404s on Azure. Use `./relative` asset paths throughout.
5. A pipeline YAML at the root:

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest   # the SWA task needs a Linux agent

steps:
  - checkout: self
    clean: true

  - task: AzureStaticWebApp@0
    displayName: Deploy site
    inputs:
      app_location: 'site'
      output_location: ''            # required when the build is skipped
      skip_app_build: true           # already static; no Oryx build
      skip_api_build: true
      azure_static_web_apps_api_token: '$(AZURE_STATIC_WEB_APPS_API_TOKEN)'
```

6. Register the pipeline (Pipelines → New → Azure Repos Git → existing YAML),
   **Save without running**, then Edit → Variables → add
   `AZURE_STATIC_WEB_APPS_API_TOKEN` with the deployment token, marked
   **secret**. Never put the token in the YAML.
7. Run it, then open the URL on the app's Overview page and click through
   every game with the browser console open — the errors worth catching are
   404s from case or path mistakes.

From then on, merging to `main` deploys. Adding a game is adding a folder and
a link.

## Sharp edges

- **Do not add a global `navigationFallback`** rewriting everything to
  `index.html`. It suits single-page apps; on a multi-page arcade it turns
  every missing asset into a silent copy of the home page instead of a 404.
  `staticwebapp.config.json` is not needed at all until you want headers,
  routes or auth.
- **Windows-style paths** (`scripts\game.js`) and absolute local paths work
  locally and fail deployed. Relative web paths only.
- **Custom domains** are free on the Free plan (Custom domains → Add, then
  the DNS record it asks for; certificates are automatic).
- **Blazor WebAssembly later**: the pipeline above skips building, so a
  Blazor game must be `dotnet publish`ed first and its `wwwroot` copied into
  the site tree, with `<base href>` matching its folder. The static pipeline
  stays the starting point; Blazor adds a build-and-assemble stage before the
  same deploy task.
