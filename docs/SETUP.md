# Setting up publishing

How GameBase gets built and published, from nothing to a released package —
and what you do on an ordinary day once it works.

Consuming the packages in a game is the other side of this and lives in
[CONSUMING.md](CONSUMING.md).

> **One command per block below.** This is a PowerShell machine and PowerShell
> 5.1 has no `&&` — chaining with it is a parse error, so *nothing* runs and
> the message names a character position instead of the problem. To chain:
> `cmd1; if ($?) { cmd2 }`.

---

## What has to exist

Four things, three of them outside the repository:

| | Where | How often |
|---|---|---|
| A **feed** named `GameBase` | Azure Artifacts | once |
| **Publish permission** for the build identities | on that feed | once |
| A **registered pipeline** | Azure Pipelines | once |
| A **PAT** | your user profile | when it expires |

Three of these fail *late and identically* — the build goes green all the way
through pack and artifact, then the very last step returns 403. That is why
there is a checker:

```bash
npm run setup:pipeline
```

It verifies all four and prints the exact fix for anything missing. Run it now;
if it comes back clean, skip to [Every code change](#every-code-change).

---

## Step 1 — A token, held safely

Go to <https://dev.azure.com/ccllc/_usersSettings/tokens> → **New Token**.

| Scope | Why |
|---|---|
| **Packaging** → Read, write, & manage | create the feed, read its permissions |
| **Build** → Read | see whether the pipeline is registered |
| **Identity** → Read | only for `--create`, and only to *grant* — see below |

Those first two verify everything. **`--create` needs the third**, because
granting a build identity permission means resolving its display name to a
descriptor first, and that call lives on `vssps` rather than on the feed. A
Packaging+Build token therefore checks the permissions happily and then cannot
change them — which reads like the identity being named differently in this org
and is not.

Granting in the portal needs no such scope, so if you are setting one org up
once, the two-scope token plus five clicks is the shorter path.

Set the shortest expiry you can live with — 30 days is plenty for setup work.

Put it in the environment of **one shell**, never in a file and never as a
command-line argument. Arguments land in your shell history and are visible to
anything that can list processes:

```powershell
$env:AZDO_PAT = 'paste-the-token-here'
```

Then when you are finished:

```powershell
Remove-Item Env:\AZDO_PAT
```

In bash it is `export AZDO_PAT='…'` and `unset AZDO_PAT`. Both forms are here
because the two are not interchangeable and the failure is unhelpful: PowerShell
answers `export` with *"The term 'export' is not recognized"* and then **echoes
the whole line back**, token included, into the terminal and the PSReadLine
history file. If that happens, treat the token as disclosed and revoke it.

**This token is only for setup.** The pipeline never uses it — it authenticates
as its own build identity. Consuming a package needs a *different*, much weaker
token (Packaging → Read); see [CONSUMING.md](CONSUMING.md).

> If a token is ever committed, revoke it at that same URL and issue a new one.
> Deleting the line is not enough — git keeps the history.

---

## Step 2 — Feed and permissions

With `AZDO_PAT` set:

```bash
npm run setup:pipeline -- --create
```

That creates the feed if missing and grants **Feed Publisher (Contributor)** to
both build identities. It is idempotent — running it against a working setup
does nothing. It prints each change before making it and stops at the first
failure rather than half-configuring the feed.

<details>
<summary>The same thing by hand, in the portal</summary>

1. <https://dev.azure.com/ccllc/Games> → **Artifacts** → **Create Feed**
2. Name **`GameBase`** — it must match `.npmrc`, `nuget.config` and
   `azure-pipelines.yml`, or all three need editing
3. Visibility **Members of ccllc**, scope **Project**, upstreams **off**
4. **⚙ Feed settings** → **Permissions** → **Add users/groups** → role **Feed
   Publisher (Contributor)**, and add *both*:
   - `Games Build Service (ccllc)`
   - `Project Collection Build Service (ccllc)`

Add both. Which identity a pipeline runs as depends on *Project Settings →
Pipelines → Limit job authorization scope to current project*, and the 403 masks
the name — so granting one and guessing costs a second failed release.

</details>

**Upstreams stay off.** `.npmrc` only redirects `@ccllc/*` and `nuget.config`
only routes `CCLLC.*`, so nothing public ever comes through this feed. Turning
upstreams on is a separate decision about proxying npmjs.org, not something
this needs.

---

## Step 3 — Register the pipeline (manual, once)

**A YAML file in the repository is not a pipeline.** It has to be registered
once, and this is the one step no script can do — creating a pipeline from the
API requires a repository service connection, which is itself a portal
authorisation.

**Pipelines** → **New pipeline** → **Azure Repos Git** → **GameBase** →
**Existing Azure Pipelines YAML file** → `/azure-pipelines.yml` → **Run**.

Name it `GameBase` so `npm run setup:pipeline` can find it.

> Check that **Override the YAML triggers from here** is *off* in the
> pipeline's UI settings. When on, it silently wins over the `trigger:` block
> in the file, and pushes stop building for reasons nothing in the repository
> explains.

The publish stage runs as a deployment job against an environment named
**`GameBase-Packages`**, created automatically on the first run — nothing to
do in advance. Know one thing about it: an approval check added to that
environment gates **prereleases as well as releases**, because both channels
publish through the same job. Split the stage into two jobs by channel before
adding one, if gating only releases is what you want.

---

## Step 4 — Verify

```bash
npm run setup:pipeline
```

Then prove the whole path end to end without releasing anything: push to `dev`
and watch it publish a prerelease.

```bash
git push origin dev
```

---

## Every code change

The pipeline does the building, packing and publishing. Your side is small.

```bash
npm test
```

That runs the protocol check, the sample typecheck and the client tests. It does
**not** test the relay: there are no .NET test projects yet, so the `dotnet test`
step inside it passes without finding anything. If you changed `Relay.cs`, the
suite that actually covers it is `npm run test:relay`, which is separate because
it binds a port.

Then commit and push to `dev`:

```bash
git push origin dev
```

**A push to `dev` publishes a prerelease** — `1.0.1-dev.<build>` on the npm
dist-tag `dev` — which is how you try a change in a real game before committing
to a release. Nothing resolves to it unless asked.

Nothing else is manual. Do **not** run `npm run pack` or publish by hand; the
pipeline is the only thing that should ever push to the feed, because it is the
only thing that stamps a version everyone can trace back to a commit.

### Things that need a second edit

| If you changed | You must also |
|---|---|
| **A public C# member** | Give it an XML doc comment. `GenerateDocumentationFile` is on, so an undocumented one is a build warning. |
| **The version** | `npm run version:set X.Y.Z` — never edit by hand. It writes every place the version appears, including the lockfile. |
| **Added an npm package** | Add it to `workspaces` in the root `package.json` and run `npm install`. Nothing else: build, pack and publish all discover workspaces. |
| **Added a .NET project** | `dotnet sln GameBase.sln add <path>`. Set `<IsPackable>false</IsPackable>` if it is a sample or test, or `dotnet pack` will publish it. Do not set `<Version>`. |
| **The wire format** — any message shape or field | Bump `PROTOCOL_VERSION` in `packages/coop/src/coop.ts` **and** `ProtocolVersion` in `packages/relay/Relay.cs`. Clients send it on host and join and the relay refuses a mismatch, so this genuinely stops an old client pairing — **and it means bumping it is a breaking change for every published client.** Treat it as a major or minor bump, never a patch. |
| **Anything about a game's own rules** | Change the pairing token in the consuming games. The protocol version covers this component's wire format only; it knows nothing about your physics constants. |

### Branches

| Branch | Does |
|---|---|
| `dev` | integrates; every push publishes a prerelease |
| `main` | builds and packs, publishes nothing |
| tag `vX.Y.Z` | publishes the release on dist-tag `latest` |

---

## Releasing

The files always name **the version being worked toward**, so releasing is
usually just tagging what they already say.

The whole procedure below is wrapped as one command — it gates on the tests,
tags, pushes the tag, lands `dev` on `main`, and starts the next version,
prompting before anything irreversible:

```bash
npm run release
```

`--dry-run` prints the plan without doing anything; `--yes` skips the
prompts; `--next 1.4.0` names the version to start afterwards (the default
is a patch bump). It never runs `npm publish` — pushing the tag is the
publish, and CI does the rest. The steps below remain the reference for what
it does, and the escape hatch for when it cannot.

```bash
npm run setup:pipeline
```

```bash
npm test
```

```bash
git tag v1.2.1
```

```bash
git push origin v1.2.1
```

Then immediately start the next version:

```bash
npm run version:set 1.2.2
```

```bash
git commit -am "Begin 1.2.2"
```

```bash
git push origin main dev
```

**That last step is not tidiness.** Leave the files at the version you just
shipped and the next dev build calls itself `1.0.1-dev.7`, which sorts *below*
the released `1.0.1` — a prerelease claiming to be an unfinished copy of
something already out. Bumping straight after a release keeps prereleases
pointing forward.

Confirm afterwards:

```bash
npm run doctor
```

You want `latest` on the version you tagged and `dev` on a higher prerelease.

### The first release of a brand-new package

The very first version ever published takes the `latest` dist-tag **regardless
of `--tag`**, because a package must have a `latest` and there is no other
candidate. So a run of prereleases before any release leaves `latest` stranded
on the first one, and `npm install` hands people a prerelease. Cut a real
release early; it fixes itself.

---

## What each file does

| File | Job |
|---|---|
| `azure-pipelines.yml` | build → pack → artifact → publish, in two stages |
| `Directory.Build.props` | every .NET project inherits it; **the version lives here** |
| `nuget.config` | names the feed `GameBase`, pins `CCLLC.*` to it |
| `.npmrc` | routes `@ccllc/*` to the feed. No credentials |
| `.gitattributes` | line endings, so the bytes committed do not depend on who committed them |
| `scripts/check-protocol.mjs` | the two halves agree on protocol and version |
| `scripts/resolve-version.mjs` | decides the version from the branch or tag; refuses a tag that disagrees |
| `scripts/set-version.mjs` | writes the version to both halves at once |
| `scripts/publish-npm.mjs` | publishes tarballs with the right dist-tag, skips what exists |
| `scripts/producer-setup.mjs` | this document, as a check |
| `scripts/consumer-setup.mjs` | the other document, as a check, and `--login` |
| `tests/relay.test.mjs` | the relay, over real sockets |
| `tests/coop.test.mjs` | two clients, one relay, one deterministic simulation |

Standards for adding packages are in [PACKAGING.md](PACKAGING.md); keeping it
all working afterwards is [MAINTENANCE.md](MAINTENANCE.md).

---

## What is automated, and what cannot be

| | Automated |
|---|---|
| Verifying feed, permissions, pipeline, toolchain, version agreement | **yes** — `npm run setup:pipeline` |
| Creating the feed | **yes** — `--create` |
| Granting publish permission to the build identities | **yes** — `--create` |
| Deciding and stamping the version | **yes** — the pipeline |
| Building, packing, publishing both halves | **yes** — the pipeline |
| Minting the PAT | **no** — a sign-in |
| Registering the pipeline the first time | **no** — needs a service connection, itself an authorisation |

Both gaps are authorisations, which are supposed to need a human. Everything
downstream of them is handled.

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| `403 ... lacks permission ... 'AddPackage'` | The build identity is authenticated but not authorised to write. Step 2 — and grant **both** identities. |
| `401` on publish | `npmAuthenticate` did not run, or points at the wrong `.npmrc`. |
| Build is green, nothing was published | The `Publish` stage was skipped by its condition. Only tags and `dev` publish; a PR or a push to `main` stops after packing, by design. |
| Push to `dev` did not start a build | *Override the YAML triggers from here* is on in the pipeline's UI settings, and wins over the file. |
| `tag v1.2.3 does not match package version` | The tag disagrees with the files. Either tag what they say, or `npm run version:set 1.2.3` and commit before tagging. |
| `PROTOCOL MISMATCH` | You changed the wire format in one half. Change both. |
| `dotnet pack` produced an unexpected package | A project in the solution without `<IsPackable>false</IsPackable>`. |
| `An XML comment cannot contain '--'` | Literally that: `--` inside an XML comment in a `.csproj`, `.props` or `nuget.config`. The error names a line in `NuGet.targets`, not in your file. |
| `The token '&&' is not a valid statement separator` | PowerShell 5.1. One command per line, or `cmd1; if ($?) { cmd2 }`. |
