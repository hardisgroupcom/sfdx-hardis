#!/usr/bin/env bash
# External tests end to end test: a throwaway GitHub repository running the sfdx-hardis CI workflows
# built from the branch under test, two scratch orgs (integration, uat), TestZeus tests and a suite,
# and aer as the generic provider. Pre-deployment gates (aer on the sources, TestZeus results and a
# TestZeus suite on the org of the source branch), post-deployment runs started in TestZeus, the
# block of a validation by a failing test, SKIP_EXTERNAL_TEST:<id>, the warning of a deployment job, and
# the commands the VS Code extension calls.
#
#   bash .claude/skills/e2e/scenarios/external-tests/scripts/et-e2e.sh
#   RUN=tr-e2e-1 STEPS="uat-skip uat-deploy commands report" bash .claude/skills/e2e/scenarios/external-tests/scripts/et-e2e.sh
#
# Steps: orgs testzeus repo hel1 uat-pass hel2 uat-blocked uat-skip uat-deploy commands release-notes report
#
# Settings, from the environment, else the .env of the working copy:
#   TESTZEUS_TOKEN (or TESTZEUS_TOKEN_FILE)  TestZeus token, also set as a secret of the repository
#   TR_ADMIN_EMAIL     admin email of the scratch orgs: it receives the code of the first TestZeus login
#   TR_DEVHUB          Dev Hub of the 30-day scratch orgs, created when missing (default cait-prod)
#   TR_ORG_PREFIX      scratch org aliases <prefix>-integration and <prefix>-uat (default tz-e2e)
#   TR_PREFIX          prefix of the TestZeus records (default sfdx_hardis_e2e)
#   TR_SECRETS         folder of the generated org passwords, kept between runs (default ~/.sfdx-hardis-e2e/test-runs)
#   SFDX_HARDIS_BRANCH branch the CI jobs build (default: current branch, must be pushed)
#   TR_REPO            owner/name to create (default <gh login>/sfdx-hardis-tr-e2e-<n+1>)
#   RUN                run name; TR_WORK and TR_LOGS default to <OS temp>/<run> and <run>-logs
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROMO_SCRIPTS="$HERE/../../promotion-branches/scripts"
# shellcheck source=/dev/null
source "$PROMO_SCRIPTS/env-lib.sh"
e2e_load_env GH_E2E_OWNER TR_ADMIN_EMAIL SFDX_HARDIS_BRANCH TESTZEUS_TOKEN TESTZEUS_TOKEN_FILE TR_DEVHUB TR_ORG_PREFIX TR_PREFIX TR_SECRETS TR_REPO
ROOT="$E2E_ROOT"

DEV_JS="$ROOT/bin/dev.js"
DEVHUB="${TR_DEVHUB:-cait-prod}"
ORG_PREFIX="${TR_ORG_PREFIX:-tz-e2e}"
PREFIX="${TR_PREFIX:-sfdx_hardis_e2e}"
SECRETS="${TR_SECRETS:-$HOME/.sfdx-hardis-e2e/test-runs}"
RUN="${RUN:-tr-e2e-$(date +%Y%m%d-%H%M)}"
WORK="${TR_WORK:-$E2E_TMP/$RUN}"
LOGS="${TR_LOGS:-$E2E_TMP/$RUN-logs}"
REPO="${TR_REPO:-}"
SFDX_HARDIS_BRANCH="${SFDX_HARDIS_BRANCH:-$(git -C "$ROOT" branch --show-current)}"
STEPS="${STEPS:-orgs testzeus repo hel1 uat-pass hel2 uat-blocked vscode-blocked uat-skip uat-deploy commands release-notes vscode-final report}"
# The VS Code extension, run on the clone with the real sf CLI (see externalTestsReal.test.ts of vscode-sfdx-hardis)
EXT="${EXT:-$(dirname "$ROOT")/vscode-sfdx-hardis}"
SHOTS="$LOGS/shots"
mkdir -p "$LOGS" "$SECRETS"
chmod 700 "$SECRETS" 2>/dev/null
# shellcheck source=/dev/null
[ -f "$LOGS/run.env" ] && source "$LOGS/run.env"
if [ -z "${TESTZEUS_TOKEN:-}" ] && [ -n "${TESTZEUS_TOKEN_FILE:-}" ]; then
  TESTZEUS_TOKEN="$(cat "$TESTZEUS_TOKEN_FILE")"
fi
: "${TESTZEUS_TOKEN:?set TESTZEUS_TOKEN or TESTZEUS_TOKEN_FILE}"
export LOGS REPO TESTZEUS_TOKEN
TZ_JS="$HERE/et-testzeus.mjs"

result() {
  if [ -f "$LOGS/results.tsv" ]; then
    awk -F'\t' -v id="$1" '$1 != id' "$LOGS/results.tsv" >"$LOGS/results.tsv.tmp" && mv "$LOGS/results.tsv.tmp" "$LOGS/results.tsv"
  fi
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >>"$LOGS/results.tsv"
  echo "[$2] $1 - $3"
}
assert_contains() { if grep -qF -- "$3" "$2"; then result "$1" OK "$4"; else result "$1" FAIL "$4 (missing: $3)"; fi; }
assert_absent() { if grep -qF -- "$3" "$2"; then result "$1" FAIL "$4 (found: $3)"; else result "$1" OK "$4"; fi; }
assert_code() { if [ "$(cat "$LOGS/$2.code" 2>/dev/null)" = "$3" ]; then result "$1" OK "$4"; else result "$1" FAIL "$4 (job code $(cat "$LOGS/$2.code" 2>/dev/null || echo none), expected $3)"; fi; }
save() {
  printf 'export %s=%q\n' "$1" "$2" >>"$LOGS/run.env"
  export "$1=$2"
}
# TestZeus refused to start a run: the quota of the plan is spent (HTTP 402). The checks that need
# that run cannot run: they say SKIP with the reason, never FAIL nor OK
tz_quota_hit() { grep -aq "Test run quota exceeded" "$1" 2>/dev/null; }
step() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac }
native() { cygpath -m "$1" 2>/dev/null || echo "$1"; }

# Opens the clone (branch $2 checked out) in VS Code with the extension built from ../vscode-sfdx-hardis
# and the real sf CLI, checks what its External tests views show ($4: expectations as JSON) and captures
# them as shots/<id>-*.png. $3: Pull Request whose External tests tab is opened, or empty.
vscode_check() {
  local id="$1" branch="$2" pr="$3" expect="$4" label="vscode-$1"
  if [ ! -f "$EXT/out/test/runUiTest.js" ]; then
    result "$id" SKIP "the extension is not compiled ($EXT/out/test/runUiTest.js): cd $EXT && yarn dev && yarn compile"
    return 0
  fi
  mkdir -p "$SHOTS"
  (cd "$WORK" && git fetch -q origin && git checkout -q -f -B "$branch" "origin/$branch")
  (cd "$EXT" && env -u NODE_OPTIONS -u CI \
    SFDX_HARDIS_REAL_EXTERNAL_TESTS=true \
    SFDX_HARDIS_LAB_WORKSPACE="$(native "$WORK")" \
    SFDX_HARDIS_REAL_EXTERNAL_TESTS_SHOTS="$(native "$SHOTS")" \
    SFDX_HARDIS_REAL_EXTERNAL_TESTS_PREFIX="$id" \
    SFDX_HARDIS_REAL_EXTERNAL_TESTS_PR="$pr" \
    SFDX_HARDIS_REAL_EXTERNAL_TESTS_EXPECT="$expect" \
    SFDX_HARDIS_VISUAL_THEME=light \
    GITHUB_TOKEN="$(gh auth token)" TESTZEUS_TOKEN="$TESTZEUS_TOKEN" \
    node ./out/test/runUiTest.js) >"$LOGS/$label.log" 2>&1
  echo $? >"$LOGS/$label.code"
  if [ "$(cat "$LOGS/$label.code")" = "0" ]; then
    result "$id" OK "VS Code shows $expect ($(find "$SHOTS" -maxdepth 1 -name "$id-*.png" -printf '%f ' 2>/dev/null))"
  else
    result "$id" FAIL "VS Code: $(grep -aE 'failing|AssertionError|Error:' "$LOGS/$label.log" | head -4 | tr '\n' ';')"
  fi
}
# sf can print a warning before its JSON: parse from the first brace
json_field() { node -e "const t=require('fs').readFileSync(0,'utf8');try{const j=JSON.parse(t.slice(t.indexOf('{')));const v=($1);process.stdout.write(v===undefined||v===null?'':String(v))}catch(e){}"; }

# shellcheck source=/dev/null
source "$PROMO_SCRIPTS/ci-provider-github.sh"

prepare_org() {
  local branch="$1" alias="$ORG_PREFIX-$1" boot="$LOGS/boot-$1"
  if ! sf org display -o "$alias" --json 2>/dev/null | grep -q '"connectedStatus": "Connected"\|"status": "Active"'; then
    mkdir -p "$boot/config"
    printf '{"packageDirectories":[{"path":"force-app","default":true}],"sourceApiVersion":"66.0"}\n' >"$boot/sfdx-project.json"
    # The admin email receives the verification code of the first TestZeus login (TR_ADMIN_EMAIL)
    printf '{"orgName":"Helios external tests e2e %s","edition":"Developer","hasSampleData":false,"adminEmail":"%s"}\n' "$branch" "${TR_ADMIN_EMAIL:?set TR_ADMIN_EMAIL}" >"$boot/config/project-scratch-def.json"
    (cd "$boot" && sf org create scratch --target-dev-hub "$DEVHUB" --alias "$alias" --definition-file config/project-scratch-def.json --duration-days 30 --wait 30 --json >"$LOGS/org-create-$branch.json" 2>&1) || return 1
  fi
  local display
  display=$(sf org display -o "$alias" --json 2>/dev/null)
  save "ORG_URL_$branch" "$(printf '%s' "$display" | json_field "j.result.instanceUrl")"
  save "ORG_USER_$branch" "$(printf '%s' "$display" | json_field "j.result.username")"
  sf org auth show-sfdx-auth-url -o "$alias" --json 2>/dev/null | json_field "j.result.sfdxAuthUrl" >"$LOGS/auth-url-$branch.txt"
  grep -q '^force://' "$LOGS/auth-url-$branch.txt"
}

# Head commit of a branch of the local clone: gh can still answer the previous one right after a push
local_head() { git -C "$WORK" rev-parse "$1"; }

open_pr() {
  local head="$1" base="$2" title="$3" body="$4" url
  url=$(gh pr create -R "$REPO" --base "$base" --head "$head" --title "$title" --body "$body" 2>>"$LOGS/pr-open.err")
  echo "${url##*/}"
}

merge_pr() {
  local number="$1" method="$2"
  gh pr merge "$number" -R "$REPO" "--$method" >>"$LOGS/pr-merge.log" 2>&1 || return 1
  local sha=""
  for _ in $(seq 1 12); do
    sha=$(ci_merge_sha "$number")
    [ -n "$sha" ] && break
    sleep 5
  done
  echo "$sha"
}

pr_comments() { ci_pr_comments "$1" "$2"; }

# One User Story: a feature branch from integration, a change, a Pull Request, its validation, the
# merge, the deployment job, and the TestZeus run the deployment started
user_story() {
  local ticket="$1" slug="$2" change="$3" label="$4"
  local branch="feature/$ticket-$slug" number sha before saved
  # A run stopped after the Pull Request was opened (memory, reboot) goes on from it
  saved="PR_$(echo "$ticket" | tr '-' '_')"
  number="${!saved:-}"
  if [ -z "$number" ]; then
    (cd "$WORK" && git fetch -q origin && git checkout -q -B "$branch" origin/integration) || return 1
    (cd "$WORK" && eval "$change" && git add -A && git commit -q -m "$ticket $label" && git push -q -u origin "$branch") || return 1
    number=$(open_pr "$branch" integration "$ticket $label" "User Story $ticket.")
    [ -n "$number" ] || {
      result "${ticket}-PR" FAIL "Pull Request not opened"
      return 1
    }
    save "$saved" "$number"
  else
    (cd "$WORK" && git fetch -q origin && git checkout -q -B "$branch" "origin/$branch") || return 1
  fi
  ci_wait_check "$number" "$(local_head "$branch")" "$ticket-check"
  assert_code "${ticket}-CHECK" "$ticket-check" 0 "validation of #$number succeeded"
  assert_contains "${ticket}-CHECK-AER" "$LOGS/$ticket-check.log" "[ExternalTests] Apex tests on the sources (aer)" "aer gate evaluated in the validation of a feature branch (tests on the sources)"
  # The environment of a pre-deployment gate is the one of the source branch: the feature branch here,
  # named <projectName>_<branch> by default
  assert_contains "${ticket}-CHECK-AER-PASSED" "$LOGS/$ticket-check.log" "_$branch): 1 passed" "aer ran the Apex test on the sources and the gate passed (environment <projectName>_$branch)"
  assert_absent "${ticket}-CHECK-NO-TZ" "$LOGS/$ticket-check.log" "Starting the tests of Smoke suite" "no TestZeus suite run on a feature branch Pull Request into integration"
  pr_comments "$number" "$ticket-check-comments"
  assert_contains "${ticket}-COMMENT" "$LOGS/$ticket-check-comments.log" "| External tests |" "External tests row in the validation comment"
  before=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  sha=$(merge_pr "$number" squash)
  [ -n "$sha" ] || {
    result "${ticket}-MERGE" FAIL "merge of #$number"
    return 1
  }
  ci_wait_deploy "$number" "$sha" "$ticket-deploy"
  assert_code "${ticket}-DEPLOY" "$ticket-deploy" 0 "deployment of #$number to integration succeeded"
  assert_contains "${ticket}-DEPLOY-TRIGGER" "$LOGS/$ticket-deploy.log" "Starting the tests of End to end tests of the deployed tickets (TestZeus) on ${PREFIX}_integration" "post-deployment TestZeus run started on the integration environment"
  assert_contains "${ticket}-DEPLOY-STARTED" "$LOGS/$ticket-deploy.log" "End to end tests of the deployed tickets (TestZeus) (${PREFIX}_integration): started" "post-deployment gate reported as started"
  pr_comments "$number" "$ticket-deploy-comments"
  assert_contains "${ticket}-DEPLOY-COMMENT" "$LOGS/$ticket-deploy-comments.log" "| External tests |" "deployment comment has its External tests row"
  # No emoji in a pattern: Git Bash on Windows garbles an emoji beyond the basic plane (🚀) on the way to grep
  assert_contains "${ticket}-DEPLOY-COMMENT-STARTED" "$LOGS/$ticket-deploy-comments.log" "1 started |" "deployment comment says the run was started"
  save "STARTED_$(echo "$ticket" | tr '-' '_')" "$before"
}

# The TestZeus run a deployment started: wait for its end and check its verdict
wait_testzeus_run() {
  local ticket="$1" suffix="$2" env="$3" after="$4" expected="$5" out
  out=$(node "$TZ_JS" wait "${PREFIX}_$suffix" "${PREFIX}_$env" "$after" 45 2>&1)
  echo "$out" >"$LOGS/tz-wait-$ticket.txt"
  case "$out" in
  *" $expected "*) result "${ticket}-TZ-RUN" OK "TestZeus run of $ticket on $env ended with $expected ($out)" ;;
  *) result "${ticket}-TZ-RUN" FAIL "TestZeus run of $ticket on $env: $out (expected test_status $expected)" ;;
  esac
}

# ------------------------------------------------------------------ orgs
if step orgs; then
  for b in integration uat; do
    if prepare_org "$b"; then
      result "ORG-$b" OK "scratch org $ORG_PREFIX-$b ready (30 days)"
    else
      result "ORG-$b" FAIL "scratch org $ORG_PREFIX-$b not ready, see org-create-$b.json"
      exit 1
    fi
  done
fi

# ------------------------------------------------------------------ testzeus: environments, tags, tests, suite (kept)
if step testzeus; then
  if node "$TZ_JS" setup "$LOGS/testzeus.json" "$PREFIX" integration uat >"$LOGS/testzeus-setup.log" 2>&1; then
    result TESTZEUS OK "$(cat "$LOGS/testzeus-setup.log")"
  else
    result TESTZEUS FAIL "TestZeus setup failed: $(tail -3 "$LOGS/testzeus-setup.log")"
    exit 1
  fi
fi

# ------------------------------------------------------------------ repo
if step repo; then
  TR_PREFIX="$PREFIX" WORK="$WORK" bash "$HERE/et-build-project.sh" >>"$LOGS/build.log" 2>&1 || {
    result REPO FAIL "project not built, see build.log"
    exit 1
  }
  node "$PROMO_SCRIPTS/ci-workflows-prepare.cjs" --provider github "$ROOT" "$WORK" "$SFDX_HARDIS_BRANCH" >>"$LOGS/build.log" 2>&1 || {
    result REPO FAIL "workflows not written, see build.log"
    exit 1
  }
  # GitHub only passes the secrets a job lists
  for wf in check-deploy process-deploy; do
    sed -i 's/^\( *\)FORCE_COLOR: "1"$/\1TESTZEUS_TOKEN: ${{ secrets.TESTZEUS_TOKEN }}\n&/' "$WORK/.github/workflows/$wf.yml"
  done
  (cd "$WORK" && git add -A && git commit -q -m "CI workflows of the sfdx-hardis branch $SFDX_HARDIS_BRANCH")
  if [ -z "${REPO:-}" ]; then
    owner="${GH_E2E_OWNER:-$(gh api user --jq .login)}"
    highest=$(gh repo list "$owner" --limit 1000 --json name --jq '[.[].name | capture("^sfdx-hardis-tr-e2e-(?<n>[0-9]+)$").n | tonumber] | max // 0')
    REPO="$owner/sfdx-hardis-tr-e2e-$((${highest:-0} + 1))"
  fi
  save REPO "$REPO"
  (cd "$WORK" && ci_create_remote "$(cat "$LOGS/auth-url-integration.txt")") || {
    result REPO FAIL "repository $REPO not created, see build.log"
    exit 1
  }
  # uat is its own org; preprod and main are never deployed by this scenario
  gh secret set SFDX_AUTH_URL_UAT -R "$REPO" <"$LOGS/auth-url-uat.txt" >/dev/null
  printf '%s' "$TESTZEUS_TOKEN" | gh secret set TESTZEUS_TOKEN -R "$REPO" >/dev/null
  secrets=$(gh secret list -R "$REPO" --json name --jq '[.[].name] | sort | join(" ")' 2>/dev/null)
  case "$secrets" in
  *SFDX_AUTH_URL_INTEGRATION*SFDX_AUTH_URL_UAT*TESTZEUS_TOKEN*) result REPO OK "repository $REPO, secrets $secrets" ;;
  *)
    result REPO FAIL "repository $REPO incomplete: secrets '$secrets'"
    exit 1
    ;;
  esac
fi

# ------------------------------------------------------------------ hel1: a User Story whose test passes
if step hel1; then
  user_story HEL-1 quote-discount \
    "printf '%s\n' 'public with sharing class HeliosDiscount {' '    public static Decimal apply(Decimal total, Decimal rate) {' '        return total * (1 - rate);' '    }' '}' >force-app/main/default/classes/HeliosDiscount.cls && sed 's/HeliosQuote/HeliosDiscount/' force-app/main/default/classes/HeliosQuote.cls-meta.xml >force-app/main/default/classes/HeliosDiscount.cls-meta.xml" \
    "Quote discount"
  wait_testzeus_run HEL-1 hel_1_home integration "$STARTED_HEL_1" pass
fi

# ------------------------------------------------------------------ uat-pass: integration -> uat, every gate green
if step uat-pass; then
  (cd "$WORK" && git fetch -q origin)
  number=$(open_pr integration uat "Promote integration to uat" "Promotion of the User Stories of integration.")
  [ -n "$number" ] || {
    result UAT-PR FAIL "Pull Request integration -> uat not opened"
    exit 1
  }
  save UAT_PR "$number"
  ci_wait_check "$number" "$(git -C "$WORK" rev-parse origin/integration)" uat-check-1
  assert_code UAT-PASS "uat-check-1" 0 "validation of integration -> uat succeeded"
  assert_contains UAT-PASS-TICKETS "$LOGS/uat-check-1.log" "End to end tests of the tickets (TestZeus) (${PREFIX}_integration): 1 passed" "TestZeus results of HEL-1 read on the integration environment (source branch)"
  assert_contains UAT-PASS-SUITE "$LOGS/uat-check-1.log" "Starting the tests of Smoke suite before uat (TestZeus) on ${PREFIX}_integration" "smoke suite started on the integration environment"
  assert_contains UAT-PASS-SUITE-RESULT "$LOGS/uat-check-1.log" "Smoke suite before uat (TestZeus) (${PREFIX}_integration): 1 passed" "smoke suite passed and the job waited for it"
  assert_contains UAT-PASS-AER "$LOGS/uat-check-1.log" "Apex tests on the sources (aer) (${PREFIX}_integration): 1 passed" "aer gate also runs on a major branch Pull Request"
  pr_comments "$number" uat-check-1-comments
  assert_contains UAT-PASS-COMMENT "$LOGS/uat-check-1-comments.log" "| External tests | ✅ 3 passed |" "validation comment: 3 gates passed"
  # The marker, not the heading: its emoji is beyond the basic plane (see the traps of the README)
  assert_contains UAT-PASS-KEPT "$LOGS/uat-check-1-comments.log" "<!-- sfdx-hardis external-tests-state -->" "the results are kept in the External tests comment of the Pull Request"
  assert_contains UAT-PASS-KEPT-ROW "$LOGS/uat-check-1-comments.log" "| Smoke suite before uat (TestZeus) | Before deployment | TestZeus |" "one row per external test and phase, one column per org"
fi

# ------------------------------------------------------------------ hel2: a User Story whose test fails
if step hel2; then
  user_story HEL-2 quote-banner \
    "sed -i 's#<value>version 1</value>#<value>version 2</value>#' force-app/main/default/labels/CustomLabels.labels-meta.xml" \
    "Quote banner"
  wait_testzeus_run HEL-2 hel_2_banner integration "$STARTED_HEL_2" fail
fi

# ------------------------------------------------------------------ uat-blocked: the failing test stops the validation
if step uat-blocked; then
  (cd "$WORK" && git fetch -q origin)
  # The push of integration started a validation while the HEL-2 run was still going: wait for it,
  # then run it again now that TestZeus has the result
  ci_wait_check "$UAT_PR" "$(git -C "$WORK" rev-parse origin/integration)" uat-check-2a
  ci_rerun uat-check-2 uat-check-2a
  assert_code UAT-BLOCKED "uat-check-2" 1 "validation of integration -> uat stopped"
  assert_contains UAT-BLOCKED-LOG "$LOGS/uat-check-2.log" "external test(s) did not pass: End to end tests of the tickets (TestZeus)" "the job names the blocking gate"
  assert_contains UAT-BLOCKED-FAILED "$LOGS/uat-check-2.log" "End to end tests of the tickets (TestZeus) (${PREFIX}_integration): 1 passed, 1 failed" "HEL-1 passed, HEL-2 failed on the integration environment"
  pr_comments "$UAT_PR" uat-check-2-comments
  if tz_quota_hit "$LOGS/uat-check-2.log"; then
    # The suite errored too: the verdict counts two external tests instead of naming one
    result UAT-BLOCKED-COMMENT SKIP "TestZeus quota of the plan exceeded: the smoke suite could not start, so the verdict cannot name a single gate"
  else
    assert_contains UAT-BLOCKED-COMMENT "$LOGS/uat-check-2-comments.log" 'the external test "End to end tests of the tickets (TestZeus)" did not pass' "comment verdict names the gate"
  fi
  assert_contains UAT-BLOCKED-TESTS "$LOGS/uat-check-2-comments.log" "Tests that did not pass" "comment lists the failed test"
fi

# ------------------------------------------------------------------ vscode-blocked: what VS Code shows of the blocked Pull Request
# A read-only check reads TestZeus (HEL-2 failed, the suite passed) and cannot run aer: skipped there
if step vscode-blocked; then
  vscode_check VSCODE-BLOCKED integration "$UAT_PR" '{"providers":{"testzeus":"connected","aer":"connected"},"pr":{"e2e-tickets":"failed","smoke-suite":"passed","apex-aer":"skipped"}}'
fi

# ------------------------------------------------------------------ uat-skip: SKIP_EXTERNAL_TEST:<id> in the description
if step uat-skip; then
  gh pr edit "$UAT_PR" -R "$REPO" --body "Promotion of the User Stories of integration.

SKIP_EXTERNAL_TEST:e2e-tickets" >/dev/null 2>&1 ||
    gh api -X PATCH "repos/$REPO/pulls/$UAT_PR" -f body="Promotion of the User Stories of integration.

SKIP_EXTERNAL_TEST:e2e-tickets" >/dev/null
  ci_rerun uat-check-3 uat-check-2
  if tz_quota_hit "$LOGS/uat-check-3.log"; then
    result UAT-SKIP SKIP "TestZeus quota of the plan exceeded: the smoke suite could not start and blocks the validation on its own"
  else
    assert_code UAT-SKIP "uat-check-3" 0 "validation green once the gate is skipped"
  fi
  assert_contains UAT-SKIP-LOG "$LOGS/uat-check-3.log" "skipped by SKIP_EXTERNAL_TEST:e2e-tickets in the Pull Request description" "the gate is skipped by the keyword"
fi

# ------------------------------------------------------------------ uat-deploy: the deployment job only warns
if step uat-deploy; then
  gh api -X PATCH "repos/$REPO/pulls/$UAT_PR" -f body="Promotion of the User Stories of integration." >/dev/null
  sha=$(merge_pr "$UAT_PR" merge)
  [ -n "$sha" ] || {
    result UAT-MERGE FAIL "merge of #$UAT_PR"
    exit 1
  }
  ci_wait_deploy "$UAT_PR" "$sha" uat-deploy
  assert_code UAT-DEPLOY "uat-deploy" 0 "deployment to uat succeeded although a pre-deployment gate failed"
  assert_contains UAT-DEPLOY-WARN "$LOGS/uat-deploy.log" "external tests only warn in a deployment job" "the deployment job only warns"
  assert_contains UAT-DEPLOY-TRIGGER "$LOGS/uat-deploy.log" "Starting the tests of End to end tests of the deployed tickets (TestZeus) on ${PREFIX}_uat" "post-deployment runs started on the uat environment"
  pr_comments "$UAT_PR" uat-deploy-comments
  assert_contains UAT-DEPLOY-KEPT "$LOGS/uat-deploy-comments.log" "| After deployment | TestZeus |" "the started post-deployment run is kept on the Pull Request"
fi

# ------------------------------------------------------------------ commands: what the VS Code extension reads
if step commands; then
  (cd "$WORK" && git fetch -q origin && git checkout -q integration && git reset -q --hard origin/integration)
  GITHUB_TOKEN="$(gh auth token)"
  export GITHUB_TOKEN
  (cd "$WORK" && node "$DEV_JS" hardis:project:external-test:list --pr "$UAT_PR" --agent --json >"$LOGS/cmd-list.json" 2>&1)
  count=$(json_field "(j.result.preDeploy||[]).length + '/' + (j.result.postDeploy||[]).length" <"$LOGS/cmd-list.json")
  if [ "$count" = "3/1" ]; then result CMD-LIST OK "external-test:list --pr $UAT_PR: 3 pre-deployment gates, 1 post-deployment"; else result CMD-LIST FAIL "external-test:list --pr $UAT_PR: $count"; fi
  (cd "$WORK" && node "$DEV_JS" hardis:project:external-test:check --pr "$UAT_PR" --id e2e-tickets --agent --json >"$LOGS/cmd-check.json" 2>&1)
  status=$(json_field "(j.result.preDeploy||[]).map(r=>r.id+':'+r.status).join(',')" <"$LOGS/cmd-check.json")
  case "$status" in
  *e2e-tickets:failed*) result CMD-CHECK OK "external-test:check --pr $UAT_PR reads HEL-2 failed ($status)" ;;
  *) result CMD-CHECK FAIL "external-test:check --pr $UAT_PR: '$status'" ;;
  esac
  kept=$(json_field "(j.result.recorded||[]).map(e=>e.id+'@'+e.orgBranch+':'+e.status+':'+e.tests.length).join(',')" <"$LOGS/cmd-check.json")
  case "$kept" in
  *@uat:*) result CMD-CHECK-KEPT OK "external-test:check --pr $UAT_PR returns the results kept on the Pull Request ($kept)" ;;
  *) result CMD-CHECK-KEPT FAIL "external-test:check --pr $UAT_PR recorded: '$kept'" ;;
  esac
  (cd "$WORK" && node "$DEV_JS" hardis:project:external-test:check --branch integration --agent --json >"$LOGS/cmd-check-branch.json" 2>&1)
  status=$(json_field "(j.result.results||[]).map(r=>r.id+':'+r.status).join(',')" <"$LOGS/cmd-check-branch.json")
  case "$status" in
  *smoke-suite:passed*) result CMD-CHECK-BRANCH OK "external-test:check --branch integration: $status" ;;
  *) result CMD-CHECK-BRANCH FAIL "external-test:check --branch integration: '$status'" ;;
  esac
fi

# ------------------------------------------------------------------ release-notes: the kept results in the notes of the uat release
# The started runs of uat are read again from TestZeus and written back before the notes are built
if step release-notes; then
  (cd "$WORK" && git fetch -q origin && git checkout -q uat && git reset -q --hard origin/uat)
  GITHUB_TOKEN="$(gh auth token)"
  export GITHUB_TOKEN
  (cd "$WORK" && node "$DEV_JS" hardis:doc:release-notes --mode post --target-branch uat --no-pdf --agent --json >"$LOGS/cmd-release-notes.json" 2>&1)
  notes=$(json_field "j.result.outputFile" <"$LOGS/cmd-release-notes.json")
  if [ -n "$notes" ] && { [ -f "$WORK/$notes" ] || [ -f "$notes" ]; }; then
    [ -f "$notes" ] || notes="$WORK/$notes"
    cp "$notes" "$LOGS/release-notes.md"
    assert_contains NOTES-SECTION "$LOGS/release-notes.md" "## External tests" "release notes have an External tests section"
    assert_absent NOTES-RECORDED "$LOGS/release-notes.md" "No results recorded" "release notes read the results kept on the Pull Requests"
    assert_contains NOTES-TESTS "$LOGS/release-notes.md" "tests of the latest run" "release notes list the tests the tool ran"
  else
    result NOTES-SECTION FAIL "release notes not written: $(tail -c 400 "$LOGS/cmd-release-notes.json")"
  fi
fi

# ------------------------------------------------------------------ vscode-final: the DevOps Pipeline and the settings after the deployment
if step vscode-final; then
  vscode_check VSCODE-FINAL uat "$UAT_PR" '{"providers":{"testzeus":"connected","aer":"connected"},"recorded":{"e2e-after-deploy@uat":"failed"}}'
fi

# ------------------------------------------------------------------ report
if step report; then
  {
    echo "# External tests e2e - $RUN"
    echo
    echo "- sfdx-hardis branch: \`$SFDX_HARDIS_BRANCH\`"
    echo "- Repository: https://github.com/$REPO"
    echo "- Orgs: \`$ORG_PREFIX-integration\`, \`$ORG_PREFIX-uat\` (Dev Hub \`$DEVHUB\`, 30 days)"
    echo "- TestZeus records: prefix \`$PREFIX\` (kept)"
    echo
    echo "| Check | Result | Detail |"
    echo "|-------|--------|--------|"
    awk -F'\t' '{ gsub(/\|/, "\\|", $3); printf "| %s | %s | %s |\n", $1, $2, $3 }' "$LOGS/results.tsv"
    echo
    echo "$(grep -c $'\tOK\t' "$LOGS/results.tsv") OK, $(grep -c $'\tFAIL\t' "$LOGS/results.tsv") FAIL, $(grep -c $'\tSKIP\t' "$LOGS/results.tsv") SKIP"
  } >"$LOGS/report.md"
  echo "Report: $LOGS/report.md"
fi
