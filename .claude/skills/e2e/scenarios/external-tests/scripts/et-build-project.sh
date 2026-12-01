#!/usr/bin/env bash
# Sample project of the external tests end to end test, written in a new folder $WORK: an Apex class
# and its test (run by aer on the sources), the gates of the project, the TestZeus environment of
# each branch, and a generic ticketing provider so HEL-<n> in a Pull Request title is a ticket.
#
#   WORK=<new folder> TR_PREFIX=<testzeus prefix> bash et-build-project.sh
set -euo pipefail

: "${WORK:?set WORK to a new folder}"
PREFIX="${TR_PREFIX:-sfdx_hardis_e2e}"
API="${API:-66.0}"
if [ -e "$WORK" ]; then
  echo "ERROR: $WORK already exists" >&2
  exit 1
fi
mkdir -p "$WORK"
cd "$WORK"
git init -q -b main
mkdir -p config/branches manifest force-app/main/default/{classes,labels}

cat >sfdx-project.json <<JSON
{
  "packageDirectories": [{ "path": "force-app", "default": true }],
  "name": "sfdx-hardis-tr-e2e",
  "namespace": "",
  "sfdcLoginUrl": "https://login.salesforce.com",
  "sourceApiVersion": "$API"
}
JSON
printf '**/jsconfig.json\n**/.eslintrc.json\n' >.forceignore
printf '.sf/\n.sfdx/\nhardis-report/\nconfig/user/\nnode_modules/\naer-results/\n' >.gitignore

meta() {
  printf '<?xml version="1.0" encoding="UTF-8"?>\n<ApexClass xmlns="http://soap.sforce.com/2006/04/metadata">\n    <apiVersion>%s</apiVersion>\n    <status>Active</status>\n</ApexClass>\n' "$API" >"force-app/main/default/classes/$1.cls-meta.xml"
}
cat >force-app/main/default/classes/HeliosQuote.cls <<'APEX'
public with sharing class HeliosQuote {
    public static Decimal total(Decimal panels, Decimal unitPrice) {
        return panels * unitPrice;
    }
}
APEX
meta HeliosQuote
cat >force-app/main/default/classes/HeliosQuoteTest.cls <<'APEX'
@IsTest
private class HeliosQuoteTest {
    @IsTest
    static void computesTheTotal() {
        System.assertEquals(1200, HeliosQuote.total(4, 300));
    }
}
APEX
meta HeliosQuoteTest

cat >force-app/main/default/labels/CustomLabels.labels-meta.xml <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<CustomLabels xmlns="http://soap.sforce.com/2006/04/metadata">
    <labels>
        <fullName>TR_E2E_Label</fullName>
        <language>en_US</language>
        <protected>false</protected>
        <shortDescription>TR E2E Label</shortDescription>
        <value>version 1</value>
    </labels>
</CustomLabels>
XML

cat >manifest/package.xml <<XML
<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>*</members>
        <name>ApexClass</name>
    </types>
    <types>
        <members>*</members>
        <name>CustomLabels</name>
    </types>
    <version>$API</version>
</Package>
XML

# aer: the free version, installed in the job; its JUnit report becomes the result of the gate
# shellcheck disable=SC2016 # expanded by the CI job, not here
AER_RUN='echo y | sf plugins install @octoberswimmer/aer-sf-plugin >/dev/null 2>&1; sf aer apex run test --install-aer --test-level RunLocalTests --result-format junit --output-dir aer-results; cp aer-results/test-result.xml "$SFDX_HARDIS_EXTERNAL_TEST_REPORT_FILE"'

cat >config/.sfdx-hardis.yml <<YAML
projectName: sfdx-hardis-tr-e2e
developmentBranch: integration
useDeltaDeployment: false
testLevel: NoTestRun
genericTicketingProviderRegex: "(HEL-[0-9]+)"
genericTicketingProviderUrlBuilder: "https://tickets.helios-solar.demo/browse/{REF}"
externalTestProviders:
  - provider: testzeus
  - provider: generic
    label: aer
externalTestsPreDeploy:
  - id: apex-aer
    label: Apex tests on the sources (aer)
    provider: generic
    mode: run
    scope: suites
    suites: [all]
    includeTargetBranches: [integration, uat]
    parameters:
      needsOrg: false
      runCommand: '$AER_RUN'
  - id: e2e-tickets
    label: End to end tests of the tickets (TestZeus)
    provider: testzeus
    mode: check
    scope: tickets
    maxAgeDays: 7
    includeTargetBranches: [uat]
  - id: smoke-suite
    label: Smoke suite before uat (TestZeus)
    provider: testzeus
    mode: run
    scope: suites
    suites: [${PREFIX}_smoke]
    timeoutMinutes: 40
    includeTargetBranches: [uat]
externalTestsPostDeploy:
  - id: e2e-after-deploy
    label: End to end tests of the deployed tickets (TestZeus)
    provider: testzeus
    scope: tickets
YAML

printf 'mergeTargets:\n  - uat\nexternalTestEnvironment: %s_integration\n' "$PREFIX" >config/branches/.sfdx-hardis.integration.yml
printf 'mergeTargets:\n  - preprod\nexternalTestEnvironment: %s_uat\n' "$PREFIX" >config/branches/.sfdx-hardis.uat.yml
printf 'mergeTargets:\n  - main\n' >config/branches/.sfdx-hardis.preprod.yml
printf 'mergeTargets: []\n' >config/branches/.sfdx-hardis.main.yml

git add -A
git commit -q -m "Sample project of the external tests end to end test"
echo "Project written in $WORK"
