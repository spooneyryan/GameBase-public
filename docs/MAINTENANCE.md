# Maintaining GameBase

Keeping it working once it works: what to do after a release, what expires,
what breaks, and what cannot be undone.

Setting publishing up is [SETUP.md](SETUP.md); using the packages is
[CONSUMING.md](CONSUMING.md); package standards are
[PACKAGING.md](PACKAGING.md).

> One command per block. PowerShell 5.1 has no `&&` — chaining is a parse
> error, so nothing runs at all.

---

## The one-minute health check

```bash
npm run doctor
```

```bash
npm run setup:pipeline
```

The first says whether this machine can reach both feeds and what is published.
The second says whether the feed, the permissions and the pipeline are still
there, and needs `AZDO_PAT` set. Between them they cover everything outside the
repository that a release depends on.

Run them when something feed-shaped is confusing, and before a release you care
about.

---

## After every release

**Bump immediately.** This is the one piece of routine maintenance with a real
cost if skipped:

```bash
npm run version:set 1.2.1
```

```bash
git commit -am "Begin 1.2.1"
```

```bash
git push origin main dev
```

The version in the files is *the version being worked toward*. Leave it at the
version you just shipped and the next `dev` push builds `1.2.0-dev.31`, which
sorts **below** the released `1.2.0` — a prerelease claiming to be an unfinished
copy of something already out. Nothing errors; the versions are just wrong from
then on, and NuGet and npm will both prefer the release forever.

Then confirm the release landed on both feeds:

```bash
npm run doctor
```

`latest` should be the version you tagged, and `dev` a higher prerelease.

---

## What expires

Three different credentials, with three different lifetimes. None of them is
used by more than one thing, which is why a failure is usually easy to place.

| Credential | Used by | Symptom when it lapses | Fix |
|---|---|---|---|
| npm token in `~/.npmrc` | your machine, installing and inspecting | `npm ERR! 401` on install, `doctor` fails the npm line | `vsts-npm-auth -config .npmrc` from this repo |
| NuGet credentials | your machine, restoring | `NU1301: Unable to load the service index`, `doctor` fails the nuget line | `npm run doctor -- --login` |
| `AZDO_PAT` | `setup:pipeline` only, by hand | `The token was rejected` | mint a new one; see [SETUP.md](SETUP.md) Step 1 |

**The pipeline's own credentials never expire** — it authenticates as its build
identity through `npmAuthenticate` and `NuGetAuthenticate`, not with anybody's
PAT. A release does not stop working because a token on a laptop lapsed.

A PAT you minted for setup should be deleted once setup is done. It can publish
packages and queue builds; there is no reason for it to outlive the afternoon.

---

## Versions and dist-tags

```bash
npm view @ccllc/coop dist-tags
```

Healthy looks like `{ dev: '1.2.1-dev.31', latest: '1.2.0' }` — `latest` on a
release, `dev` on a higher prerelease.

**If `latest` points at a prerelease**, `npm install @ccllc/coop` is handing
everyone a `-dev` build. Two causes:

- The package's *first ever* version was a prerelease. A package must have a
  `latest`, so the first publish takes it regardless of `--tag`. Releasing
  anything stable fixes it.
- Something published without a dist-tag. Repair by pointing it at a real one:

```bash
npm dist-tag add @ccllc/coop@1.2.0 latest
```

NuGet has no equivalent problem: a prerelease is identified by its version
string, and `dotnet add package` ignores prereleases unless asked with
`--prerelease`.

---

## A bad release

**A published version is immutable and the number is spent.** You cannot
re-push `1.2.0` with different bits on either feed, and you should not try.

The recovery is to roll forward:

```bash
npm run version:set 1.2.1
```

then commit, tag, push. That is the whole procedure, and it is the right one:
anyone who already installed the bad version gets a fix by upgrading rather
than by having the ground silently change under a version they pinned.

Azure Artifacts can additionally **unlist** a version — it stops appearing in
searches and as a resolution target, while anyone who pinned it explicitly can
still restore it. Use that to stop a bad version spreading; it is not a
substitute for shipping the fix. Deleting a version outright is possible from
the feed's package view and is worth avoiding: it breaks restores for anyone
who pinned it, including old CI runs.

If the bad version leaked a **credential**, the version is the least of it: see
[secrets](#if-a-credential-is-committed).

---

## The pipeline

| It failed at | Almost always |
|---|---|
| `Install` (`npm ci`) | `package-lock.json` out of sync with a `package.json`. Run `npm install` locally and commit the lockfile. |
| `The two halves agree` | `PROTOCOL_VERSION` and `ProtocolVersion` differ, the two versions differ, or a constant is declared but no longer used. The message names which. |
| `Resolve version` | The tag disagrees with the files. Either tag what they say or `npm run version:set` and commit before tagging. |
| `Publish npm packages` with 403 | The build identity lost, or never had, Feed Publisher. `npm run setup:pipeline` will say so. |
| `Publish npm packages` with 401 | `npmAuthenticate` did not run, or points at the wrong `.npmrc`. |
| Nothing ran at all on a push | *Override the YAML triggers from here* is on in the pipeline's UI settings and silently wins over the file. |

**A green build that published nothing is usually correct.** Only a tag and
`dev` publish; a pull request or a push to `main` builds, packs, attaches the
artifact and stops. The `Publish` stage showing "skipped due to conditions" is
the design working.

Every run attaches the packages it built, so you can download and inspect the
exact `.nupkg` and `.tgz` from a run that never published anything.

---

## Dependencies and toolchain

The repository pins little on purpose: `typescript` in the workspace, the .NET
SDK band in `Directory.Build.props` and the pipeline, Node in `engines` and the
pipeline.

When you change any of them, the things worth re-running are the ones that
exercise the built artifact rather than the source:

```bash
npm test
```

```bash
npm run test:relay
```

```bash
npm run test:coop
```

`test:coop` imports the **compiled** client from `dist` and pairs two sessions
through a real relay, so it is the one that would notice a TypeScript or SDK
upgrade changing behaviour rather than just types.

Both of those suites build what they test before they run, every time:
`test:coop` the client, `test:relay` the client and then the testkit whose
scenarios it runs. Neither can pass for a `dist` older than the source, and a
build that fails stops the run with the compiler's message.

Raising the .NET target framework is a **breaking change for consumers** — a
package built for `net11.0` will not install into a `net10.0` host, and the
error (`NU1202`) names the framework rather than the decision. Treat it as a
major bump, or multi-target.

---

## Adding to the system later

- **Another package here** — see [PACKAGING.md](PACKAGING.md). The scripts and
  the pipeline discover it; nothing needs editing.
- **Another repository publishing to this feed** — grant its build identities
  Feed Publisher on the feed, register its pipeline once, and copy `scripts/`.
  The feed is shared and does not care how many repositories feed it.
- **The games consume `@ccllc/arcade` from the feed**, and `src/shared/arcade`
  in their repository is deleted. A change published from here reaches them on
  their next install. Two of the three have no bundler and stage the package
  into their served tree — so if you change what a game must copy, change
  `deploy.mjs`, which is the contract all three staging scripts import.

---

## Secrets

### What is safe to commit

| | Contains | Commit |
|---|---|---|
| `.npmrc` (repo or game) | a registry URL | **yes** |
| `nuget.config` (repo or game) | a feed URL | **yes** |
| `~/.npmrc` | your token | never |
| user-level `NuGet.Config` | your token | never |

`npm run setup:game -- <dir>` checks a project's configs for `_password`,
`_authToken`, `_auth`, `ClearTextPassword` and `packageSourceCredentials` on
every run, and passes a `${VAR}` placeholder, which holds no secret.

### If a credential is committed

1. **Revoke it first**, at
   <https://dev.azure.com/ccllc/_usersSettings/tokens>. Deleting the line is
   not a fix — git keeps the history, so the token stays readable to anyone who
   can clone.
2. Mint a replacement and put it in your user profile.
3. Remove the line from the file so the mistake is not repeated from a copy.

---

## What to check, and when

| When | What |
|---|---|
| After every release | bump the version, `npm run doctor` |
| When install or restore starts failing | `npm run doctor` — it separates a missing token from a missing scope mapping |
| Before a release you care about | `npm test`, `npm run test:relay`, `npm run test:coop` |
| Before trusting any test | watch it fail. A test nobody has seen fail proves nothing |
| Every few months | `npm view @ccllc/coop dist-tags`, and delete any setup PAT still lying around |
| When adding a game | `npm run setup:game -- <path>` |
