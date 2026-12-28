# Walking the course end to end: the runbook

Read this in full before starting. It holds the decisions that make a run meaningful and the traps
that cost previous runs hours.

The course is at <https://sfdx-hardis-training.cloudity.com/>: three levels, 27 labs,
7 + 9 + 11. A full walk of the three is a long session. Level 1 alone is worth running whenever the
contributor loop changed.

## 1. What a run proves, and what it cannot

A learner fails for four different reasons, and only the first is what unit tests catch:

| Failure                                                                                                             | Caught by                                                        |
|---------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------|
| A command was renamed, a flag dropped, a config key moved                                                           | `scripts/verify/check-commands.mjs`, the `training-impact` skill |
| A link rotted, a pill number drifted, a page lost an asset                                                          | `scripts/verify/check-*.mjs`                                     |
| The step works but the lab describes something else, or the screenshot shows a panel that no longer looks like that | **only this run**                                                |
| The step does not work at all on a clean environment                                                                | **only this run**                                                |

The two bottom rows are why this exists. Everything above them is cheap, runs in minutes, and must
be run first: there is no point walking 26 labs to discover a dead link.

What no run of this kind proves: that a human can follow the prose. An agent that already knows the
product reads past an ambiguity a beginner would stop at. Treat every sentence you had to re-read,
or any point where you knew what to do from the product rather than from the lab, as a finding.

## 2. Three ways to act like a user, in order of fidelity

Record, per lab, which one you used. A lab walked at level 3 is weaker evidence than one walked at
level 1, and the report must not hide that.

**Fidelity 1: the real VS Code UI, the lab driver.** `../vscode-sfdx-hardis` has a mode that opens a
real Extension Development Host **on the learner's own clone**, keeps the **real** `sf` CLI on the
PATH, and walks a lab through the real panels against the real orgs:

```bash
cd ../vscode-sfdx-hardis
yarn compile && yarn dev            # build order matters: tsc first, webpack last (see below)
SFDX_HARDIS_LAB_WORKSPACE="$RUN" SFDX_HARDIS_LAB_ONLY=1.3 yarn test:ui:labs
```

**Run it in the foreground, in a terminal of its own.** It launches a VS Code instance, and that
instance is a child of the run: a background job that gets torn down takes its window with it, and a
teardown that kills the process tree can reach the editor you are working in. This happened on
2026-09-21. Never start the lab driver as a killable background task, and never from the VS Code
session you are working in.

From an agent on Windows, a console of its own is `Start-Process cmd.exe -ArgumentList
'/c','<driver.cmd>'` in PowerShell. The `.cmd` sets the two variables, `cd /d` into
`../vscode-sfdx-hardis`, runs `call yarn test:ui:labs > <log> 2>&1` (without `call`, control never
comes back from `yarn.cmd`), then `echo EXIT=%ERRORLEVEL% >> <log>`; wait on the log for `EXIT=`.
From Git Bash, `cmd //c start ...` hangs the calling shell instead (2026-09-29).

The answers come from `labs/_assets/lab-drivers.json` **in the course repository**, in the same rule
shape fidelity 2 uses, so a lab's answers are written once and replayed at either fidelity. A lab
carrying a `skip` there is one the driver cannot walk, and its reason is what the report prints as
not covered.

Use this for every lab the file covers. It is the only thing that exercises the real webview and the
real command at once. It does not reach a lab's browser or GitHub steps, and it is not everything
yet: [section 9](#9-what-the-lab-driver-still-does-not-cover) says what is left.

**Fidelity 2: the headless panel** (`scripts/panel.mjs`). This is the workhorse. It starts the same
WebSocket server the extension starts, runs the real `sf` command against the real org with
`--websocket`, and answers each prompt from a list of rules. It exercises the real command, the real
prompt protocol and the real org. It does not exercise a pixel of the webview.

The rule that makes it a test rather than a script: **a prompt no rule matches stops the run.** An
unanswered question is a finding, never something to guess, because a learner reading the lab would
be stuck on exactly that question. When it stops, decide which is wrong: the product asked something
it should not, or the lab failed to mention it.

```bash
node scripts/panel.mjs --cwd "$RUN" --answers '[
  {"q":"type of User Story","choice":"Feature"},
  {"q":"name of your User Story","value":"US-014 Panels Required field"},
  {"q":"org.*work","choice":"Current org"}
]' -- hardis:work:new
```

`{"value":"__INITIAL__"}` accepts what the panel pre-fills, which is what pressing Validate does.
`{"optional":true}` marks a rule that may not fire. Anything else unused is printed at the end: a
rule that was never asked is as much a finding as a question with no rule.

**Fidelity 3: `sf`, `git` and `gh` directly.** For the steps that are not clicks in the first place:
merging a Pull Request, reading a job log, editing a file. Legitimate for those. Whenever it replaces
a click, say so in the report.

**The browser.** Several labs end on a page: a Salesforce Setup screen, a Pull Request, a job log.
Those are read in the user's own signed-in Chrome over CDP, the same connection
`scripts/build/capture-web.mjs` uses. Ask the user to start it; never automate a sign-in, and never
type into a window you found by its title.

```bash
# the user runs this, with their own profile
chrome.exe --remote-debugging-port=9222 --restore-last-session
```

Four things the 2026-09-21 run paid for, driving Salesforce Setup over CDP:

- **Reach Setup through the Lightning domain, not the Setup domain.** With Enhanced Domains, Setup
  lives on `my.salesforce-setup.com` while the session belongs to `my.salesforce.com`. Navigating
  straight to the setup host renders a page whose actions all answer "Insufficient Privileges".
  Build the URL on the instance URL and let Salesforce redirect.
- **Open Object Manager by the object's durable id**, not its API name.
  `/ObjectManager/Installation__c/FieldsAndRelationships/view` lists the fields, and the matching
  `/new` denies the wizard. `/ObjectManager/01IE2000.../...` works, and is what clicking through
  Object Manager gives a learner anyway. `SELECT DurableId FROM EntityDefinition WHERE
  QualifiedApiName = '...'` (tooling API) gets it.
- **Setup buttons carry assistive text.** The New button's text content is `NewCustom Field`, so an
  exact-text selector finds nothing; `button[title="Custom Field"]` does. The wizard itself is a
  classic form in an iframe, with plain `input[name=...]` controls (`digleft` is Length).
- **A CDP script whose shell was stopped can stay alive and hold the attach** (2026-10-06). Stopping
  the background task kills the shell, not always the `node` under it; that `node` keeps its CDP
  session, and every later `connectOverCDP` hangs after *ws connected*, which looks exactly like a
  wedged Chrome. Look first: `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` and match
  your script's name in `CommandLine`. A script of the run must make a freeze visible on its own:
  log each step with the time, give `connectOverCDP` a `timeout`, arm a watchdog that exits with the
  name of the stuck step, and end with `process.exit()`, since an attached CDP connection keeps node
  running after the work is done. Never wait silently on a step longer than its watchdog.
- **The custom field wizard is a classic form with coded controls** (2026-10-06): the data type
  radios are `dtype` + a code (`dtypeN` is Number; read the `label[for]` to be sure), **Next** is
  `input[name=goNext]` with the value `" Next "`, then `MasterLabel`, `digleft` (Length), `Scale`
  (capital S), `DeveloperName`, `Description`, `InlineHelpText`, and `options_0` is Required. On the
  Object Settings edit page, a `tr` filtered by the field label also matches the outer layout rows:
  take the innermost one (`.last()`), which holds exactly two boxes, Read then Edit. Prove a grant
  by querying `FieldPermissions`, never by the page saving.
- **Bring the tab to front before a screenshot.** Chrome throttles background tabs hard enough that
  `page.screenshot` times out. And after a long session the DevTools endpoint can wedge: `/json`
  still answers over HTTP while Playwright's attach hangs, and the cure is to close the instance's
  tabs through `/json/close/<id>` and relaunch it on the same `--user-data-dir`, which keeps the
  sign-in.

## 3. The environment

| Thing                                | Where                                     | Note                                                                  |
|--------------------------------------|-------------------------------------------|-----------------------------------------------------------------------|
| The course source                    | `$COURSE`, sibling `sfdx-hardis-training` | Read the rules and the images here; never do the labs here            |
| The learner's clone                  | `$RUN`, sibling `training-run`            | Every lab happens here                                                |
| The fork                             | `$FORK`, `<login>/sfdx-hardis-training`   | Reset before the walk                                                 |
| The monitoring repository            | `$MONREPO`, cloned into `$MONRUN`         | Lab 3.8 only                                                          |
| `helios-prod`                        | A Developer Edition org, Dev Hub          | Production in the fiction, and the Dev Hub the scratch orgs come from |
| `helios-preprod`                     | A second Developer Edition org            | Level 3 adds it to the pipeline                                       |
| `helios-dev`, `-integration`, `-uat` | Scratch orgs                              | Created by Set up my training environment                             |

`scripts/env.sh` and `scripts/env.mjs` derive all of this from the skill's own location and let every
value be overridden. Nothing is tied to one machine.

Traps that cost earlier runs time:

- **Build the extension `yarn compile && yarn dev`, in that order.** Both are needed: `yarn compile`
  (tsc) builds the test harness under `out/test/`, `yarn dev` (webpack) builds `out/extension.js` and
  `out/worker.js`. They both write `out/extension.js`, so whichever runs last wins, and
  `package.json` points `main` at it. Run tsc last and the extension loads the unbundled build, whose
  `out/utils/sfCoreInProcess.js` looks for the worker at `out/utils/worker.js`, where webpack never
  puts it. The log then says `worker error, using the CLI for every command: Cannot find module
  out/utils/worker.js`, the cache preload times out after 30 s, and every `sf` call costs ~38 s
  instead of being answered in process. It still works; it makes a Level 1 walk about twice as long.
  The 2026-09-23 run lost most of an hour to the old order, which said the opposite.
- **A VS Code window holding `$RUN` makes `reset-fork.sh` fail** with "Device or resource busy",
  after the fork itself has already been reset. The lab driver opens the clone, so this happens
  whenever a driver run was not closed. The script now says what to do; the way out is
  `RUN=/c/git/training-run2 bash reset-fork.sh`.
- **`Reset this level` reads the shared repository, not the fork.** `reset --level N` resets
  `integration` to `upstream/training/start-level-N`, and after `init` the `upstream` remote is
  `hardisgroupcom/...`. Two consequences (2026-09-24): a fork-only override (an unreleased build,
  the `beta` image tag) pushed onto the fork's start branches is lost on `integration` by the reset
  and has to be cherry-picked onto it again, with the protection lifted; and a stale
  `training/start-level-*` on the shared repository reaches the learner whatever the fork holds.
  `node scripts/build/start-branches.mjs --check` on the course's `main` says whether they are
  current. Since training PR #36 the course's `start-branches.yml` publishes them on every push to
  `main`; before it, only the monthly check looked, and a push by hand was the release step.
- **`sf plugins link .` replaces the installed sfdx-hardis, it does not shadow it** (2026-10-06).
  `sf plugins unlink sfdx-hardis` at the end of a run leaves no sfdx-hardis at all. Put the user's
  CLI back with `sf plugins install sfdx-hardis` (the `latest` tag): installing `sfdx-hardis@x.y.z`
  pins that version, and `sf plugins update` then never moves it.
- **Docker Desktop is usually not running on the workstation.** `docker run ... sf plugins` to read
  the version inside an image fails on the daemon socket. Read the version from the job instead,
  or from the registry timestamps.
- **A brand new fork runs no workflow until someone clicks the Actions banner** ("I understand my
  workflows, go ahead and enable them"). The API lists zero workflows until then. Since 2026-09-25
  `init` notices it, opens the Actions page and waits up to 10 minutes: click the green button in
  the browser, which is also what Lab 1.2 now tells the learner. Before that fix `init` printed
  Actions OK and the first Pull Request got no checks. A run with no browser passes
  `--no-actions-wait` and clicks the banner some other way before step 7 pushes.
- **The CDP attach can hang** after hours of use, even once your own tab is closed. Do not restart
  the user's Chrome and never call `browser.close()`. For the badge claim, open the issue with
  `gh issue create` using the form's exact body and the `badge-claim` label, and record the step as
  fidelity 3.
- **Never chain a branch delete after a merge command.** When the merge is refused (a check still
  running, a review missing), deleting the head branch closes the Pull Request. Delete only after
  `gh pr view <n> --json state` says `MERGED`. Since the course
  change of 2026-10-12, `init` turns `delete_branch_on_merge` on in the fork, so GitHub removes
  the head branch itself and Lab 1.6 no longer asks for it: a merged branch that stays means the
  fork was set up by an older `init`. Major branches stay because they are protected.
- **`backpromote --reset` is not the panel's Back button.** The button only checks out the branch
  you were on. `--reset` leaves the clone on a detached HEAD at `origin/<parent>`.
- **Leave MegaLinter's GitHub Actions auditor (zizmor) without a token.** Without one it prints a
  single warning. Giving it `GITHUB_TOKEN` (2026-09-25) turned that into about 70 findings on the
  project template's workflows, mostly unpinned actions and images. It warns and never blocks;
  Lab 1.6 explains the ⚠️ line it leaves on a green comment.

- **A teardown of an org that was used needs two things Salesforce does not do on its own**
  (2026-09-26). Old flow versions refuse the destructive deploy even deactivated (`insufficient
  access rights on cross-reference id`; `helios-preprod` had 31 after one walk), and deleted
  objects sit under Setup > Deleted Objects for 15 days, where `Installation__c.Account__c` keeps
  the `Installations` relationship name: the next `init` then fails on all three scratch orgs with
  *There is already a Child Relationship named Installations on Account*. The course's teardown
  deletes the versions and uses `--purge-on-delete` since training PR #48. On an org torn down
  before that, erase by hand: `/p/setup/custent/DeletedEntitiesList?setupid=CustomObjects`, and
  opening an **Erase** link hard-deletes at once (its token is the confirmation). Handover Item
  and Panel Batch answered "internal server error" to Erase and did not block the seed; Installation
  is the one that matters.
- **Metadata that is not the course's can block the teardown** (2026-10-31). Something outside the
  course had deployed a whole `Meter__c` / `Meter_Reading__c` project into `helios-dev` on
  2026-10-16, after that day's walk. Its flow `Meter_Reading_After_Save` triggers on
  `Meter_Reading__c` and never names Installation, yet Salesforce listed it as a dependency of
  `Installation__c`, and the destructive deploy failed on *This custom object is used by another
  feature ... Flow Version 301...*. The deploy rolls back whole: every field of the previous walk
  (`Panels_Required__c`, `Crew_Notes__c`, the Level 2 ones) stays, and Lab 1.4 then cannot create
  its field. Ask Salesforce instead of guessing: `SELECT MetadataComponentType,
  MetadataComponentName FROM MetadataComponentDependency WHERE RefMetadataComponentId = '<durable id
  of Installation__c>'` (tooling), and anything not in the `REMOVE` list of
  `scripts/training/teardown.mjs` is the blocker. Save its definition first (`SELECT Metadata FROM
  Flow WHERE Id = ...`), set `FlowDefinition` `activeVersionNumber` to 0, delete that `Flow`
  version, and run the teardown again. Leave the rest of the foreign metadata alone.
- **After Lab 3.1, a teardown also takes the CI login away** (2026-09-26). The teardown deletes
  the External Client App the JWT login uses, and **Reset this level** keeps the JWT pipeline
  configuration, so every check on `integration` then fails at *client identifier invalid*.
  Re-running `init` does not bring it back (it skips the credentials once the pipeline is on JWT):
  redo Add/Configure Org for that branch with this skill's `scripts/auth.mjs` (not the course's), and merge the new key it writes
  through a Pull Request.
- **`Reset this level` leaves the clone on `integration`.** A run that tests a script from a local
  branch has to check that branch out again after every reset, or it tests the published script
  without saying so (2026-09-26, one wasted Pull Request).
- **Testing a merge the learner makes while a command waits is a race.** Poll every two seconds and
  merge the moment both required checks pass: the command polls every twenty (`waitForPullRequestChecks`), so this usually
  lands first or in the same second, which is the case worth seeing.
- **Git Bash rewrites arguments that look like paths.** A leading `/` becomes a Windows path:
  `sf org open --path /lightning/...` turns into `C:/Program Files/Git/lightning/...` and Salesforce
  answers *Invalid Page Redirection*. An argument with a `:` is read as a path list:
  `git show origin/integration:.github/workflows/x.yml` reached git as
  `origin\integration;.github\workflows\x.yml`. Prefix those commands with `MSYS_NO_PATHCONV=1`, and
  then give `git -C` a `C:/...` path, which the prefix no longer converts from `/c/...`.
- **Anonymous Apex compiles against the fields the running user can see.** A script that grants a
  new field and then writes it fails to compile at the first mention of the field. Two runs.
- **Writing a flow as XML skips what Flow Builder would refuse.** Flow Builder only offers the fields
  the person editing the flow can read. Lab 2.2 told learners to hide their new field from every
  profile, and a learner was stuck at the first Flow Builder step while two walks passed, both with
  the flow deployed as XML (2026-09-26). When a lab has a flow reference a field, check the admin
  can read it: `sf sobject describe` as that user lists only readable fields.
- **A Setup step done through the API is invisible to source tracking.** Granting a field through
  `FieldPermissions` DML does not put the permission set into Recent Changes the way the Setup
  screen does, so the Metadata Retriever list of that lab no longer matches the picture. Say so in
  the report when a lab is done that way. The Setup screen is scriptable instead (2026-09-29): the
  classic Object Settings edit page `/<permissionSetId>/e?s=EntityPermissions&o=<objectDurableId>`
  holds the object checkboxes and one row per field (`tr` with the field label, first checkbox
  Read, second Edit, then `input[value=Save]`). It works for a new object too.
- **`sf project retrieve preview` is not Recent Changes** (2026-09-29). It hides what local source
  tracking already counts as synced, so after a **Deploy This Source to Org** of `force-app` (Lab
  2.7) it no longer lists the two profiles the Metadata Retriever shows. The Retriever queries
  `SourceMember` itself: `sf data query --use-tooling-api -q "SELECT MemberType, MemberName FROM
  SourceMember WHERE MemberType NOT IN ('AuraDefinition')"` is the list a learner sees with no filter
  set, deleted components included (`showMetadataRetriever.ts` adds the type filter and `LIMIT 2000`).
- **`hardis:project:action:create --agent` is not the dialog** (2026-09-29). It defaults `--context`
  to `process-deployment-only`; the Deployment Actions editor defaults a new action to `all`. Pass
  `--context all` for Lab 2.4's manual step, or the validation comment has no **To do by hand** checklist
  with a box to show and tick.
- **CI logs carry ANSI codes inside words.** `Type RemoteSiteSetting: 1 item(s) skipped` is logged
  as `Type \e[1mRemoteSiteSetting\e[22m: ...`, so a grep for the plain sentence finds nothing and the
  line looks missing. Strip the codes first: `sed 's/\x1b\[[0-9;]*m//g'`.
- **A deleted object that was never erased can keep its API name** (2026-09-29). `ObjectPermissions`
  DML then resolves the name to the deleted object and fails on *Invalid object: 01I...*, while
  metadata deploys and Setup use the new one. When a recreated object gives that error, look under
  Deleted Objects: erase the old one, or grant through the Setup page.

- **A promotion stops red until its manual step is done in that org** (2026-10-05, since sfdx-hardis
  8.13.0). The check of every Pull Request between two major branches fails right after its
  pre-deployment actions while the deliverability step of US-026 is not marked as done in the target
  org: `uat` in Lab 3.5, then `preprod` and `main` in Lab 3.6, and again in Lab 3.11. Tick the box
  and run the check again: `scripts/promo.sh <pr> <targetBranch> tick` does it (the pre-deployment boxes only), merges without a
  squash and watches the deployment job. `prflow.sh` is the wrong tool for a promotion: it reads the
  checks of the head commit, and the head of a promotion is a major branch whose own deployment
  job already passed.
- **What a previous walk left in an org can make a lab pass where it should fail** (2026-10-05).
  `helios-integration` still held the Crew Leads public group of the walk before, so the first
  action of US-062 passed in Lab 3.3 and the lab described a failure nobody saw. The course's
  teardown removes the group since then. When a lab is built on something being absent, query for
  it before the lab: `SELECT Id FROM Group WHERE DeveloperName = 'Helios_Crew_Leads'`.
- **Do not export `MSYS_NO_PATHCONV` for a whole shell.** The CDP scripts need it (`sf org open
  --path /lightning/...`), and `panel.mjs` dies with it (`spawn C:\WINDOWS\system32\cmd.exe
  ENOENT`, then `cannot change to '/c/git/training-run'`). Prefix the one command.
- **`panel.mjs` prints bytes `grep` calls binary.** Filter its output with `grep -a`, or the only
  line you get is *Binary file (standard input) matches*.
- **`source_rev` is the content hash of the English file, not a commit** (since 2026-10-12). The
  course is squash merged, and a squash erases the commits a stamp taken on a branch named: every
  page of the last Pull Request then read BEHIND with nothing to translate. A content hash survives
  the squash. `stamp-source-rev.mjs fr` stamps every French page with the English text on disk,
  committed or not, so run it only when every English change of the branch has its French side,
  and `git checkout --` the stamp of a page you did not translate. `check-i18n.mjs --stamp` does
  the same for `i18n/fr.json`.
- **A deleted fork is not a fork to reset.** `reset-fork.sh` now says so and only clones the
  learner's copy. Let `init` create the fork, the way a learner's does: it opens the Actions page
  and waits, and the banner is clicked over CDP (a button whose text starts with *I understand my
  workflows*). No beta override, no trap D1.
- **The beta on the workstation is `echo y | sf plugins install sfdx-hardis@beta`** (2026-10-07):
  without the `y` the install waits on "isn't signed by Salesforce" and leaves the old version. It
  follows the `beta` tag, which stays on the last beta a maintainer approved on npm: ask the user to
  approve the new one first. Give the user back the release with `sf plugins install sfdx-hardis`.
- **A deleted fork and a beta override, together** (2026-10-07): `gh repo fork`, click the Actions
  banner over CDP, `reset-fork.sh`, then the `E2E ONLY` image commit on `main` and the three
  `training/start-level-*`, and only then `init`. `init` cuts `integration` from the fork's
  `training/start-level-1`, so the override reaches every job without touching a protected branch.
- **`Check my work` reads the clone it runs in.** Run `node scripts/training.mjs check` from
  `$RUN`; from `$COURSE` it reads the shared repository and says the fork has no `integration`.
- **`simulate --yes` opens the Pull Request and does not merge it**: the merge question defaults to
  no. Merge with `prflow.sh <pr> squash`, which is the lab's step "or merge it yourself".
- **The Backpromote panel passes `--from-pull-request` to the run as well as to the plan.** Calling
  `--auto --run-id <id>` without it is refused with "No backpromote of this sandbox found": that is
  the harness, not the product.
- **A headless backpromote needs `GITHUB_TOKEN`** (2026-10-08). The extension hands the command its
  own GitHub session; from a shell the plan comes back `blocked`. `GITHUB_TOKEN=$(gh auth token)`
  before the command, and the same for `action:run`, `action:set-status`, `release-notes` and
  `promotion:create`.
- **The Training menu at fidelity 2 is a `panel.mjs` that runs `node`, not `sf`** (2026-10-08). The
  Command Runner of the extension runs `node scripts/training.mjs <verb>` with
  `SFDX_HARDIS_WEBSOCKET` set, and the questions of **Simulate my teammates**, **Create my lab
  records** or **Publish my pipeline configuration** then arrive in the panel. A copy of `panel.mjs`
  that spawns `process.execPath` instead of `sf` does the same headless; pass it
  `-- scripts/training.mjs simulate`, with the path: `-- simulate` alone fails on *Cannot find
  module*. It is `scripts/walk/panel-node.mjs` of this skill.
- **The classic field-level security page of a profile no longer answers a CDP script**
  (2026-10-08): `/setup/layout/flsedit.jsp` timed out on the profile row, and the tabs it left open
  later wedged the CDP attach. The route a learner takes does answer (2026-10-12): the field's own
  page, `/lightning/setup/ObjectManager/<objectDurableId>/FieldsAndRelationships/<fieldId15>/view`,
  whose classic iframe holds `input[name=fieldAccessEdit]` (**Set Field-Level Security**); click it,
  then the frame with `input[name=save]` holds one row per profile, first box Visible.
- **Python writes CRLF on Windows.** A script editing a lab or a CLI file must open it with
  `newline=''`, or the whole file shows as changed.
- **`action:create --sfdmu-project` takes the workspace name** (`HeliosCrewRefData`), the value
  the dialog's dropdown shows, not its path.
- **Setup > Deliverability over CDP**: `/lightning/setup/OrgEmailSettings/home`, a classic form in
  an iframe whose access level `select` holds *All email* (*Tous les e-mails* on an org whose user is
  still French); match the option by label. On orgs of a previous walk it is already set, which the lab's
  fourth line covers.
- **Lab 3.8 needs an empty repository, and `gh` cannot delete the one of the last run** (no
  `delete_repo` scope). Create another one whose name still contains `monitoring`, and pass it:
  `MONREPO=<login>/sfdx-hardis-training-monitoring-run3 MONRUN=C:/git/training-monitoring-run3 node
  scripts/mon.mjs`. Point the `github-run-workflow` web capture at it.
  **Disable its workflow when the lab is done** (`gh workflow disable "Org Monitoring sfdx-hardis"
  -R <repo>`): every repository of an earlier run keeps a nightly schedule against `helios-prod`,
  and on 2026-10-16 seven of them still failed every night (`-run2` to `-run5`, `-0925`, `-0926`
  and the unsuffixed one), spending the Dev Hub's API calls. `gh repo list <login> | grep
  training-monitoring` then `gh workflow list -R <repo> --all` shows which still run.

**Always start from a reset fork.** `bash scripts/reset-fork.sh` closes the open Pull Requests,
deletes every branch but `main` and `training/start-level-*`, deletes the secrets, restores those
branches from the course, and clones the shared repository into `$RUN` the way a learner does. Three
of the five runs so far lost time to state left by the previous one.

**The orgs matter as much as the fork.** A scratch org that already holds Lab 2.3's Apex makes Lab
1.6 fail on metadata the repository does not carry yet, which reads exactly like a product bug.
Before Level 1, put each org back with `Training > Clean up a training org`
(`node scripts/training.mjs teardown`). Do **not** delete and recreate the scratch orgs:

- deleting does not return the daily allowance. A Developer Edition Dev Hub creates **6 a day**;
- the same Dev Hub also has a daily API cap, and a full walk gets close to it. `TotalRequests Limit
  exceeded` mid-Level-2 means waiting for the reset, not a bug.

Both limits are documented in Lab 1.2's "If it goes wrong", which is itself something to verify.

## 4. Three passes per lab

Do them in this order, for one lab at a time. Finishing the walk and then reviewing the text is how
the last two runs let stale screenshots through: by then you know the product too well to read the
lab as a beginner.

### Pass A: read it as a learner, from the published site

Fetch the lab's URL, not the markdown in the working copy. The published page is what a learner
reads, and the two differ whenever the course working copy is ahead of `main`. The URL of each lab is
in `training-manifest.json`.

**The site remembers a language, so the browser used for this pass can start lying to you.**
Clicking the flag in the header once writes `course-language` for a year, and from then on every
English URL opened in that browser lands on its French twin before it is painted. Two ways out,
and the first is the one to use: put `?lang=en` on the URL, which pins that page and resets the
preference. Otherwise clear the cookie for the site. A redirect you did not expect is worth a
second of doubt: read the address bar before concluding that a lab links to the wrong page.

Ask, of each step: is every term defined before it is used; does the step say where to click, not
just what to achieve; is a precondition stated that the previous lab did not deliver; does the "If it
goes wrong" section cover what can actually go wrong here.

### Pass B: do it

Every step, in order, at the highest fidelity that can do it (section 2). Do not skip a step because
you know it works. Do not fix the environment silently: if a step needs something the lab did not
tell the learner to do, that is the finding.

Then the lab's own check, which is what the learner clicks:

```bash
node scripts/training.mjs check --level 1 --lab 4      # Training > Check my work
node scripts/training.mjs status                       # Training > Where am I?
```

A check that passes while the lab is broken is itself a finding: the rules in
`scripts/verify/rules.mjs` are too loose. A check that fails on correct work is the same in reverse.

### Pass C: look at the images

```bash
node scripts/review-lab.mjs 1.4
```

It prints, for each image in reading order, the file to open, the pill numbers drawn on it, the pill
numbers the surrounding text refers to, and that text. **Open every image** with the Read tool and
compare it to what the product did in pass B.

Since the labs moved to the step template (Goal, Do, Why, You should now see; course #211), many
pills are cited in the **Why** or **You should now see** block under the picture, which
`review-lab.mjs` does not count as part of the step: it prints `MISMATCH: shows N which the step
never mentions` for them (seven pictures of Level 1 on 2026-10-31, `work-new-completed` among
them). `scripts/verify/check-pills.mjs` in the course is the judge; read the blocks below the
picture before calling a MISMATCH a finding.

What has actually gone wrong here before, none of it caught by a number check:

- a panel that has since gained or lost a column, or moved a button;
- a screenshot carrying story names or numbers from an older run, while the text uses today's;
- a red cross or an error banner from the run that took the shot;
- the side bar showing a view that lab never opened, because a capture before it left it there;
- a shot of the Extensions view, which has no marketplace access in that VS Code and renders an
  error.

A stale screenshot is regenerated with the harness, never edited by hand:
`node scripts/build/shots.mjs --lab 1.4` in the course repository, then the pills. The rules and the
traps of that harness are in the `training-update` skill; do not rediscover them here.

### When the products were released since the last walk: retake everything, then look at what moved

Reading 140 pictures one by one against a product that changed is how stale ones get through. After
a release of sfdx-hardis or of the extension, do it the other way round (2026-10-05):

1. `node scripts/build/shots.mjs --all --kind vscode` in the course, on a branch. About twenty
   minutes, no window on Windows. It retakes every VS Code picture with the extension built from
   `../vscode-sfdx-hardis`, so pull that clone first.
2. Compare each raw picture with `git show HEAD:<file>`, pixel by pixel (PIL `ImageChops.difference`,
   the share of pixels that moved and their bounding box), and write old and new side by side.
   Everything moves a little when VS Code or the side bar changed, so sort by share and open the
   side by side sheets from the top: a picture that lost its dialog reads 60%, a re-rendered one 5%.
3. Open the **annotated** pictures four to a sheet and check each pill against its step. A pill
   spec is in percentages of the picture, so a panel that gained a row moves every box under it.
4. Re-pin in `labs/_assets/annotations.json`, redraw with `annotate.mjs`, open again.

Three things that run found, none of which a green harness says:

- **A capture that clicks at a fixed height goes blind when a panel gains a header.** The four
  action editor pictures showed the list with no dialog, because the Pull Request window gained its
  path bar and the rows moved up by thirty pixels. Same for the rows the Metadata Retriever picture
  ticks (`retrieverRows` in `scripts/build/mocks.mjs`).
- **`.shot-gates.json` does not know every picture.** `shots.mjs` prints them as UNKNOWN and takes
  nothing: `pipeline-config-user-stories` (gate of the same name, the file the lab uses is its
  `-top` capture), and the three of the action recovery variant
  (`SFDX_HARDIS_DOC_SCREENSHOTS_ACTION_RECOVERY=true` plus two click points nobody recorded).
- **`shots.mjs` leaves the extension on its tsc build.** Run `yarn dev` in the extension before the
  next lab driver run, or every `sf` call costs 38 seconds again.

The GitHub pictures follow the fork. A new fork means new Pull Request numbers and a new branch
rule id: point `labs/_assets/web-captures.json` at the Pull Requests of the walk as each lab
produces them (the check, the comment, the merge box, the failed check, the flow diff, the files
tab, the deployment actions, the promotion), and read the rule id with `gh api graphql`,
`branchProtectionRules { databaseId pattern }`. The improved release notes picture of Lab 3.5 is a
written example: its capture looks for a Pull Request description titled *Promotion 2026-09 to UAT*.

Three more of 2026-10-08, from the outside world rather than the products:

- **GitHub remembers the last merge method of the repository.** A fork that squash-merged once shows
  "Squash and merge" on the button of the next Pull Request, where a learner's first one reads
  "Merge pull request". The `github-pr-merge` and `github-pr-merge-squash` captures pick
  "Create a merge commit" in the menu first (nothing is merged) so the picture is the learner's.
- **GitHub reorders the checks.** Mega-Linter is now listed above Simulate Deployment, which moved
  the pills of `github-pr-checks` onto the wrong rows. Check the order against the lab text.
- **Salesforce restyles Setup.** The Object Manager crop of Lab 1.4 came out cut off: the clip in
  `labs/_assets/salesforce-captures.json` had to be set again. The validation rule crop of Lab 3.7
  too (x 12, y 150, 1696 x 850 since 2026-10-08). Take a `--full` capture first, read the
  coordinates on it, then set the clip and the pills. Take Setup pictures in an org whose user is
  English: the scratch orgs always, the Developer Edition orgs since `init` and `seed` set it
  (2026-10-12).
- **`capture-web.mjs` can print nothing and write nothing** (2026-10-08): the first capture after a
  `url` change came back silent, and `annotate.mjs` then said "all current" over the old picture.
  Pass `--force`, and read the `<name>.png <url>` line it prints before opening the picture.
- **Somebody else's script can hold the CDP Chrome** (2026-10-08): a `scripts/xwiki/publish-docs.mjs`
  of another session had a tab open on 9222, and every `connectOverCDP` hung after *ws connected*,
  even after that process ended. Closing its tab with `/json/close/<id>` freed the attach. Never
  kill a process you did not start; wait for it, then close the tab it left.

## 5. Level 1, seven labs

The pipeline and the contributor loop. Nothing else in the course works if this level does not.

| Lab | What it is                      | Driven by                                        | Proves                                                                      |
|-----|---------------------------------|--------------------------------------------------|-----------------------------------------------------------------------------|
| 1.1 | Install the tools               | Nothing to run: read it, check the 8 screenshots | The install page still matches the marketplace and the Setup panel          |
| 1.2 | Dev Hub, scratch orgs, pipeline | `training.mjs init`                              | The fork, the three scratch orgs, the branches, the secrets, the protection |
| 1.3 | Start a User Story              | `panel.mjs ... hardis:work:new`                  | The branch, its prefix, the story name rules                                |
| 1.4 | Build a custom field            | The browser, in Salesforce Setup                 | The field, both permission sets, the layout                                 |
| 1.5 | Retrieve, commit, publish       | `panel.mjs ... hardis:work:save`                 | Metadata Retriever, the commit, the push                                    |
| 1.6 | Pull Request, check, merge      | `gh pr create`, then `prflow.sh <pr> squash`     | The deployment check job, the merge, the deploy to integration              |
| 1.7 | Capstone, on your own           | The whole loop again, unaided                    | That a learner can repeat it without the step by step                       |

Level 1 at browser fidelity, since 2026-10-12 (the helpers are in `scripts/walk/` of this skill,
and all but `ps-grant.mjs` and `page.mjs` log their steps, carry a watchdog and exit):

- **`init` on a deleted fork takes eight minutes**, and the Actions banner is clicked while it
  waits: `banner-wait.mjs` polls `gh api repos/<fork>` and clicks the button whose text starts with
  *I understand my workflows* about fifteen seconds after the fork appears. The push of step 7 then
  starts a Process Deployment run, which is the proof that Actions really run.
- **Lab 1.4 steps 4 and 5 are clickable**: on the record page, `button[title="Edit <label>"]` is
  the pencil, `input[name="<Field__c>"]` the box and `button[name="SaveEdit"]` the Save
  (`l14-record.mjs`). No Apex needed for the three values.
- **Lab 1.6 step 1 is clickable**: open the compare URL `work:save` prints
  (`/compare/integration...<branch>?expand=1`), read the base repository, the prefilled title and
  the template, fill `pull_request[title]` and `pull_request[body]`, and click the **visible**
  submit button: the first `Create pull request` button of the page is hidden (`pr-create.mjs`).
  A script that throws leaves its tab open: close it through `/json/close/<id>`.
- **Lab 1.7's list view is clickable** with role locators, which pierce the Lightning shadow DOM
  (`l17-listview.mjs`, `l17-lv2.mjs`): **List View Controls** > **New**, the *All users can see
  this list view* radio, the **Filter by Owner** card then **Done**, **Add Filter** with three
  comboboxes, **Select Fields to Display**. The filter popup and the panel both have a **Save**
  button: save the popup first. Never press Escape in the popup, it drops the filter. The retrieved
  XML is the same as the file earlier runs deployed.
- **Lab 1.4 step 2 and Lab 1.7's field are clickable** with `l14-field.mjs` (2026-10-16): Fields &
  Relationships, **New** (`button[title="Custom Field"]`), the data type radio found by its
  `label` text, details, the Visible header box clicked twice, the layout page, Save. The long
  text type is labelled **Text Area (Long)** in the wizard, not "Long Text Area". It logs how many
  Visible boxes the FLS screen arrived with (19 of 23 that day), which is a sentence of the lab.
- **The lab driver's log does not carry the command's output** (2026-10-16): only the questions
  and the answers. To compare what `init` prints with the eight steps of Lab 1.2, run it a second
  time headless (`walk/panel-node.mjs -- scripts/training.mjs init`, under 3 minutes when
  everything exists), which also proves the lab's "running it twice is harmless".
- **A reset fork keeps counting Pull Requests**: the first one of a walk after a reset is the
  next number after the last run's (#44 on 2026-10-16), never #1. Only a deleted fork starts at #1.
- **Read the MegaLinter comment of the first Pull Request, not only its colour.** It lints the
  whole course, so a lab defect shows up there: on 2026-10-16 markdownlint warned on a `# 65`
  line of Lab 3.10 that a reflow plus `markdownlint --fix` (MD018) had turned into a heading.
  Every learner's Pull Request carried that ⚠️ line until the course was fixed.
- **The picture retake can run while the orgs are torn down**: the teardown is CLI calls, the
  retake is one hidden VS Code. Three captures are flaky and need a second `shots.mjs <name>`:
  the two Metadata Retriever ones (org combo reading *Select an Option*), and
  `promotion-create-conflict`, which twice came back with its fourth answer cut off inside the
  full batch: taken alone (`shots.mjs vscode/promotion-create-conflict`) it is whole, because the
  test captures a fixed 1.5 s after the prompt and a loaded machine needs more. `backpromote-loading` stops at its third step: keep the previous one.

Level 1 notes that previous runs settled:

- The contributor loop the course teaches is **New User Story, then Commit changes (Metadata
  Retriever), then Save/Publish**. `hardis:work:save` has no component picker, and its "pull my
  latest updates" answer needs source tracking, which free Developer Edition orgs do not have. A lab
  that says otherwise sends the learner into a failure that reads like a broken tool.
- Lab 1.4 creates the field **not required** on purpose: Salesforce refuses field permissions on a
  universally required field, so a required field would make the permission set step impossible.
- Lab 1.6's Pull Request is squash merged. Feature Pull Requests are squashed, and so are the
  configuration ones (Lab 3.1's `features/US-050-...`, the `config/pipeline-...` branch of **Publish
  my pipeline configuration**); promotions and retrofits are merged. The **How to merge** line of
  the green check comment says which, and the lab text must say the same.
- After rebuilding an org while a Pull Request is open, press **Update branch** before re-running the
  check, or the job replays the old merge ref.

## 6. Level 2, nine labs

The failures a contributor meets after the easy stories. Teammate branches and Pull Requests come
from `Training > Simulate my teammates` (`node scripts/training.mjs simulate`), never from you
opening them by hand: what the simulator produces is what the lab describes.

| Lab | What it is                             | Driven by                                                                            |
|-----|----------------------------------------|--------------------------------------------------------------------------------------|
| 2.1 | Backpromote                            | `panel.mjs ... hardis:work:backpromote`; the `backpromote` skill covers the protocol |
| 2.2 | A missing dependency breaks the deploy | `work:new`, `work:save`, then the failing check job                                  |
| 2.3 | Fix records with an Apex action        | A deployment action; the fix must be `Database.Batchable`, never a loop over a query |
| 2.4 | Reference data and a batch             | `hardis:org:data:import` and two deployment actions                                  |
| 2.5 | Code quality and Apex coverage         | The quality gate job on the Pull Request                                             |
| 2.6 | Permission sets and profiles           | `work:save`, and a grant that disappears                                             |
| 2.7 | A merge conflict with a teammate       | `simulate`, then the conflict resolved in `$RUN`                                     |
| 2.8 | Recover from the wrong metadata        | `hardis:work:resetselection`, which resets the commits                               |
| 2.9 | Capstone                               | Everything at once                                                                   |

- Level 2 **updates flows that already ship with the app** (`Installation_Crew_Warning`,
  `Installation_Close_Check`). A lab that creates one is wrong.
- `.forceignore` and `manifest/package-no-overwrite.xml` belong to Level 3 (Labs 3.4 and 3.6). They
  must not appear in Level 2.
- `hardis:work:resetselection` resets the **commits**: a soft reset, a restore of `manifest/`, and
  `canForcePush`. There is no stored list of ticked items, and no screen that shows one.

Level 2 straight after Level 1, with no **Reset this level**, since 2026-10-12 (helpers in
`scripts/walk/` of this skill):

- **It works as written.** The backpromote window is Romain's Pull Request alone, the teammate
  stories are patches applied to the permission set and the layout as they are that day, and the
  Lab 2.7 conflict is the lab's snippet character for character. Pull Request numbers follow on
  from Level 1's, and the action files are named after them (`.sfdx-hardis.5.yml`, `.7.yml`,
  `.15.yml` that day): Level 3's promotions collect them by those numbers.
- **The Object Settings edit page has stable id suffixes** (`l24-grant.mjs`):
  `tab_available_ck`, `tab_visible_ck`, `obj_perms_data_table:0:olp_check` (0 Read, 1 Create,
  2 Edit), then the field rows. A `tr` filtered on a cell reading *Read* also matches the outer
  layout row, whose first checkbox is the tab's **Available**: the grant then saves a tab setting
  and no object permission. Prove with `ObjectPermissions` and `PermissionSetTabSetting`.
- **A manual step is ticked in the browser** (`gh-tick.mjs`): on the Pull Request page,
  `li.task-list-item` filtered on the label of the step, its `input[type=checkbox]`, one click.
  The first match is the box of the Deployment Actions comment.
- **The Metadata Retriever's Auto mode retrieves a Profile with** `sf hardis mdapi read -m
  "Profile:Helios Crew" --target-org helios-dev --active-only --agent --ignore-errors --json`.
  `sf project retrieve start -m Profile:...` brings a different, shorter file, and Lab 2.6 is
  about the long one.
- **A throwaway project deployed to a tracked scratch org answers *1 conflicts detected*.** It
  has no local tracking of its own: pass `--ignore-conflicts`.
- **A teardown leaves `SourceMember` rows of deleted fields that are not marked obsolete.** The
  select-all retrieve of Lab 2.8 reports them as *cannot be found* and carries on.
- **`helios-integration` shows the 12 Crew Capacity records under Recently Viewed** only because
  the CI user is the scratch org user the walk opens the org with. No **All** list view travels
  unless the walk retrieves `ListView:Crew_Capacity__c.All`.

Level 2 at browser fidelity, 2026-10-16 (helpers in `scripts/walk/`):

- **Lab 2.2's checkbox field** is `l22-field.mjs`: Checkbox, the Visible header cleared, one
  profile ticked, every layout unticked. On the layout screen the first checkbox is the header of
  the column: unticking it unticks the rows.
- **Lab 2.3's Required** is `l23-required.mjs`. Salesforce opens its *Potential Integration
  Impact* modal **when the box is ticked**, over the form: click its **Confirm** first, or the
  Save click is intercepted by the overlay and times out.
- **`l14-record.mjs` types into the field the label names** since 2026-10-16. It used to type into
  `Panels_Required__c` whatever label was given: "Crew Size" 2 went into Panels Required. With a
  picture argument it also captures the error box of a refused save (`<shot>-error.png`).
- **Deliverability is read with `deliv-read.mjs`**: the access level is a `select` of the
  classic iframe, so a regex on the page text finds nothing.
- **`sfshot.mjs` needs `MSYS_NO_PATHCONV=1` when the path has no `?`**: `/lightning/setup/...`
  becomes a Windows path and Salesforce answers *Invalid Page Redirection*. A path with a query
  string happens to survive.
- **Recent Changes of the Metadata Retriever leaves out `LightningComponentResource`.** A
  script that picks "the twenty newest rows" from `SourceMember` must leave it out too, and
  `sf project retrieve start` refuses that type anyway (*Missing metadata type definition*).
- **Prove a Profile against an org with the whole package, never the file alone**:
  `sf project deploy start --manifest manifest/package.xml --dry-run --test-level NoTestRun`. The
  file alone fails on the tabs of objects the package brings (`no CustomTab named
  Crew_Capacity__c`). Loop it, removing the block each error names: one name per deployment.
- **The two "new org" layouts follow the scratch org that was created last.** `helios-dev`,
  recreated on 2026-10-12, had `ContactPointOttSvc` and `SecurityDefenseActionEventStore`
  layouts that `helios-integration` lacked, so Lab 2.6's own Pull Request went red on them. A
  learner's three scratch orgs come from one Lab 1.2 and meet it at Lab 3.1 instead. `SELECT Name
  FROM Layout WHERE TableEnumOrId IN ('ContactPointOttSvc','SecurityDefenseActionEventStore')`
  (tooling) on each org says who has them.
- **Accept Incoming on each conflict** of the merge editor is `git merge-file --theirs` on the
  three stages, not always the whole incoming file: compare the two before replacing a click
  with `git checkout --theirs`.

Level 2 at fidelity 3 for every Setup step, 2026-10-31 (under 2 GB free, no Chrome):

- **The Level 3 start branch is the end state of Level 2.** `git fetch upstream
  training/start-level-3` and keep the commit under a private ref (`git update-ref
  refs/e2e/l3start <sha>`): its flows, fields, objects and permission set blocks are what the
  Setup steps of Labs 2.2 to 2.9 produce. Deploy them from a throwaway project
  (`--ignore-conflicts`), then retrieve from the org as the lab says, so the commit still comes
  from the org. Three differences to expect: the Lab 2.2 flow also changes the description of the
  `Crew_Too_Small` decision (the flow diff comment reads 6 properties, the picture 5); the Lab 2.7
  flow is the resolved one, so "your change alone" is that file minus `Crew_Over_Cap` and
  `Bring_Crew_Back_To_Cap`; the start state has no `Handover_Item__c` tab, which Lab 2.9 asks
  for: write it (`customObject` true, any `motif`).
- **Field security as a learner sets it is a `FieldPermissions` row** on the permission set the
  Profile owns (`SELECT Id FROM PermissionSet WHERE IsOwnedByProfile = true AND Profile.Name =
  '...'`). The Auto retrieve of the Profile (`sf hardis:mdapi:read --active-only`) then carries the
  grant, although `SourceMember` lists no Profile row for it.
- **Foreign metadata in `helios-dev` reaches the whole Profile of Lab 2.6** (see L1-E1). A
  `Helios Crew` retrieved whole names the layouts and tabs of `Energy_Contract__c`, `Meter__c` and
  `Meter_Reading__c`, which no other org has: the Pull Request went red on *no CustomTab named
  Energy_Contract__c*, the first of six blocks. Compare in one pass rather than one deployment
  each: `sf org list metadata -m CustomTab` and `-m Layout` on `helios-integration`, against the
  `<tab>` and `<layout>` lines of the file. Removing the blocks on the story branch is the lab's own
  troubleshooting, and the check went green.
- **The Apex Tests card reads Failed on `helios-dev`** because of a foreign test,
  `MeterReadingAfterSaveFlow_Test`, which needs the flow version deleted to let the Level 1
  teardown pass. The course's classes all pass; read the class rows, not the outcome.
- **MegaLinter's robot commit takes the checks off the head of the Pull Request** (Lab 2.4,
  `export.json` without its last line). A loop that waits for the head's checks then spins on an
  empty list: fetch, pull the `chore(megalinter): apply linters fixes` commit as the lab says, and
  push. In the capstone, an action committed and published before MegaLinter ends on the first
  push leaves the two runs queued one behind the other: pending is not missing.
- **A Git Bash heredoc eats the backslashes of a regular expression** (`\\s` reaches node as
  `s`) and the replace silently matches nothing. Write a script that holds a regex with the Write
  tool.

## 7. Level 3, eleven labs

The release manager. This is the level where the course touches the orgs and the repository hardest.

| Lab  | What it is                           | Driven by                                                                                         |
|------|--------------------------------------|---------------------------------------------------------------------------------------------------|
| 3.1  | Configure the pipeline to production | `scripts/auth.mjs <org> <branch> <urlRegex> <targetRegex>`, once per new branch, then the secrets |
| 3.2  | Review and merge a contributor PR    | `simulate`, then review and `prflow.sh <pr> squash`                                               |
| 3.3  | Read the deployment log              | The job log of the merge, and what `.forceignore` hides from it                                   |
| 3.4  | Three colliding Pull Requests        | `simulate`, then a merge order chosen and defended                                                |
| 3.5  | Promote to UAT, write release notes  | The `+ PR` chip of the DevOps Pipeline, `hardis:doc:release-notes`                                |
| 3.6  | Release to production, DORA          | The promotion into `main`, `hardis:doc:dora-report`                                               |
| 3.7  | Hotfix and retrofit                  | A hotfix from `main`, then the retrofit into `integration`                                        |
| 3.8  | Monitor production                   | `scripts/mon.mjs`, in a repository of its own                                                     |
| 3.9  | Project documentation                | `hardis:doc:project2markdown`                                                                     |
| 3.10 | Promotion branches                   | Five `simulate` stories, `hardis:project:promotion:create` with one conflict, a retrofit          |
| 3.11 | Capstone: a weekly release cycle     | One story all the way through, four promotions                                                    |

The role split is the point of this level, and it is easy to break by being helpful:

- **The release manager never opens a feature Pull Request.** Contributors do. In Level 3 the
  teammates (Sofia, Marco, Amina) come from `Simulate my teammates`, and the release manager reviews
  and merges their work.
- The release manager opens only the **promotion** Pull Requests, `integration -> uat -> preprod ->
  main`, from the DevOps Pipeline `+ PR` chips. The release notes go in the promotion Pull Request
  description.
- Their own configuration (`config/.sfdx-hardis.yml`, `config/branches/`, `.forceignore`,
  `manifest/package-no-overwrite.xml`) goes to `integration` through **Publish my pipeline
  configuration** (`node scripts/training.mjs publish`), which opens a Pull Request. **Nobody pushes
  to a major branch.**
- Pull Request titles say "Release" only into `main`, and "Promotion" otherwise.

**`work:new` sets the default org to the one of the story's branch.** After Lab 3.7's or 3.10's
retrofit the default is `helios-dev` again, which is why Labs 3.6 and 3.11 say to set `helios-prod`
before the DORA report. Skip that line and the report reads a scratch org with no history
(2026-09-25).

**`Reset this level` into Level 3 leaves the Level 2 deployment actions behind** (2026-10-08). The
start branch holds the Level 2 stories as one commit, and their action files keep the numbers of
the maintainer's Pull Requests (`scripts/actions/.sfdx-hardis.26.yml`, `.28.yml`, `.37.yml`). A
promotion collects `.sfdx-hardis.<N>.yml` only for the Pull Requests it carries, and no Pull Request
of the fork has those numbers in the window: the promotion to `uat` comes back green at once, with
no deliverability checklist, no crew capacity data and no nightly job, in `uat` and in every org
after it. Lab 3.5 says so in its "If it goes wrong" since then. To walk Labs 3.5, 3.6 and 3.11 as
written after such a reset, give the actions an owner before the first promotion: one `E2E ONLY`
Pull Request into `integration` that removes the three files and adds them back as
`.sfdx-hardis.<its number>.yml` (create the Pull Request first, then commit the file named after
it), ticks its deliverability box for `integration`, and is merged. Its number is newer than the
Level 3 stories, so its actions run after theirs: in `uat` the crew capacity batch of US-062's fix
ran before the crew size backfill and failed on *Required fields are missing: [Crew_Size__c]*.
Recover as Lab 3.3 teaches (`action:run` the backfill, answering yes to *Run it anyway*, then retry
the batch with *Run all the next actions*), then re-run the deployment job. A learner who walked
Level 2 never meets this: their Level 2 Pull Requests are older.

**`auth.mjs` and `mon.mjs` finish in one pass now** (2026-10-08): the first run of Add/Configure Org
and of Install Org Monitoring no longer stops after switching the default org. When a branch must
merge into nothing (`main` in Lab 3.1), give `auth.mjs` a target regex that matches no branch name:
an empty one ticks them all.

**`action:run` asks two questions a learner on the right branch never sees**: *The org is linked to
branch uat, but you are on branch integration ... Continue?* when the clone is not on the org's
branch, and *This action was stopped because ... is still failed in uat. Run it anyway?* for an
action a failure stopped. Both are fair; answer them in the `panel.mjs` rules.

**A Remote Site Setting cannot be edited through the Tooling API**: `sf data update record
--use-tooling-api -s RemoteProxy` reports nothing and changes nothing. Lab 3.5's test URL in
`helios-uat` is a metadata deploy of the remote site file from a throwaway project.

**The course and the CLI release in two steps, and the site publishes what `main` of the course
says.** On 2026-09-26 Lab 3.8 on the course's `main` described the deployment repository question
and the `AGENTS.md` of the backup (CLI #2241), which were in the beta and not in the released 8.10.0.
The walk ran the local linked CLI, so the question was asked, and the monitoring job ran the released
image, so no `AGENTS.md` was written. Compare a lab's claims with `git merge-base --is-ancestor <commit>
v<latest>` before reporting it as broken, and release the CLI before the course Pull Request that
describes it publishes.

**The Developer Edition orgs spoke French until 2026-10-12**, when `init` and `seed` started
setting their user to English. An org whose user is still French shows it: its Setup pages read
*Écraser*, *Restaurer*, *Tous les
e-mails*, and a deployment error reads *Une relation enfant portant le nom ... existe déjà*. A CDP
script that matches English labels reports nothing to do there; match on link targets or element
names instead.

Lab 3.8 runs in a **second repository**, the monitoring one, with its own secrets
(`scripts/mon.mjs` then `scripts/setsecrets-mon.mjs`). Two things about its first run:

- **It is supposed to report `ActiveScratchOrgs`, 3 of 3 at 100%**, and the lab names that limit in
  advance and builds its triage exercise on it. Do not go fixing it. Since 2026-10-16 the run stays
  **green** with that finding (a monitoring job that ran to its end is green, the lab says so); a red
  Monitoring job is now a real failure.
- **Read the first lines of each step anyway.** "dubious ownership" inside the container has twice
  hidden a real defect behind a green-looking job: once a backup that silently never committed, once
  (2026-09-21) a `git pull` that ran before `safe.directory` was set and so never refreshed the
  branch. Both were in `defaults/monitoring/.github/workflows/org-monitoring.yml`, and both printed a
  reassuring fallback message. Check what the run actually did, not what it reported.

Level 3 straight after Level 2, with no **Reset this level**, since 2026-10-12 (helpers in
`scripts/walk/` of this skill):

- **The promotions work as written on the released image, with no `E2E ONLY` Pull Request**,
  on a Profile cleaned by a rule that was reverted afterwards: the path with the whole Profile and
  the final fix (next bullet but one) has not been walked yet. The Level 2
  action files carry the fork's own numbers, so each promotion collects them: `uat`, then
  `preprod`, then `main` stop red once on the deliverability step, and go green after the box is
  ticked (`gh-tick.mjs <fork> <pr> "Set Email Deliverability"`, then `gh run rerun`, then
  `promo.sh <pr> <target>` with no `tick`). The post-deployment actions then run in the order of
  the Pull Request numbers, which is the lab order, so the backfill runs before the batch.
- **A Profile retrieved whole in Lab 2.6 stopped the seed of the two Developer Edition orgs**
  (2026-10-12). It names the page layout and the tab of every object of the org it came from, and
  an org that lacks one refuses the whole Profile. Three things made the orgs differ, and only a
  walk with no reset meets them, since the reset path never publishes that Profile:
    - **Features.** A scratch org comes with Field Service
      (`FieldServiceSettings.fieldServiceOrgPref`) and the Thanks badges
      (`WorkDotComSettings.enableWorkThanksPref`) on, a Developer Edition org with both off: 92
      layout assignments and 194 tabs with both on, 59 and 135 with both off, on the same org. `config/project-scratch-def.json` switches both off, and `init` does it
      once in the scratch orgs that already exist (`alignScratchOrgs`). Retrieve the two
      `Settings` from both orgs to compare when a new one shows up.
    - **Language.** Salesforce names the layouts it creates in the language of the user at work,
      not in the one of Company Information: `Présentation Crew Capacity` against
      `Crew Capacity Layout`. `init` and `seed` set the user to English (`workInEnglish`). A
      layout created before that keeps its French name until the object is deleted and deployed
      again, which the teardown does.
    - **Age.** A scratch org created today has layouts for `ContactPointOttSvc` and
      `SecurityDefenseActionEventStore` that orgs created three weeks earlier do not have, with
      the same objects. No setting covers that one: it is the case the troubleshooting entry of
      Lab 2.6 is for (delete the `<layoutAssignments>` block in a Fix story). Whether a Developer
      Edition org signed up the same day has them is not known.

  Do not clean the Profile with `cleanXmlPatterns`: the maintainer refused that fix. Salesforce
  reports one missing name per deployment, layouts before tabs, so the whole extent takes a loop:
  dry-run the Profile alone, remove the block the error names, again. Alone means a throwaway
  project whose `force-app` holds that one file
  (`sf project deploy start --source-dir force-app --dry-run -o helios-prod` from that folder, 20
  seconds a turn); from the learner clone the same command validates the whole project. The
  Profile to test is the one the Metadata Retriever writes, which
  `sf hardis:mdapi:read -m "Profile:Helios Crew" --active-only --target-org helios-dev --output-dir <folder> --agent`
  gives; `sf project retrieve start` gives another list.
- **GitHub asks to confirm access (sudo mode) before it saves a branch rule or a secret**, with
  GitHub Mobile, a passkey or an emailed code. A walk cannot answer it: Lab 3.1 step 2 (New
  branch) is clickable over CDP (`l31-branch.mjs`), step 3 is clickable up to the Create button
  (`l31-rule.mjs`) and then falls back on the lab's own `gh api` call, and the secrets go
  through `gh secret set`.
- **Creating `preprod` starts a deployment job that deploys nothing.** The course workflow skips
  its deployment step while the branch has no org, the run is green, and DORA counts it: `preprod`
  reads one deployment more than it had.
- **Start `promo.sh` once, and never with `&` inside a tool call.** The shell that started it goes
  away and the script lives on: a second one then finds the Pull Request merged and prints
  *MERGED, but no deployment job started*, which is false.
- **A picture of a state that is gone needs a Pull Request of its own.** The Deployment Actions
  comment of Lab 2.4 is pending in `integration` only until US-026 is merged. To take it again
  later: a branch from `integration` carrying a copy of the action file under the next Pull
  Request number and new ids, a Pull Request titled `E2E ONLY`, the capture once its check
  stopped red, then close it without a merge and delete its branch.
- **`web-captures.json` names Pull Requests of the fork the pictures were taken from.** A fork
  created by `init` starts again at #1, so those URLs point at other Pull Requests or at nothing:
  set the `url` before a capture, and do not read them as today's numbers.
- **`promotion-create-conflict` is right when taken alone** (`shots.mjs
  vscode/promotion-create-conflict`). Inside the full batch the test captures 1.5 s after the
  prompt and the panel has not finished scrolling on a loaded machine.
- **Lab 3.8, the email of the first run.** Give the job an address (`gh secret set
  NOTIF_EMAIL_ADDRESS` on the monitoring repository) and a severity in the `.sfdx-hardis.yml` of
  the monitoring branch, which is what **All** writes. `notificationConfig` is a **list**: one
  `- key: ORG_LIMITS` with `notifications.email: log`. As an object keyed by type, the backup job
  stops with `entries.some is not a function`. Commit and push before the run. Proof that it left: the
  Monitoring job logs `[EmailProvider] Sent email to ***` after `Handling notification of type
  ORG_LIMITS`, and `sf org list limits -o helios-prod` shows `SingleEmail` one lower. A second
  email, `DEPLOYMENTS`, leaves when a deployment failed in the org that week. Nothing proves the
  mailbox: say so. The limits table is printed twice in the log (the failed command is replayed),
  which is one run and one email, not two.
- **`Check my work` reads git only.** A deployment that fails after the merge leaves the lab OK. Read
  the result of each deployment job too, down to `main`.
- **The daily API limit of a Developer Edition org** (15000 calls) runs out in a night of teardown, seed
  and deployments: `TotalRequests Limit exceeded`. Run the job again an hour or two later.
- **A slow `sf` starts with the manifest.** A linked working copy without `oclif.manifest.json`
  makes each `sf` command take 30 to 60 seconds, and the driver gives up after two minutes.
  `npx oclif manifest` before the walk, delete the file after: a stale one hides new commands.
- **The deliverability driver of Labs 3.5 and 3.6 finds no form** in a Developer Edition org since
  2026-12. Read the setting with Apex (`Messaging.reserveSingleEmailCapacity(1)` passes with *All
  email* only) and say the page was not clicked.
- **A Developer Edition org can ask for a password change** at the first browser login of the
  night. Do not choose one for the user: the clicks in that org are not covered.
- **With `delete_branch_on_merge` on, GitHub deletes the head of every merged Pull Request except
  a protected one.** The four major branches stay after each promotion; teammate, fix, retrofit,
  `config/pipeline-...` and `promotion/...` branches go. No Level 3 step needs one afterwards:
  `simulate` reads `integration`, the retrofits merge `origin/main` and `origin/preprod`, rule
  3.10 finds the promotion in the history of `preprod`. The clone stays on a branch that no longer
  exists on the fork until the next **New User Story**, which does not mind.

Level 3 straight after Level 2, Labs 3.1 to 3.6, on 2026-10-16 (helpers in `scripts/walk/`):

- **The whole Profile of Lab 2.6 goes to production as written**, once Lab 2.6 removed the
  layouts only its scratch org had: both seeds of Lab 3.1, then the promotions to `uat`,
  `preprod` and `main`, all green, no cleaning rule.
- **One username can carry two aliases on the workstation.** `helios-preprod` and `DevHub` were the
  same org, and the org list of Add/Configure Org shows one alias only, here `(DevHub)`:
  `auth.mjs helios-preprod ...` then stops on "No choice matching". Pass the alias the list shows
  (`sf alias list` says which). A learner has one alias.
- **Step 7 of Lab 3.1 is readable over CDP** (`l31-policies.mjs <org> <app> <profile>`, which
  reads **App Authorization** and **App Policies > Selected Profiles** and fails when the profile
  is not selected): the External Client App list
  and the app page sit in frames and shadow roots, so only `getByText(app, { exact: true })`,
  searched in every frame, finds the link. Two first drafts threw and left their tabs open, and
  the next attach hung: every new helper closes its tab in `finally`.
- **Deliverability is set over CDP** by `deliv-set.mjs <org>`, which leaves an org that already
  reads *All email* alone. A teardown does not undo that setting, so on orgs of an earlier walk the
  promotions of Labs 3.5 and 3.6 still stop red until the box is ticked, with nothing to click in
  the org.
- **A fork that was reset rather than recreated keeps its Actions runs and its Pull Requests.**
  DORA reads them all: on 2026-10-16 `main` read 0.4 deployment a week after one release, from the
  releases of the 10-12 walk. Compare the shapes of Lab 3.6, not its numbers, unless the fork is
  new.
- **Tickets travel with the commit, not with the branch.** A squashed feature whose single commit
  message has no `US-nnn` loses its ticket once GitHub deletes the branch: the promotion comment of
  Lab 3.5 counted 16 tickets without US-050 (fixed in Lab 3.1, which now commits as US-050).

Level 3 straight after Level 2 at fidelity 2 and 3, 2026-10-31 (under 2 GB free, no Chrome):

- **Developer Edition orgs have no layout for `ContactPointOttSvc` and
  `SecurityDefenseActionEventStore`** although they have both objects; the scratch orgs have both
  layouts. A whole `Helios Crew` from Lab 2.6 names them, and the seed of `helios-preprod` stopped on
  the first. This answers the "Age" question above: a Developer Edition org does not get them. It is
  row 3 of Lab 2.6's table, so the fix is a **Fix** story deleting the two `<layoutAssignments>`
  blocks. Compare in one pass with `sf org list metadata -m Layout` on both Developer Edition orgs
  against the `<layout>` lines of the Profile, and validate with the seed's own command plus
  `--dry-run` before publishing.
- **The seed runs on the branch you are on.** Seeding before Lab 3.1 step 4 means seeding from
  `integration`; seeding from a story branch deploys that branch.
- **The org list of `work:new` at Level 3 has no `helios-dev` line.** **Current org** is
  `helios-prod` from Lab 3.1 on (Add or Reconnect a Major Org sets it as the default). The retrofit
  stories of Labs 3.7 and 3.10 reach `helios-dev` with **Scratch org** then **Reuse scratch org
  helios-dev**: `panel.mjs` rules `{"q":"Salesforce org do you want to work in","choice":"Scratch
  org"}` and `{"q":"Select a scratch org for branch","choice":"Reuse scratch org helios-dev"}`.
- **The Lab 3.7 retrofit merge of `origin/main` is a fast-forward** when everything in `integration`
  was released: there is no merge commit to make, the branch simply moves to `main`.
- **A private monitoring repository needs GitHub Actions minutes.** On 2026-10-31 GitHub refused to
  start the first monitoring job: *recent account payments have failed or your spending limit needs
  to be increased*, an account billing state, while the public fork ran normally. The checks of
  Lab 3.8 can be run locally instead (`sf hardis:org:monitor:limits`,
  `sf hardis:org:diagnose:unsecure-connected-apps`, with `--agent` and `-o helios-prod`); the backup
  and the email stay not covered. `Check my work` for Lab 3.8 only reads `monitoringRepository`.
- **Never start `prflow.sh` or `promo.sh` with `&` in a tool call**, and expect the first merge of
  a promotion into `main` to be refused while Mega-Linter of the head still runs: the script retries.

### Lab 3.10: the five stories, the conflict, the retrofit

The lab was proven on a synthetic repository (`node scripts/verify/prove-promotion-conflict.mjs`
in the course), never yet against real orgs in this shape. What a walk has to reproduce:

- **Five `Simulate my teammates` stories, merged into `integration` in this order**, each with
  **Squash and merge** before the next is simulated: US-058, US-057, US-059, US-060, US-061. The
  order gives the `uat` window US-061, US-060, US-059, US-057, US-058 from the top. US-059 carries
  `basedOn: us-058-warranty-term` and refuses to build while US-058 is not in `integration`: taking
  it early is the lab's own "If it goes wrong", not a defect.
- **The promotion carries rows 1, 3 and 4** (US-061, US-059, US-057). `promotion:create`
  cherry-picks oldest first: US-057 clean, **US-059 conflicts** on exactly
  `force-app/main/default/layouts/Panel_Batch__c-Panel Batch Layout.layout-meta.xml` and
  `force-app/main/default/permissionsets/Helios_Delivery_Manager.permissionset-meta.xml`, then
  US-061 clean. The `<<<<<<< HEAD` side is empty in both. In the layout, git cuts the block
  mid-element: `<layoutItems>` and `<behavior>Edit</behavior>` sit above the markers, the incoming
  side runs from `<field>Warranty_Years__c</field>` through the whole Supplier row to the
  `<layoutItems><behavior>Edit</behavior>` of the External Id row. In the permission set the
  incoming side is the Supplier grant **then** the Warranty Years grant (alphabetical). Proven
  against real orgs on 2026-09-24; the mock fixture of the editor screenshot was aligned on it.
  Headless, answer the conflict prompt with `commit-with-markers-all` (`panel.mjs` rule
  `{"q":"What do you want to do with","choice":"Recommended"}` or the `--on-conflict
  commit-with-markers` flag), and confirm the pre-ticked selection with
  `{"q":"Select the Pull Requests to carry","value":"__INITIAL__"}` when the button's
  `--pull-requests` flag is passed. Expect the check job of the promotion Pull Request red with the
  marker comment naming the two files.
- **Two resolution routes, and the walk should do the by-hand one** unless a coding agent is part
  of the run: on the promotion branch, in each file, keep the Supplier entry and drop the Warranty
  Years block (the expected results are printed in the lab, step 6). Push, check green, the
  sfdx-hardis comment names the three declared Pull Requests. The agent route pastes
  `hardis-report/promotion-conflicts-prompt-*.md` into a chat; if you run it, keep the agent's commit
  message and diff in the report.
- **Merge without squash, then assert in `helios-preprod`**: Awaiting Parts on Status, Gate Code on
  Installation, Supplier on Panel Batch; no Warranty Years, no Scaffolding Required.
- **Then the retrofit, step 9, is part of the lab**: `work:new` Retrofit `US-059-retrofit`, merge
  `origin/preprod`, the same two files conflict the other way round (integration side holds Warranty
  Years, preprod side nothing): keep the `integration` side, `work:save`, Pull Request into
  `integration` with **zero changed files**, merged. Without it, the capstone's `uat` into `preprod`
  promotion conflicts on those files, which is proven and is why the audit rule 3.10 checks that
  `git merge-tree integration preprod` is clean.
- `check --level 3 --lab 10` must pass right after step 9 and again after Lab 3.11's Thursday.
  Lab 3.11 now also asserts US-058 and US-060 reached `main`.
- **Known on the released CLI**: until a release ships `promotionConflictMarkersIgnoredFiles`
  (PR #2236, in `sfdx-hardis@beta` since 8.10.1-beta202609241317.0), the check job of a promotion
  Pull Request also names the two Lab 2.7 files; the lab's "If it goes wrong" says so. **On
  2026-09-25 that was still true of the released 8.10.0, and it blocks the learner**: branch
  protection forbids merging red, so Lab 3.10 cannot be finished until 8.10.1 ships. To prove the
  lab green in CI, point the fork's two deployment workflows at `sfdx-hardis-ubuntu:beta` (or use
  the unreleased-build override of section 8). **Check what the `beta` image really holds**: on
  2026-09-24 it was built two minutes before the registry served the beta it was meant to install,
  and ran the previous one; the symptom was the four-file marker comment on a job that said `beta`.
  Compare the image push time (Docker Hub tags API, `tag_last_pushed`) with `npm view sfdx-hardis
  time` for the beta version, and re-run the image job of `deploy.yml` if the image is older. (Betas
  are now staged on npm, and their images are built once a maintainer approved them there: read the
  version in the image, see the beta section of the promotion-branches runbook.)
  **Since 2026-10-12 none of this is needed**: the released 8.17.0 names the two files of the lab
  and nothing else, and the whole lab passes on the released image.
- The GitHub screens of this lab are captured by `capture-web.mjs` as
  `github-pr-promotion-description` and `github-pr-promotion-markers` (`web-captures.json`), from a
  real promotion Pull Request of the fork: the description with the folded prompt, and the red check
  comment naming the two files. Re-capture them when the Pull Request body or the comment changes.
- The deployment comment of the release into `main` lists US-057, US-059 and US-061 **twice** in
  its former "Commits summary" (removed from the comments on 2026-10-07): once from the squash commits that arrive with the catch-up promotion, once
  from their cherry-picked copies on the promotion branch. The Tickets section lists each story
  once. Recorded in the 2026-09-24 report; not a lab failure.

### The badge claim

Claiming the level's badge is part of walking it, and the claim is what exercises the audit.

What a claim writes is the record and the image, `badges/<trailblazer>.json` and
`badges/img/<trailblazer>-level-N.svg`, and nothing else. The page is built from that record by
the site, once per language, so after a claim check both `/badges/<trailblazer>/` and
`/fr/badges/<trailblazer>/`, and that the badge on them is the hexagon rather than an older
drawing. After any change to the artwork, `node scripts/badges/rerender.mjs` redraws the badges
already awarded and `node scripts/badges/examples.mjs` the three on the home page; a run that finds
old and new artwork side by side has found a missing re-render, not a design problem.

If the audit does not run within a minute or two of the issue being opened, look at the issue's **labels**
before looking at the workflow: `claim.yml` gates on `badge-claim`, GitHub silently drops a label an
issue form asks for when the repository has no such label, and from the learner's side that is
indistinguishable from waiting. That was finding 12 of the 2026-09-21 run, and it meant no claim had
ever been audited.

**Claiming the three badges in one walk** (2026-11-09, all three awarded, audits of 6, 14 and 24
checks, issues #380 to #382). Everything from `Check my work` to the published page ran:

- `claim --level N` is run headless through `scripts/walk/panel-node.mjs`, answering only the
  Trailblazer question. It opens the default browser with `cmd /c start`: put a one-line guard
  (`if (process.env.NO_OPEN === "true") return false;`) at the top of `openUrl` in the clone, run
  with `NO_OPEN=true`, and `git checkout --` the file afterwards. The full form URL is the last
  `https://github.com/.../issues/new?...` line of the output.
- `scripts/walk/claim-submit.mjs <urlFile> "<N - level name>"` fills the form in the e2e Chrome. The
  new issue UI has a React Level dropdown (a `button` reading *None*, then `menuitemradio`), a
  fourth checkbox *Create more* that must stay unticked, and a header *Create new* button that
  matches `^Create` before the green one: use the **last** button named `^Create(?! more| new)`.
- A re-claim over an older badge replaces the entry of its level and leaves the others alone.
- `?lang=en` pins the language preference of that browser: a `/fr/` page opened afterwards in it
  lands on English. Read the French page with `curl`.

**Lab driver limits met on 2026-11-09** (run them as `yarn test:ui:labs` with
`SFDX_HARDIS_LAB_SPECS` pointing at a one-lab file, `scripts/walk/mkspec.mjs` writes one):

- A spec with two `node scripts/training.mjs ...` steps fails on the second (*Timeout waiting for:
  command execution panel ... to open*). One Training command per run; a loop of runs in a `.cmd`
  works (`for %%N in (...) do call yarn test:ui:labs`).
- The driver's VS Code holds no GitHub session, so `hardis:project:action:run` ends as an error with no
  question asked, and `hardis:project:promotion:create` refuses to run. Run those headless through
  `panel.mjs` with `GITHUB_TOKEN=$(gh auth token)`.
- **At Level 3 `Simulate my teammates` never asks *Merge it for you?*** The Pull Request is created and
  left open: merge it with `prflow.sh <pr> squash`. A rule for a question that is never asked makes the
  driver fail with *the lab expects questions the command never asked*, which is the driver doing its job.
- Labs 2.4 and 2.9 have no entry in `labs/_assets/lab-drivers.json`. The data export asks *Do you want to
  use org ...?* then *Do you confirm you want to export the data of ...?* (rule `use org`, then `confirm`).
- `resetselection` asks one question, *This command will git reset (soft) your branch ... Are you sure ?*.

**Other traps of the run:**

- A hook of the workstation (*Skills-first enforcement*) refuses a raw `sf data query` and `sf project
  retrieve start` until the matching `salesforce-development` skill has been loaded in the session.
- A linked sibling plugin can break the whole walk: a description holding a dollar-brace made `sf
  commands` fail with `VAR is not defined` (oclif evaluates it), and so did the stale git-ignored
  `oclif.manifest.json` of that plugin. `check-commands.mjs` is what shows it.
- **Lab 3.1 after Lab 2.6: the seed of a Developer Edition org fails on `ContactPointOttSvc-...` and
  `SecurityDefenseActionEventStore-...`** (layouts only scratch orgs carry). Fix story, delete the two
  `<layoutAssignments>`; keep the layouts of the course's own objects (`Crew_Capacity__c-`,
  `Handover_Item__c-`), which Salesforce creates when the object deploys. Two Developer Edition orgs can
  differ by a few layouts (162 and 165), so keep only the ones both have.
- The first red check of a promotion between major branches is the deliverability step, in `uat`,
  `preprod` and `main` alike: `promo.sh <pr> <branch> tick` ticks and re-runs. It prints a transient *base
  branch policy prohibits the merge* when a required check had not registered yet, and still ends with
  the Pull Request merged: read `gh pr view <pr> --json state`, not the line.
- `lab.sh`-style reading: the published English lab as text is enough for Pass A (strip the page with a
  few regexes, `PYTHONIOENCODING=utf-8`), and the code blocks of Lab 2.5 can be cut out of it after each
  *Edit this file* line so the pasted code is the one a learner pastes.
- Eight monitoring repositories of earlier runs kept an active nightly workflow against `helios-prod`:
  `gh workflow disable "Org Monitoring sfdx-hardis" -R <login>/<repo>` for each, at the end of Lab 3.8.

## 8. Fixing what you find, inside the run

| The defect is                                            | Fix it in              | How                                                     |
|----------------------------------------------------------|------------------------|---------------------------------------------------------|
| The command, the flag, the report, the log               | `sfdx-hardis`          | The usual `implement` flow, plus a CHANGELOG entry      |
| The panel, the webview, the DevOps Pipeline              | `vscode-sfdx-hardis`   | Its own `CLAUDE.md` and skills, never this repository's |
| The lab text, a precondition, an "If it goes wrong"      | `sfdx-hardis-training` | `labs/en/` first, then the other locales                |
| A stale screenshot                                       | `sfdx-hardis-training` | Re-capture with the harness; never edit a PNG           |
| A check rule that passes broken work, or fails good work | `sfdx-hardis-training` | `scripts/verify/rules.mjs`                              |

Rules that hold whatever you found:

- **`labs/en/` is the reference.** Every change starts in English; `labs/fr/` follows with the same
  file names, ids, URLs and `depends_on`. A fix that lands only in `labs/fr/` is a fact nobody can
  find.
- One Pull Request per repository, cross-linked, in the order **CLI, then extension, then training**,
  each with its entry in that repository's `CHANGELOG.md`.
- A lab whose behaviour changed is affected in **every** language.
- Fix it inside the run, then re-do the step. A finding you noted and walked past is a finding the
  next run will have again.

### Proving an unreleased sfdx-hardis in the fork's CI

The course's jobs run in the released container image
(`ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu:latest`), so a CLI fix made during the run is invisible
to them until a release ships: the labs the fix repairs stay red in CI, and the walk has to lift
branch protections to get past them, which is exactly what a learner cannot do. When the run has to
prove such a fix end to end, override the plugin **inside the jobs of the fork**, with a step
inserted right after the checkout of `check-deploy.yml` and `process-deploy.yml`:

```yaml
      # E2E OVERRIDE, fork only, never committed to the course: replace the
      # released sfdx-hardis of the container with an unreleased branch, to
      # prove a fix in CI before it ships.
      - name: Override sfdx-hardis with an unreleased branch (e2e only)
        run: |
          yarn --version || npm install --global yarn
          git clone --depth 1 --branch <the-fix-branch> https://github.com/hardisgroupcom/sfdx-hardis.git /tmp/sfdx-hardis-e2e
          cd /tmp/sfdx-hardis-e2e
          yarn install --frozen-lockfile
          npx tsc -b
          sf plugins link . 2>/dev/null
          sf plugins | grep hardis
```

How to get it onto every branch a job runs from, without touching the shared repository: commit it
in the course clone on a **local** branch cut from the branch under test, never pushed to the
course's origin, then reset the fork as usual and force-push that local branch to the fork's
`main`, and rebuild the start branches from it (`node scripts/build/start-branches.mjs`, pushed to
the fork only). Every major branch the learner's world derives then carries the step from the
start, so no Pull Request has to smuggle it in later.

**Pushing an override onto a brand new fork fools `init`** (2026-09-26). A push that touches a
workflow file makes GitHub list every workflow as `active` before anyone clicked the Actions
banner, so `init` prints "Actions are on" and no job ever runs. Either click the banner on the
fork's Actions page before the override push, or right after it and before `init`. `gh run list`
on the fork staying empty after the first Pull Request is the symptom.

**The image tag alone is a different override, for a different question.** Putting
`ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu:beta` in the `container:` line of `check-deploy.yml` and
`process-deploy.yml` (one `E2E ONLY` commit on `main` and on each `training/start-level-*` of the
fork) runs whatever `beta` last published. It answers "does the course work on the next release",
costs nothing per job, and proves nothing about a fix branch that is not in that beta yet. Record the
beta version and the image push time, not a branch. The list below is for the source-build override.

What to expect and to record, with the source-build override:

- each overridden job pays the clone + `yarn install` + `tsc -b`, two to four minutes;
- the run report must say the jobs ran an unreleased build, name the branch and the commit, and
  keep the released image's failures on record (they are what a learner sees today);
- the override is a fork artifact: it disappears with the next fork reset, and nothing of it may
  land in a course Pull Request. `git log --oneline origin/feat-branch..local-branch` before
  opening any training Pull Request is the check;
- the monitoring repository of Lab 3.8 has its own workflows: override them only when the fix
  under test touches monitoring.

## 9. What the lab driver still does not cover

The lab driver (fidelity 1, section 2) closed the biggest hole: the real panel and the real command
now run together, so a defect that lives only in the webview over a correct command is caught. Three
things are still true, and every report says so.

**The webview DOM is still not reached.** The driver answers the question the panel *received* and
submits the answer the panel *would* submit; it does not click a pixel. A question that arrives
correctly and renders unreadably still passes. Only opening the screenshots (pass C) catches that.

**Only the labs in `lab-drivers.json` are driven**, and the ones that end in a browser or on GitHub
never will be: Lab 1.4 is Salesforce Setup, Lab 1.6 is a Pull Request. Every lab carrying a `skip`
prints its reason, so the gap is visible in the run rather than implied.

**A lab's "What you should see" is not asserted.** The driver opens the panels a lab declares
*before* its steps, and checks that a step's command completed. What the lab promises the learner
will see *afterwards* (the pipeline showing two branches with their orgs, the GitHub icon in colour)
is a post-condition the driver has no way to state yet. Pass C still has to read it by eye.

**Some steps are interactive by nature.** Lab 1.2 step 7 signs the extension in to GitHub through an
OAuth round trip in a browser; no harness can click that. The test host simply has no GitHub session,
and says so in its log.

**An agent is not a beginner**, which no harness fixes. See section 1.

Adding a lab to the driver is data, not code: record the questions the command asks, in order, as
answer rules in `labs/_assets/lab-drivers.json`, and drop the `skip`. The quickest way to get them
right is to run the lab with no rules at all: the driver stops at the first question and prints it
with its choices, which is the same loop that produced the rules already there.

## 10. The report

Write it into this skill's `reports/` folder as
`reports/training-e2e-report-<yyyy-mm-dd>.md`. Never at a repository root.

It contains:

- the versions under test: the sfdx-hardis commit, the extension commit, the course commit, and
  whether the published site was behind any of them;
- the orgs and the fork used, and whether they started clean;
- one row per lab: fidelity used, pass A / B / C verdicts, and the finding ids;
- every finding: what a learner would have seen, where it was fixed, the Pull Request;
- **what this run did not cover**, which is not optional: the labs skipped, the steps done at
  fidelity 3 that a learner does by clicking, and section 9.

A check that could not be run is "not covered", never "OK".
