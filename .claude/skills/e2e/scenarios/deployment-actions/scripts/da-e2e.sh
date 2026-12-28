#!/usr/bin/env bash
# Deployment action types end to end test: a throwaway private GitHub repository running the
# sfdx-hardis CI workflows built from the branch under test, one Pull Request to integration with one
# action of each impacted type created by action:create --agent, two project actions written by hand,
# then the validation job, the deployment job and a rerun of the deployment job, checked in the logs,
# in the Pull Request comments and in the org.
#
#   bash .claude/skills/e2e/scenarios/deployment-actions/scripts/da-e2e.sh            # the whole run
#   RUN=da-e2e-1 STEPS="check deploy assert-deploy rerun report" bash .claude/skills/e2e/scenarios/deployment-actions/scripts/da-e2e.sh
#
# Steps: org repo pr check deploy assert-deploy rerun report
#
# Settings, from the environment, else the .env of the working copy:
#   DA_ORG              scratch org alias (default da-e2e-int), created and prepared when missing
#   DEVHUB              Dev Hub that creates it (default DevHub)
#   SFDX_HARDIS_BRANCH  branch the CI jobs build (default: current branch, must be pushed)
#   DA_REPO             owner/name to create (default <gh login>/sfdx-hardis-da-e2e-<n+1>)
#   RUN                 run name; DA_WORK and DA_LOGS default to <OS temp>/<run> and <run>-logs
# The DA_ prefix keeps the ORG, REPO, WORK and LOGS the promotion-branches harness exports in a shell
# from pointing this run at the promotion org or folders.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The CI harness of the promotion-branches scenario, shared by every scenario
PROMO_SCRIPTS="$HERE/../../promotion-branches/scripts"
# shellcheck source=/dev/null
source "$PROMO_SCRIPTS/env-lib.sh"
e2e_load_env GH_E2E_OWNER DEVHUB SFDX_HARDIS_BRANCH DA_ORG DA_REPO
ROOT="$E2E_ROOT"

DEV_JS="$ROOT/bin/dev.js"
ORG="${DA_ORG:-da-e2e-int}"
DEVHUB="${DEVHUB:-DevHub}"
RUN="${RUN:-da-e2e-$(date +%Y%m%d-%H%M)}"
WORK="${DA_WORK:-$E2E_TMP/$RUN}"
LOGS="${DA_LOGS:-$E2E_TMP/$RUN-logs}"
REPO="${DA_REPO:-}"
SFDX_HARDIS_BRANCH="${SFDX_HARDIS_BRANCH:-$(git -C "$ROOT" branch --show-current)}"
STEPS="${STEPS:-org repo pr check deploy assert-deploy rerun report}"
mkdir -p "$LOGS"
# shellcheck source=/dev/null
[ -f "$LOGS/run.env" ] && source "$LOGS/run.env"
export LOGS REPO

# One row per check: a replayed check replaces the row of the previous attempt
result() {
  if [ -f "$LOGS/results.tsv" ]; then
    awk -F'\t' -v id="$1" '$1 != id' "$LOGS/results.tsv" >"$LOGS/results.tsv.tmp" && mv "$LOGS/results.tsv.tmp" "$LOGS/results.tsv"
  fi
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >>"$LOGS/results.tsv"
  echo "[$2] $1 - $3"
}
assert_contains() { if grep -qF -- "$3" "$2"; then result "$1" OK "$4"; else result "$1" FAIL "$4 (missing: $3)"; fi; }
assert_absent() { if grep -qF -- "$3" "$2"; then result "$1" FAIL "$4 (found: $3)"; else result "$1" OK "$4"; fi; }
save() {
  printf 'export %s=%q\n' "$1" "$2" >>"$LOGS/run.env"
  export "$1=$2"
}
step() { case " $STEPS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
# sf can print a warning before its JSON: parse from the first brace
json_field() { node -e "const t=require('fs').readFileSync(0,'utf8');try{const j=JSON.parse(t.slice(t.indexOf('{')));const v=($1);process.stdout.write(v===undefined||v===null?'':String(v))}catch(e){}"; }
# A query the sf CLI answers with nothing (busy machine, network) is tried again before it counts
soql() {
  local out
  for _ in 1 2 3; do
    out=$(sf data query -o "$ORG" --json -q "$1" 2>/dev/null)
    if printf '%s' "$out" | grep '"status": 0' >/dev/null; then
      printf '%s' "$out"
      return 0
    fi
    sleep 5
  done
  printf '%s' "$out"
}
# A value of the first record, or "<query failed>": a failed query never reads as an empty org
soql_value() { soql "$1" | json_field "j.status === 0 ? (($2) ?? '') : '<query failed>'"; }
# The number of records, or nothing when the query failed
soql_count() { soql "$1" | json_field "j.status === 0 ? j.result.totalSize : undefined"; }
# id, query, eq|ge, value, message: a query that fails is a FAIL, never a count of 0
assert_count() {
  local n
  n=$(soql_count "$2")
  if [ -z "$n" ]; then
    result "$1" FAIL "$5 (query failed: $2)"
  elif { [ "$3" = eq ] && [ "$n" -eq "$4" ]; } || { [ "$3" = ge ] && [ "$n" -ge "$4" ]; }; then
    result "$1" OK "$5 ($n)"
  else
    result "$1" FAIL "$5 (got $n, expected $3 $4)"
  fi
}
latest_uac() { soql_value "SELECT CreatedDate FROM UserAccessChange ORDER BY CreatedDate DESC LIMIT 1" "j.result.records[0]?.CreatedDate"; }
policy_status() { soql_value "SELECT Status FROM UserAccessPolicy WHERE DeveloperName = 'UAP_Spike_Policy'" "j.result.records[0]?.Status"; }
policy_id() { soql_value "SELECT Id FROM UserAccessPolicy WHERE DeveloperName = 'UAP_Spike_Policy'" "j.result.records[0]?.Id"; }
# A field of the action of the given type in the actions file of the Pull Request
action_field() {
  node -e "
    const yaml = require(process.argv[1] + '/node_modules/js-yaml');
    const doc = yaml.load(require('fs').readFileSync(process.argv[2], 'utf8')) || {};
    const all = [...(doc.commandsPreDeploy || []), ...(doc.commandsPostDeploy || [])];
    const action = all.find((a) => a.type === process.argv[3]);
    const value = action ? action[process.argv[4]] : undefined;
    process.stdout.write(value === undefined ? '<none>' : String(value));
  " "$ROOT" "$1" "$2" "$3"
}
# shellcheck source=/dev/null
source "$PROMO_SCRIPTS/ci-provider-github.sh"

echo "Run $RUN - work $WORK - logs $LOGS - branch under test $SFDX_HARDIS_BRANCH - org $ORG"

# --------------------------------------------------------------- org: the integration org, in a known state
# Before each deployment job: the policy Active (as in a real project), no test account, no scheduled
# job, and the users of the test without the permission set Apply To All gives back
prepare_org() {
  local label="$1"
  # The scheduled job holds E2EBatch: while it waits, a deployment of the class is refused.
  # Two transactions: Salesforce refuses setup and non-setup DML in one (MIXED_DML_OPERATION), and the
  # whole anonymous Apex is then rolled back, the scheduled job included
  cat >"$LOGS/prepare-$label-data.apex" <<'APEX'
delete [SELECT Id FROM Account WHERE Name LIKE 'DA_E2E%'];
for (CronTrigger ct : [SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = 'E2EBatch_Schedule']) {
    System.abortJob(ct.Id);
}
APEX
  cat >"$LOGS/prepare-$label-setup.apex" <<'APEX'
delete [SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = 'UAP_Spike_PS' AND Assignee.Username LIKE 'da-e2e-user%'];
APEX
  local part
  for part in data setup; do
    sf apex run -o "$ORG" --file "$LOGS/prepare-$label-$part.apex" --json >"$LOGS/prepare-$label-$part.json" 2>&1
    if ! grep -q '"status": 0' "$LOGS/prepare-$label-$part.json"; then
      result "PREPARE-$label" FAIL "org not reset before the $label job ($part), see prepare-$label-$part.json"
      exit 1
    fi
  done
  local id status
  id=$(policy_id)
  if [ -z "$id" ] || [ "$id" = "<query failed>" ]; then
    result "PREPARE-$label" FAIL "policy UAP_Spike_Policy not found before the $label job"
    exit 1
  fi
  sf api request rest "services/data/v66.0/sobjects/UserAccessPolicy/$id" -X PATCH -b '{"Status":"Active"}' -o "$ORG" >"$LOGS/prepare-$label-policy.txt" 2>&1
  status=$(policy_status)
  if [ "$status" != "Active" ]; then
    result "PREPARE-$label" FAIL "policy is $status before the $label job, see prepare-$label-policy.txt"
    exit 1
  fi
  local before
  before=$(latest_uac)
  save "UAC_BEFORE_$label" "$before"
  result "PREPARE-$label" OK "org reset before the $label job: policy Active, last access change ${before:-none}"
}

# A scratch org with User Access Policies on, the policy and its permission set deployed (Salesforce
# sets the policy to Design), and one Chatter Free user matching the policy: what the project deploys
# must already be in the org for the deployment to reset it
bootstrap_org() {
  local boot="$LOGS/bootstrap"
  rm -rf "$boot" && mkdir -p "$boot/force-app/main/default/permissionsets" "$boot/force-app/main/default/useraccesspolicies" "$boot/config"
  printf '{"packageDirectories":[{"path":"force-app","default":true}],"sourceApiVersion":"66.0"}\n' >"$boot/sfdx-project.json"
  printf '{"orgName":"sfdx-hardis deployment actions e2e","edition":"Developer","settings":{"userManagementSettings":{"userAccessPoliciesEnabled":true}}}\n' >"$boot/config/project-scratch-def.json"
  if ! sf org display -o "$ORG" --json 2>/dev/null | grep '"connectedStatus": "Connected"\|"status": "Active"' >/dev/null; then
    sf org logout -o "$ORG" --no-prompt >/dev/null 2>&1
    (cd "$boot" && sf org create scratch --target-dev-hub "$DEVHUB" --alias "$ORG" --definition-file config/project-scratch-def.json --duration-days 2 --wait 20 --json >"$LOGS/org-create.json" 2>&1) || return 1
  fi
  WORK="$boot/project" bash "$HERE/da-build-project.sh" >>"$LOGS/build.log" 2>&1 || return 1
  cp "$boot/project/force-app/main/default/permissionsets/"* "$boot/force-app/main/default/permissionsets/"
  cp "$boot/project/force-app/main/default/useraccesspolicies/"* "$boot/force-app/main/default/useraccesspolicies/"
  (cd "$boot" && sf project deploy start -d force-app -o "$ORG" -w 20 --ignore-conflicts --json >"$LOGS/bootstrap-deploy.json" 2>&1) || return 1
  local users profile_id
  users=$(soql_count "SELECT COUNT() FROM User WHERE Username LIKE 'da-e2e-user%' AND IsActive = true")
  # A failed count is not "no user": creating one more would leave two
  [ -n "$users" ] || return 1
  if [ "$users" = "0" ]; then
    profile_id=$(soql_value "SELECT Id FROM Profile WHERE Name = 'Chatter Free User'" "j.result.records[0]?.Id")
    [[ "$profile_id" == 00e* ]] || return 1
    local name
    name="da-e2e-user-$(date +%s)"
    sf data create record -o "$ORG" -s User -v "Username='$name@example.invalid' LastName='$name' Email='$name@example.invalid' Alias='dae2e' TimeZoneSidKey='Europe/Paris' LocaleSidKey='en_US' EmailEncodingKey='UTF-8' LanguageLocaleKey='en_US' ProfileId='$profile_id'" --json >"$LOGS/bootstrap-user.json" 2>&1 || return 1
  fi
}

if step org; then
  bootstrap_org || {
    result ORG FAIL "org $ORG not created or prepared, see org-create.json, bootstrap-deploy.json, bootstrap-user.json"
    exit 1
  }
  AUTH_URL=$(sf org auth show-sfdx-auth-url -o "$ORG" --json 2>/dev/null | json_field "j.result.sfdxAuthUrl")
  [[ "$AUTH_URL" == force://* ]] || {
    result ORG FAIL "no sfdxAuthUrl for $ORG"
    exit 1
  }
  printf '%s' "$AUTH_URL" >"$LOGS/auth-url.txt"
  result ORG OK "org $ORG ready"
  prepare_org DEPLOY
fi

# --------------------------------------------------------------- repo: project, workflows, remote, secrets
if step repo; then
  WORK="$WORK" bash "$HERE/da-build-project.sh" >>"$LOGS/build.log" 2>&1 || {
    result REPO FAIL "project not built"
    exit 1
  }
  node "$PROMO_SCRIPTS/ci-workflows-prepare.cjs" --provider github "$ROOT" "$WORK" "$SFDX_HARDIS_BRANCH" >>"$LOGS/build.log" 2>&1 || {
    result REPO FAIL "workflows not written, see build.log"
    exit 1
  }
  # The browser action reads DA_E2E_DENSITY for integration: GitHub only passes the secrets a job lists
  for wf in check-deploy process-deploy; do
    # shellcheck disable=SC2016 # a GitHub expression, written as it is in the workflow
    sed -i 's/^\( *\)FORCE_COLOR: "1"$/\1DA_E2E_DENSITY_INTEGRATION: ${{ secrets.DA_E2E_DENSITY_INTEGRATION }}\n&/' "$WORK/.github/workflows/$wf.yml"
  done
  (cd "$WORK" && git add -A && git commit -q -m "CI workflows of the sfdx-hardis branch $SFDX_HARDIS_BRANCH")
  if [ -z "${REPO:-}" ]; then
    owner="${GH_E2E_OWNER:-$(gh api user --jq .login)}"
    highest=$(gh repo list "$owner" --limit 1000 --json name --jq '[.[].name | capture("^sfdx-hardis-da-e2e-(?<n>[0-9]+)$").n | tonumber] | max // 0')
    REPO="$owner/sfdx-hardis-da-e2e-$((${highest:-0} + 1))"
  fi
  save REPO "$REPO"
  # The remote of the shared harness: private repository, major branches, logins, Actions on
  (cd "$WORK" && ci_create_remote "$(cat "$LOGS/auth-url.txt")") || {
    result REPO FAIL "repository $REPO not created, see build.log"
    exit 1
  }
  printf 'Compact' | gh secret set DA_E2E_DENSITY_INTEGRATION -R "$REPO" >/dev/null
  # The harness does not stop on a failed push or secret: check what the jobs need
  branches=$(gh api "repos/$REPO/branches" --jq '[.[].name] | sort | join(" ")' 2>/dev/null)
  secrets=$(gh secret list -R "$REPO" --json name --jq '[.[].name | select(startswith("SFDX_AUTH_URL_"))] | length' 2>/dev/null)
  actions=$(gh api "repos/$REPO/actions/permissions" --jq .enabled 2>/dev/null)
  if [ "$branches" = "integration main preprod uat" ] && [ "$secrets" = "4" ] && [ "$actions" = "true" ]; then
    result REPO OK "repository $REPO, branches $branches, 4 logins, Actions on"
  else
    result REPO FAIL "repository $REPO incomplete: branches '$branches', logins ${secrets:-?}, Actions ${actions:-?}"
    exit 1
  fi
fi

# --------------------------------------------------------------- pr: one action of each type, created by the CLI
create_action() {
  local id="$1"
  shift
  (cd "$WORK" && GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY="$REPO" node "$DEV_JS" hardis:project:action:create --agent --scope pr --pr-id "$PR_NUMBER" "$@" --json >"$LOGS/create-$id.json" 2>&1)
  if grep -q '"status": 0' "$LOGS/create-$id.json"; then result "CREATE-$id" OK "action:create --agent $id"; else result "CREATE-$id" FAIL "action:create --agent $id, see create-$id.json"; fi
}

if step pr; then
  (
    cd "$WORK" || exit 1
    git checkout -q integration && git pull -q origin integration
    git checkout -q -b feature/da-e2e
    sed -i 's#<value>version 1</value>#<value>version 2</value>#' force-app/main/default/labels/CustomLabels.labels-meta.xml
    git commit -q -am "Change the label" && git push -q -u origin feature/da-e2e
  )
  printf 'Deployment action types end to end test\n' >"$LOGS/pr-body.md"
  pr=$(gh pr create -R "$REPO" --base integration --head feature/da-e2e --title "Deployment action types e2e" --body-file "$LOGS/pr-body.md")
  save PR_NUMBER "${pr##*/}"
  create_action pre-command --when pre-deploy --type command --label "DA E2E pre command" --command "echo DA_E2E_PRE_COMMAND_MARKER" --context all
  create_action pre-remove --when pre-deploy --type remove-packagexml-items --label "DA E2E remove skipped class" --packagexml-items "ApexClass:E2ESkipped"
  create_action post-apex --when post-deploy --type apex --label "DA E2E apex account" --apex-script scripts/apex/da-e2e-account.apex
  create_action post-run-batch --when post-deploy --type run-batch --label "DA E2E run batch" --class-name E2EBatch --run-mode wait --wait-timeout 10
  create_action post-schedule --when post-deploy --type schedule-batch --label "DA E2E schedule batch" --class-name E2EBatch --cron-expression "0 0 3 * * ?"
  create_action post-uap --when post-deploy --type user-access-policy --label "DA E2E policy apply to all" --policies UAP_Spike_Policy --apply-to-all
  # shellcheck disable=SC2016 # a literal ${VAR} reference, expanded by Browserforce
  create_action post-browser --when post-deploy --type browser --label "DA E2E browser density" --browser-setting densitySettings --browser-config '{"density":"${DA_E2E_DENSITY}"}'
  create_action post-manual --when post-deploy --type manual --label "DA E2E manual step" --instructions "Check the e2e org"
  # Refusals of the generic checks, against the branch under test
  (cd "$WORK" && node "$DEV_JS" hardis:project:action:create --agent --scope pr --pr-id "$PR_NUMBER" --when pre-deploy --type user-access-policy --label x --policies A --json >"$LOGS/refuse-phase.json" 2>&1)
  assert_contains REFUSE-PHASE "$LOGS/refuse-phase.json" "can only run post-deploy" "a user-access-policy action is refused before the deployment"
  (cd "$WORK" && node "$DEV_JS" hardis:project:action:create --agent --scope pr --pr-id "$PR_NUMBER" --when post-deploy --type apex --label x --apex-script scripts/apex/da-e2e-account.apex --batch-size 5 --json >"$LOGS/refuse-flag.json" 2>&1)
  assert_contains REFUSE-FLAG "$LOGS/refuse-flag.json" "only apply to the run-batch type" "a run-batch flag is refused on another type"
  F="$WORK/scripts/actions/.sfdx-hardis.$PR_NUMBER.yml"
  cp "$F" "$LOGS/pr-actions.yml"
  once=$(action_field "$F" user-access-policy runOnlyOnceByOrg)
  if [ "$once" = "false" ]; then result YAML-UAP-ONCE OK "the user-access-policy action runs at every deployment"; else result YAML-UAP-ONCE FAIL "runOnlyOnceByOrg of the user-access-policy action: $once"; fi
  assert_contains YAML-RUN-BATCH "$F" "className: E2EBatch" "run-batch parameters collected by its provider"
  assert_contains YAML-REMOVE "$F" "ApexClass:E2ESkipped" "remove-packagexml-items items stored"
  browser_context=$(action_field "$F" browser context)
  if [ "$browser_context" = "all" ]; then result YAML-BROWSER-CONTEXT OK "the browser action runs in checks too"; else result YAML-BROWSER-CONTEXT FAIL "context of the browser action: $browser_context"; fi
  # shellcheck disable=SC2016 # a literal ${VAR} reference, expanded by Browserforce
  assert_contains YAML-BROWSER-VARIABLE "$F" 'density: ${DA_E2E_DENSITY}' "the variable reference is stored, not a value"
  assert_contains CREATE-BROWSER-VARIABLES "$LOGS/create-post-browser.json" "DA_E2E_DENSITY_INTEGRATION" "action:create lists the variables to declare per major branch"
  (cd "$WORK" && git add -A && git commit -q -m "Deployment actions" && git push -q)
fi

# --------------------------------------------------------------- check: the validation job
if step check; then
  # The commit pushed last: GitHub can still answer the previous head right after a push, whose run
  # the push cancels
  head_sha=$(git -C "$WORK" rev-parse HEAD)
  ci_wait_check "$PR_NUMBER" "$head_sha" check
  if [ "$(cat "$LOGS/check.code")" = "0" ]; then result CHECK OK "validation job succeeded"; else
    result CHECK FAIL "validation job failed, see check.log"
    CHECK_FAILED=1
  fi
  L="$LOGS/check.log"
  assert_contains CHECK-PRE-COMMAND "$L" "DA_E2E_PRE_COMMAND_MARKER" "pre command (context all) runs in the validation"
  assert_contains CHECK-REMOVE "$L" "Removed 1 item(s) from" "remove-packagexml-items runs in the validation"
  assert_absent CHECK-NO-UAP "$L" "Changed accessPolicies" "no policy activated nor applied by a validation"
  if grep -qE "Dry run: (would change density|densitySettings already matches)" "$L"; then result CHECK-BROWSER-DRY-RUN OK "the browser action only read the org in the validation"; else result CHECK-BROWSER-DRY-RUN FAIL "no dry run of the browser action in check.log"; fi
  assert_absent CHECK-BROWSER-NOT-APPLIED "$L" "Changed density" "the validation changed no setting"
  assert_absent CHECK-NO-PROJECT-ONCE "$L" "DA_E2E_PROJECT_ONCE_MARKER" "no deployment-only command in a validation"
  ci_pr_comments "$PR_NUMBER" check-comments
  C="$LOGS/check-comments.log"
  for label in "DA E2E pre command" "DA E2E remove skipped class" "DA E2E apex account" "DA E2E run batch" "DA E2E schedule batch" "DA E2E policy apply to all" "DA E2E browser density" "DA E2E manual step"; do
    assert_contains "CHECK-COMMENT-${label// /-}" "$C" "$label" "action listed in the Pull Request comments"
  done
fi

# --------------------------------------------------------------- deploy: merge, deployment job
if step deploy && [ -n "${CHECK_FAILED:-}" ]; then
  result DEPLOY SKIP "validation failed: the Pull Request is not merged"
elif step deploy; then
  gh pr merge "$PR_NUMBER" -R "$REPO" --merge >>"$LOGS/build.log" 2>&1
  sleep 10
  merge_sha=$(ci_merge_sha "$PR_NUMBER")
  save MERGE_SHA "$merge_sha"
  ci_wait_deploy integration "$merge_sha" deploy
  if [ "$(cat "$LOGS/deploy.code")" = "0" ]; then result DEPLOY OK "deployment job succeeded"; else result DEPLOY FAIL "deployment job failed, see deploy.log"; fi
fi

# --------------------------------------------------------------- assert-deploy: logs, comments, org
# Reads the org as the deployment job left it: replay it before the rerun step, never after
if step assert-deploy; then
  L="$LOGS/deploy.log"
  # context all + runOnlyOnceByOrg: the validation job ran it, so it counts as done in integration
  assert_contains DEP-PRE-COMMAND "$L" "Skipping DA E2E pre command (from PR #$PR_NUMBER): already run in integration" "pre command run by the validation is not run again"
  assert_contains DEP-REMOVE "$L" "Removed 1 item(s) from" "E2ESkipped removed from the deployment package"
  assert_contains DEP-PROJECT-ONCE "$L" "DA_E2E_PROJECT_ONCE_MARKER" "project command ran"
  assert_contains DEP-PROJECT-UAP-RAN "$L" "Running action DA E2E project policy every time" "project policy action (no runOnlyOnceByOrg key) ran"
  assert_contains DEP-UAP-BROWSERFORCE "$L" "Changed accessPolicies" "Browserforce activated the policy and applied it to all users in the CI container"
  if grep -qE "Changed density|densitySettings already matches the org" "$L"; then result DEP-BROWSER OK "the browser action applied densitySettings"; else result DEP-BROWSER FAIL "no Browserforce result for densitySettings in deploy.log"; fi
  # The check job ran a dry run only: it must not count as run in integration
  assert_absent DEP-BROWSER-NOT-SKIPPED "$L" "Skipping DA E2E browser density (from PR #$PR_NUMBER): already run" "the dry run of the validation did not count as run"
  assert_contains DEP-SCHEDULE "$L" "Successfully scheduled job 'E2EBatch_Schedule'" "schedule-batch scheduled the class"
  # The org
  status=$(policy_status)
  if [ "$status" = "Active" ]; then result ORG-POLICY OK "policy Active after the deployment"; else result ORG-POLICY FAIL "policy is $status after the deployment"; fi
  uac=$(latest_uac)
  if [ -n "$uac" ] && [ "$uac" != "<query failed>" ] && [ "$uac" != "${UAC_BEFORE_DEPLOY:-}" ]; then result ORG-UAC OK "new UserAccessChange ($uac)"; else result ORG-UAC FAIL "no new UserAccessChange (before ${UAC_BEFORE_DEPLOY:-none}, now ${uac:-none})"; fi
  assert_count ORG-PSA "SELECT COUNT() FROM PermissionSetAssignment WHERE PermissionSet.Name = 'UAP_Spike_PS' AND Assignee.Username LIKE 'da-e2e-user%'" ge 1 "Apply To All gave the permission set back"
  desc=$(soql_value "SELECT Description FROM Account WHERE Name = 'DA_E2E_APEX' LIMIT 1" "j.result.records[0]?.Description")
  apex_count=$(soql_count "SELECT COUNT() FROM Account WHERE Name = 'DA_E2E_APEX'")
  if [ "$desc" = "batched-by-da-e2e" ]; then
    result ORG-APEX-BATCH OK "apex created the account, run-batch updated it"
  elif [ "${apex_count:-0}" -ge 1 ] && grep -q "completed less than 180 minutes ago" "$L"; then
    # A scratch org kept from a run of the last 3 hours: run-batch rightly launches no new job
    result ORG-APEX-BATCH SKIP "apex created the account; run-batch launched no job, one completed in this org less than 3 hours ago (as designed)"
  elif [ "${apex_count:-0}" -ge 1 ]; then
    result ORG-APEX-BATCH FAIL "apex created the account, but run-batch did not update it (description '${desc}')"
  else
    result ORG-APEX-BATCH FAIL "no DA_E2E_APEX account: the apex action did not create it"
  fi
  assert_count ORG-CRON "SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = 'E2EBatch_Schedule'" eq 1 "E2EBatch_Schedule scheduled"
  assert_count ORG-SKIPPED "SELECT COUNT() FROM ApexClass WHERE Name = 'E2ESkipped'" eq 0 "E2ESkipped not deployed"
  ci_pr_comments "$PR_NUMBER" deploy-comments
  C="$LOGS/deploy-comments.log"
  # The marker of the manual step for integration: only the deployment job writes it, the validation
  # comment lists the label alone
  manual_id=$(action_field "$LOGS/pr-actions.yml" manual id)
  assert_contains DEP-COMMENT-MANUAL "$C" "sfdx-hardis-manual-action id:$manual_id org:integration" "manual step to do in integration, in the deployment comment"
  assert_absent DEP-COMMENT-FAILED "$C" "❌" "no failed action in the comments"
fi

# --------------------------------------------------------------- rerun: once per org versus every deployment
if step rerun; then
  prepare_org RERUN
  ci_rerun deploy-rerun deploy
  if [ "$(cat "$LOGS/deploy-rerun.code")" = "0" ]; then result RERUN OK "deployment job rerun succeeded"; else result RERUN FAIL "deployment job rerun failed, see deploy-rerun.log"; fi
  L="$LOGS/deploy-rerun.log"
  assert_contains RERUN-PRE-ONCE "$L" "DA E2E pre command (from PR #$PR_NUMBER): already run" "pre command skipped: already run in the org"
  assert_contains RERUN-APEX-ONCE "$L" "DA E2E apex account (from PR #$PR_NUMBER): already run" "apex action skipped: already run"
  assert_contains RERUN-BATCH-ONCE "$L" "DA E2E run batch (from PR #$PR_NUMBER): already run" "run-batch skipped: already run"
  assert_contains RERUN-PROJECT-ONCE "$L" "Skipping DA E2E project command once: already run" "project command (no runOnlyOnceByOrg key, once per org by default) skipped"
  assert_contains RERUN-PROJECT-UAP-RAN "$L" "Running action DA E2E project policy every time" "project policy action (no runOnlyOnceByOrg key, every deployment for its type) ran again"
  assert_absent RERUN-PR-UAP-RAN "$L" "DA E2E policy apply to all (from PR #$PR_NUMBER): already run" "PR policy action runs again"
  assert_contains RERUN-UAP-APPLIED "$L" "Changed accessPolicies" "Browserforce activated and applied the policy again"
  assert_contains RERUN-BROWSER-ONCE "$L" "DA E2E browser density (from PR #$PR_NUMBER): already run" "browser action skipped: already run in the org"
  assert_count RERUN-ORG-PSA "SELECT COUNT() FROM PermissionSetAssignment WHERE PermissionSet.Name = 'UAP_Spike_PS' AND Assignee.Username LIKE 'da-e2e-user%'" ge 1 "permission set given back again"
  status=$(policy_status)
  if [ "$status" = "Active" ]; then result RERUN-ORG-POLICY OK "policy Active after the rerun"; else result RERUN-ORG-POLICY FAIL "policy is $status after the rerun"; fi
  uac=$(latest_uac)
  if [ -n "$uac" ] && [ "$uac" != "<query failed>" ] && [ "$uac" != "${UAC_BEFORE_RERUN:-}" ]; then result RERUN-ORG-UAC OK "new UserAccessChange ($uac)"; else result RERUN-ORG-UAC FAIL "no new UserAccessChange (before ${UAC_BEFORE_RERUN:-none}, now ${uac:-none})"; fi
  # Accounts were deleted before the rerun and the apex action did not run again
  assert_count RERUN-ORG-APEX "SELECT COUNT() FROM Account WHERE Name = 'DA_E2E_APEX'" eq 0 "apex action not run twice"
fi

# --------------------------------------------------------------- report
if step report; then
  ok=$(grep -c $'\tOK\t' "$LOGS/results.tsv")
  fail=$(grep -c $'\tFAIL\t' "$LOGS/results.tsv")
  {
    echo "# Deployment action types e2e - $RUN"
    echo
    echo "- sfdx-hardis branch: $SFDX_HARDIS_BRANCH ($(git -C "$ROOT" rev-parse --short HEAD))"
    echo "- repository: https://github.com/${REPO:-?} (Pull Request #${PR_NUMBER:-?})"
    echo "- org: $ORG"
    echo "- result: $ok OK, $fail FAIL"
    echo
    echo "| Check | Result | Detail |"
    echo "|-------|--------|--------|"
    awk -F'\t' '{gsub(/\|/,"\\|",$3); printf "| %s | %s | %s |\n", $1, $2, $3}' "$LOGS/results.tsv"
  } >"$LOGS/report.md"
  echo "Report: $LOGS/report.md ($ok OK, $fail FAIL)"
fi
