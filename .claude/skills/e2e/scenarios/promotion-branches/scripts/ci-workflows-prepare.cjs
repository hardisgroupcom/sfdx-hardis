#!/usr/bin/env node
/*
 * Writes the CI files of a real CI end to end repository (runbook section 6quinquies): the
 * sfdx-hardis templates of the provider, with as few changes as possible:
 *
 *   - before the sfdx-hardis commands, a step that clones sfdx-hardis on the branch under test,
 *     builds it and links it with `sf plugins link`, so the jobs run the code of the branch, not the
 *     release of the Docker image;
 *   - the SFDX_AUTH_URL_<BRANCH> logins, so the four major branches log in to a throwaway org
 *     without the JWT connected app a real project uses (GitHub: secrets passed in the env block of
 *     the step; GitLab: project CI/CD variables, which reach the jobs with no change to the YAML;
 *     Azure: secret pipeline variables mapped in the env block; Bitbucket: secured repository
 *     variables, which reach the steps with no change to the YAML).
 *
 *   node ci-workflows-prepare.cjs [--provider github|gitlab|azure|bitbucket] [--bundle <file>] [--org-lock] \
 *     <sfdx-hardis root> <repository root> <sfdx-hardis branch>
 *
 * Every file written is parsed back as YAML and checked (the link step is there, the logins are
 * mapped...) before the script ends, so a syntax error stops the run before a repository exists and
 * before a build minute is spent. --provider bitbucket also validates the file against the public
 * JSON schema of bitbucket-pipelines.yml (one GET; when it cannot be read, a warning, not a stop).
 *
 * The major branch deployment check (sf hardis:project:deploy:smart --check --major-branch-check) is
 * written too, with the same link step and logins, when defaults/ci holds its template (a missing
 * template is a warning, not a stop, so the scenarios that do not use it run as before):
 * GitHub check-major-branch-deploy.yml, Azure azure-pipelines-major-branch-check.yml, Bitbucket the
 * custom pipeline check-major-branch-deployment; on GitLab it is the job
 * check_deploy_to_current_branch_org, linked like the other sfdx-hardis jobs.
 *
 * --provider github (default): .github/workflows/check-deploy.yml and process-deploy.yml (and
 *   check-major-branch-deploy.yml).
 * --provider gitlab: .gitlab-ci.yml, where the sfdx-hardis jobs (check_deploy_to_target_branch_org,
 *   check_deploy_to_current_branch_org, deploy_to_org) get a before_script with the link step, and
 *   .gitlab-ci-config.yml, where DEPLOY_BRANCHES names the four major branches and USE_SCRATCH_ORGS
 *   is "false" (no Dev Hub in this test). The jobs keep the `tags` of the template: GITLAB_RUNNER_TAG
 *   (default `ubuntu`) must be one of them, or the script stops, since the group runners of the test
 *   group do not run untagged jobs.
 *   --bundle <file> also writes the two GitLab files as one document (the include replaced by the
 *   variables it holds), for the CI lint API, which cannot resolve a local include it does not hold.
 * --provider azure: azure-pipelines-checks.yml and azure-pipelines-deployment.yml at the root of the
 *   repository (the paths the pipeline definitions point at). A step before the sfdx-hardis one links
 *   the branch; the logins come from secret pipeline variables mapped in the env block; the checks
 *   pipeline gets `trigger: none` (the build validation policy of each major branch runs it on Pull
 *   Requests, which the template comment asks to set by hand), the deployment pipeline a CI trigger
 *   on the four major branches and `pr: none`; azure-pipelines-major-branch-check.yml keeps the
 *   `trigger: none` and `pr: none` of its template (a run queues it on a branch through the API).
 *   The MegaLinter job of the checks template is left
 *   out (the free tier has one parallel job and 1800 minutes a month), and so is its scratch org
 *   tests job (no Dev Hub in this test). AZURE_E2E_CI_TOKEN=pat maps
 *   CI_SFDX_HARDIS_AZURE_TOKEN to a secret variable holding the PAT instead of $(System.AccessToken)
 *   (see ci-provider-azure.sh).
 * --provider bitbucket: bitbucket-pipelines.yml, the link commands before `sf hardis:auth:login` in
 *   each step running it (pull request, branches, and the custom major branch check), with a cache of the clone (`sfdxhardislink`, /tmp/sfdx-hardis: a later step fetches
 *   the branch into it and reuses node_modules). The MegaLinter step of the pull request pipeline is
 *   left out (build minutes), and so is its scratch org tests step (no Dev Hub in this test). The
 *   logins and the token are repository variables, set by ci-provider-bitbucket.sh.
 *
 * SFDX_HARDIS_REPO (default https://github.com/hardisgroupcom/sfdx-hardis.git) is the repository the jobs
 * clone the branch from: the fork of a contributor, to test the branch of their Pull Request.
 *
 * GitLab: the jobs that extend .cancel_deployment_simulation_on_job_cancel keep the build in the builds volume
 * ($CI_BUILDS_DIR), and the after_script of that template prints CI_JOB_STATUS and links the build again: the
 * Docker executor runs it in a new container, where /tmp/sfdx-hardis and the link are gone.
 *
 * --org-lock turns on the optional "one job at a time per org" blocks of the templates: in each block
 * (a comment holding "Optional: one job at a time per org" and the count of lines to uncomment, then a
 * "Doc:" line), the lines after the Doc line are uncommented; on GitHub, the workflow "# queue: max" of
 * process-deploy.yml too. It stops when a file of the provider holds fewer blocks than expected, so a
 * reworded template cannot leave the lock off. GitLab: nothing to do, the lock is on in the template.
 * Azure: refused, the lock is an Exclusive lock check set up by hand.
 *
 * With SFDX_HARDIS_IMAGE set (ghcr.io/hardisgroupcom/sfdx-hardis-ubuntu:beta for instance), the jobs
 * run in that image instead of `:latest`, and the branch argument may be `-`: no link step, the jobs
 * run the release the image holds. A step prints `sf plugins` so the version can be asserted.
 *
 * A new provider adds a writer to WRITERS: it receives (root, target, branch), writes its files and
 * returns them as [{ file, check(doc) }], check throwing when the parsed document is wrong.
 */
const fs = require('fs');
const path = require('path');
const env = require('./env-lib.cjs');

env.loadEnv(['GITLAB_RUNNER_TAG', 'AZURE_E2E_CI_TOKEN', 'SFDX_HARDIS_IMAGE', 'SFDX_HARDIS_REPO', 'E2E_BROWSERFORCE_REPO', 'E2E_BROWSERFORCE_BRANCH']);
// Browserforce built from a branch, linked after sfdx-hardis: a browser deployment action needs
// features of a Browserforce release that may not be published yet. Both unset: the image's one.
const BROWSERFORCE_REPO = process.env.E2E_BROWSERFORCE_REPO || 'https://github.com/amtrack/sfdx-browserforce-plugin.git';
const BROWSERFORCE_BRANCH = process.env.E2E_BROWSERFORCE_BRANCH || '';
const MAJOR_BRANCHES = ['INTEGRATION', 'UAT', 'PREPROD', 'MAIN'];
// The repository the jobs clone the branch under test from: a fork for a Pull Request of a contributor
const SFDX_HARDIS_REPO = process.env.SFDX_HARDIS_REPO || 'https://github.com/hardisgroupcom/sfdx-hardis.git';
const BITBUCKET_SCHEMA_URL = 'https://api.bitbucket.org/schemas/pipelines-configuration';
const LINK_MARKER = 'sf plugins link /tmp/sfdx-hardis';
// The major branch deployment check of each provider (GitLab: a job of .gitlab-ci.yml)
const GITHUB_MAJOR_CHECK = 'check-major-branch-deploy.yml';
const AZURE_MAJOR_CHECK = 'azure-pipelines-major-branch-check.yml';
const BITBUCKET_MAJOR_CHECK = 'check-major-branch-deployment';
// GitLab: the template the check jobs extend to cancel their simulation in the after_script of a
// cancelled job, and where those jobs keep the build of the branch under test for it
const GITLAB_CANCEL_TEMPLATE = '.cancel_deployment_simulation_on_job_cancel';
const GITLAB_PERSISTED_BUILD = '$CI_BUILDS_DIR/.e2e-sfdx-hardis-$CI_JOB_ID';
// An Azure Pipelines container job runs its steps as a user the agent creates, not as root, and the
// image keeps the plugins in a folder of root (SF_DATA_DIR=/usr/local/lib): the link needs sudo,
// which the image ships for that agent. HOME is root's for that command: with the HOME of the step
// user, root creates ~/.sf and the next sf command of the job cannot write its log there
const AZURE_LINK_PREFIX = 'sudo env "PATH=$PATH" "SF_DATA_DIR=$SF_DATA_DIR" HOME=/root ';
const image = process.env.SFDX_HARDIS_IMAGE || '';
// --org-lock: the "one job at a time per org" blocks each template file must hold, by provider
const ORG_LOCK_HEADER = 'Optional: one job at a time per org';
const ORG_LOCK_EXPECTED = {
  github: { 'check-deploy.yml': 1, 'process-deploy.yml': 1, [GITHUB_MAJOR_CHECK]: 1 },
  bitbucket: { 'bitbucket-pipelines.yml': 3 },
  gitlab: {},
};
const orgLockFound = {};

const { provider, bundle, orgLock, positional } = parseArgs(process.argv.slice(2));
const [root, target, branch] = positional;
if (!root || !target || !branch) {
  console.error(
    'usage: ci-workflows-prepare.cjs [--provider github|gitlab|azure|bitbucket] [--bundle <file>] [--org-lock] <sfdx-hardis root> <repository root> <sfdx-hardis branch>',
  );
  process.exit(2);
}
const WRITERS = { github: writeGitHub, gitlab: writeGitLab, azure: writeAzure, bitbucket: writeBitbucket };
if (!WRITERS[provider]) {
  console.error(`unknown provider ${provider}: ${Object.keys(WRITERS).join(', ')}`);
  process.exit(2);
}
if (orgLock && !ORG_LOCK_EXPECTED[provider]) {
  fail(`--org-lock: not available for ${provider}, its lock is set up by hand (see the doc of one job at a time per org)`);
}
const written = WRITERS[provider](root, target, branch) || [];
if (orgLock) {
  checkOrgLockFound();
}
checkWrittenFiles(written, provider === 'bitbucket').catch((e) => fail(`YAML check failed: ${e.message}`));

function parseArgs(args) {
  const result = { provider: 'github', bundle: '', orgLock: false, positional: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--provider') {
      result.provider = args[++i] || '';
    } else if (args[i] === '--org-lock') {
      result.orgLock = true;
    } else if (args[i] === '--bundle') {
      result.bundle = args[++i] || '';
    } else {
      result.positional.push(args[i]);
    }
  }
  return result;
}

// ------------------------------------------------------------------ GitHub Actions
function writeGitHub(sfdxHardisRoot, repositoryRoot, sfdxHardisBranch) {
  const versionStep = [
    `      # E2E ONLY: sfdx-hardis of the image ${image}`,
    `      - name: E2E ONLY - sfdx-hardis version`,
    '        run: sf plugins',
  ];
  const linkStep =
    sfdxHardisBranch === '-'
      ? versionStep
      : [
          `      # E2E ONLY: sfdx-hardis built from its branch ${sfdxHardisBranch}`,
          `      - name: E2E ONLY - sfdx-hardis from ${sfdxHardisBranch}`,
          '        run: |',
          ...linkCommands(sfdxHardisBranch, '').map((l) => `          ${l}`),
        ];
  const authLines = MAJOR_BRANCHES.map((b) => `          SFDX_AUTH_URL_${b}: \${{ secrets.SFDX_AUTH_URL_${b} }}`);

  const templateDir = path.join(sfdxHardisRoot, 'defaults', 'ci', '.github', 'workflows');
  const outDir = path.join(repositoryRoot, '.github', 'workflows');
  fs.mkdirSync(outDir, { recursive: true });
  const authCheck = 'SFDX_AUTH_URL_MAIN: ${{ secrets.SFDX_AUTH_URL_MAIN }}';
  const files = [];
  for (const name of ['check-deploy.yml', 'process-deploy.yml']) {
    const file = writeGitHubWorkflow(path.join(templateDir, name), path.join(outDir, name), linkStep, authLines, false);
    files.push({ file, check: (doc, text) => checkText(name, text, sfdxHardisBranch, [authCheck]) });
  }
  // The major branch deployment check: workflow_dispatch is how a run starts it (a schedule only
  // runs on the default branch, at its own time); its matrix job runs sf hardis:auth:login
  const majorTemplate = path.join(templateDir, GITHUB_MAJOR_CHECK);
  if (fs.existsSync(majorTemplate)) {
    const file = writeGitHubWorkflow(majorTemplate, path.join(outDir, GITHUB_MAJOR_CHECK), linkStep, authLines, true);
    files.push({
      file,
      check: (doc, text) => {
        checkText(GITHUB_MAJOR_CHECK, text, sfdxHardisBranch, [authCheck, '--major-branch-check']);
        if (!doc.on || typeof doc.on !== 'object' || !('workflow_dispatch' in doc.on)) {
          throw new Error(`${GITHUB_MAJOR_CHECK}: no workflow_dispatch trigger, a run cannot start it`);
        }
      },
    });
  } else {
    console.warn(`WARN ${GITHUB_MAJOR_CHECK}: no template in defaults/ci/.github/workflows, not written`);
  }
  return files;
}

// One GitHub workflow: the link step before the sfdx-hardis step, the logins in its env block, the
// image of SFDX_HARDIS_IMAGE (every container line when allContainers, else the first one). The
// sfdx-hardis step is the "Login & ..." one, else the step whose script runs sf hardis:auth:login
function writeGitHubWorkflow(template, file, linkStep, authLines, allContainers) {
  const name = path.basename(file);
  const lines = readTemplate(template);
  let loginIndex = lines.findIndex((l) => /^ {6}- name: Login & /.test(l));
  if (loginIndex < 0) {
    const runIndex = lines.findIndex((l) => /sf hardis:auth:login(\s|$)/.test(l));
    loginIndex = runIndex;
    while (loginIndex > 0 && !/^ {6}- /.test(lines[loginIndex])) {
      loginIndex--;
    }
    if (runIndex < 0 || loginIndex <= 0) {
      fail(`${name}: no "Login & ..." step and no step running sf hardis:auth:login`);
    }
  }
  let stepEnd = lines.findIndex((l, i) => i > loginIndex && /^ {0,6}\S/.test(l));
  if (stepEnd < 0) {
    stepEnd = lines.length;
  }
  let envIndex = lines.findIndex((l, i) => i > loginIndex && i < stepEnd && /^ {8}env:\s*$/.test(l));
  if (envIndex < 0) {
    if (!allContainers) {
      fail(`${name}: no env block in the sfdx-hardis step`);
    }
    // the logins need one: right under the first line of the step
    lines.splice(loginIndex + 1, 0, '        env: # E2E ONLY: the logins of the test');
    envIndex = loginIndex + 1;
  }
  if (image) {
    const containers = lines.map((l, i) => (/^ {4}container: /.test(l) ? i : -1)).filter((i) => i >= 0);
    if (containers.length === 0) {
      fail(`${name}: no container line`);
    }
    for (const index of allContainers ? containers : containers.slice(0, 1)) {
      lines[index] = `    container: ${image}`;
    }
  }
  lines.splice(envIndex + 1, 0, ...authLines);
  lines.splice(loginIndex, 0, ...linkStep);
  fs.writeFileSync(file, lines.join('\n'));
  console.log(`written ${file}`);
  return file;
}

// ------------------------------------------------------------------ GitLab CI
function writeGitLab(sfdxHardisRoot, repositoryRoot, sfdxHardisBranch) {
  const runnerTag = process.env.GITLAB_RUNNER_TAG || 'ubuntu';
  const sfdxHardisJobs = ['check_deploy_to_target_branch_org', 'check_deploy_to_current_branch_org', 'deploy_to_org'];
  const templates = path.join(sfdxHardisRoot, 'defaults', 'ci');
  const main = readTemplate(path.join(templates, '.gitlab-ci.yml'));
  const config = readTemplate(path.join(templates, '.gitlab-ci-config.yml'));

  const commands =
    sfdxHardisBranch === '-'
      ? [`# E2E ONLY: sfdx-hardis of the image ${image}`, 'sf plugins']
      : [`# E2E ONLY: sfdx-hardis built from its branch ${sfdxHardisBranch}`, ...linkCommands(sfdxHardisBranch, '$CI_PROJECT_DIR')];
  const beforeScript = ['  before_script:', ...commands.map((l) => (l.startsWith('#') ? `    ${l}` : `    - ${yamlScalar(l)}`))];
  // A job that extends the cancellation template runs sf hardis:project:deploy:cancel in its after_script,
  // which the Docker executor runs in a NEW container: /tmp/sfdx-hardis and the link are gone there, and the
  // image release may not hold the command yet. The build goes to the builds volume, which that container
  // sees, and the after_script links it again (see gitLabCancelAfterScript)
  const persistedBeforeScript = [
    '  before_script:',
    `    # E2E ONLY: the build is kept in the builds volume, the after_script of a cancelled job links it again`,
    `    - ${yamlScalar(`rm -rf /tmp/sfdx-hardis "${GITLAB_PERSISTED_BUILD}" && mkdir -p "${GITLAB_PERSISTED_BUILD}" && ln -s "${GITLAB_PERSISTED_BUILD}" /tmp/sfdx-hardis`)}`,
    ...commands.map((l) => (l.startsWith('#') ? `    ${l}` : `    - ${yamlScalar(l)}`)),
  ];
  const cancelTemplateStart = main.findIndex((l) => l === `${GITLAB_CANCEL_TEMPLATE}:`);

  for (const job of sfdxHardisJobs) {
    const start = main.findIndex((l) => l === `${job}:`);
    if (start < 0) {
      fail(`.gitlab-ci.yml: no job ${job}`);
    }
    let end = main.findIndex((l, i) => i > start && /^\S/.test(l));
    if (end < 0) {
      end = main.length;
    }
    const body = main.slice(start, end);
    if (body.some((l) => /^ {2}before_script:/.test(l))) {
      fail(`.gitlab-ci.yml: job ${job} already has a before_script, the link step would replace it`);
    }
    const tagsIndex = body.findIndex((l) => /^ {2}tags:\s*$/.test(l));
    const tags = [];
    for (let i = tagsIndex + 1; tagsIndex >= 0 && i < body.length && /^ {4}(#|- )/.test(body[i]); i++) {
      const m = body[i].match(/^ {4}- (\S+)/);
      if (m) {
        tags.push(m[1]);
      }
    }
    if (!tags.includes(runnerTag)) {
      fail(`.gitlab-ci.yml: job ${job} has tags [${tags.join(', ')}], the runners need ${runnerTag} (GITLAB_RUNNER_TAG)`);
    }
    // right after the stage line: the job keeps every key of the template
    const stageIndex = body.findIndex((l) => /^ {2}stage:/.test(l));
    const extendsCancel = sfdxHardisBranch !== '-' && body.some((l) => l.trim() === `extends: ${GITLAB_CANCEL_TEMPLATE}`);
    main.splice(start + (stageIndex < 0 ? 1 : stageIndex + 1), 0, ...(extendsCancel ? persistedBeforeScript : beforeScript));
  }
  if (cancelTemplateStart >= 0 && sfdxHardisBranch !== '-') {
    gitLabCancelAfterScript(main);
  }
  if (image) {
    const imageIndex = main.findIndex((l) => /^image: /.test(l));
    if (imageIndex < 0) {
      fail('.gitlab-ci.yml: no top-level image line');
    }
    main[imageIndex] = `image: ${image}`;
  }

  const e2eVariables = {
    DEPLOY_BRANCHES: '/^(integration|uat|preprod|main)$/ # E2E ONLY: the four major branches of the test',
    USE_SCRATCH_ORGS: '"false" # E2E ONLY: no Dev Hub in this test',
  };
  for (const [name, value] of Object.entries(e2eVariables)) {
    const index = config.findIndex((l) => new RegExp(`^ {2}${name}:`).test(l));
    if (index < 0) {
      fail(`.gitlab-ci-config.yml: no variable ${name}`);
    }
    config[index] = `  ${name}: ${value}`;
  }

  const mainFile = path.join(repositoryRoot, '.gitlab-ci.yml');
  const configFile = path.join(repositoryRoot, '.gitlab-ci-config.yml');
  fs.writeFileSync(mainFile, main.join('\n'));
  fs.writeFileSync(configFile, config.join('\n'));
  console.log(`written ${mainFile} and .gitlab-ci-config.yml`);
  if (bundle) {
    writeGitLabBundle(main, config, bundle);
  }
  return [
    {
      file: mainFile,
      check: (doc, text) => {
        checkText('.gitlab-ci.yml', text, sfdxHardisBranch, []);
        for (const job of sfdxHardisJobs) {
          if (!doc[job] || !Array.isArray(doc[job].before_script)) {
            throw new Error(`.gitlab-ci.yml: job ${job} has no before_script after parsing`);
          }
        }
      },
    },
    { file: configFile, check: () => {} },
  ];
}

// The after_script of the cancellation template: first a line that prints the status of the job (the
// deploy-cancel scenario reads it, a timeout shows there), then the build linked again in the new container
// of a job the template's hook acts on, then the template's own script, then the build removed from the builds volume
function gitLabCancelAfterScript(main) {
  const start = main.findIndex((l) => l === `${GITLAB_CANCEL_TEMPLATE}:`);
  const afterIndex = main.findIndex((l, i) => i > start && /^ {2}after_script:\s*$/.test(l));
  if (afterIndex < 0) {
    fail(`.gitlab-ci.yml: ${GITLAB_CANCEL_TEMPLATE} has no after_script`);
  }
  let end = afterIndex + 1;
  while (end < main.length && (/^ {4}/.test(main[end]) || main[end].trim() === '')) {
    end++;
  }
  while (end > afterIndex + 1 && main[end - 1].trim() === '') {
    end--;
  }
  const relink =
    `if [ "$CI_JOB_STATUS" != "success" ] && [ -f .cache/sfdx-hardis/running-deployment-simulation.json ]; then if [ -d "${GITLAB_PERSISTED_BUILD}/lib" ]; then rm -rf /tmp/sfdx-hardis && ` +
    `ln -s "${GITLAB_PERSISTED_BUILD}" /tmp/sfdx-hardis && sf plugins link /tmp/sfdx-hardis --no-install && sf plugins; ` +
    `else echo "E2E after_script: no build in ${GITLAB_PERSISTED_BUILD}"; fi; fi`;
  main.splice(end, 0, `    - ${yamlScalar(`rm -rf "${GITLAB_PERSISTED_BUILD}"`)}`);
  main.splice(
    afterIndex + 1,
    0,
    '    # E2E ONLY: the status the after_script sees, and the build of the branch under test linked again',
    `    - ${yamlScalar('echo "E2E after_script CI_JOB_STATUS=$CI_JOB_STATUS"')}`,
    `    - ${yamlScalar(relink)}`,
  );
}

// One document for the CI lint API: the include removed, the variables of the config file added to
// the variables block of the main file (the only key the config file holds)
function writeGitLabBundle(main, config, file) {
  const lines = [...main];
  const includeIndex = lines.findIndex((l) => /^include:\s*$/.test(l));
  if (includeIndex >= 0) {
    let end = includeIndex + 1;
    while (end < lines.length && /^ {2}/.test(lines[end])) {
      end++;
    }
    lines.splice(includeIndex, end - includeIndex);
  }
  const configVariables = config.filter((l) => /^ {2}\S/.test(l));
  if (config.some((l) => /^\S/.test(l) && !/^(#|variables:)/.test(l))) {
    fail('.gitlab-ci-config.yml holds more than variables: the bundle would drop it');
  }
  const variablesIndex = lines.findIndex((l) => /^variables:\s*$/.test(l));
  if (variablesIndex < 0) {
    fail('.gitlab-ci.yml: no top-level variables block');
  }
  lines.splice(variablesIndex + 1, 0, ...configVariables);
  fs.writeFileSync(file, lines.join('\n'));
  console.log(`written ${file} (lint bundle)`);
}

// ------------------------------------------------------------------ Azure Pipelines
function writeAzure(sfdxHardisRoot, repositoryRoot, sfdxHardisBranch) {
  const patToken = (process.env.AZURE_E2E_CI_TOKEN || 'system') === 'pat';
  const linkStep = [
    sfdxHardisBranch === '-'
      ? `      # E2E ONLY: sfdx-hardis of the image ${image}`
      : `      # E2E ONLY: sfdx-hardis built from its branch ${sfdxHardisBranch}`,
    '      - script: |',
    ...(sfdxHardisBranch === '-' ? ['sf plugins'] : ['set -e', ...linkCommands(sfdxHardisBranch, '', { linkPrefix: AZURE_LINK_PREFIX })]).map((l) => `          ${l}`),
    `        displayName: "E2E ONLY - sfdx-hardis ${sfdxHardisBranch === '-' ? 'version' : `from ${sfdxHardisBranch}`}"`,
  ];
  const authLines = MAJOR_BRANCHES.map((b) => `          SFDX_AUTH_URL_${b}: $(SFDX_AUTH_URL_${b})`);
  const triggers = {
    'azure-pipelines-checks.yml': [
      '',
      '# E2E ONLY: no CI run on a push, the build validation policy of each major branch runs this',
      '# pipeline on its Pull Requests (what the setup comment above asks to configure by hand)',
      'trigger: none',
    ],
    'azure-pipelines-deployment.yml': [
      '',
      '# E2E ONLY: the CI trigger the setup comment above asks to set by hand, on the four major branches',
      'trigger:',
      '  branches:',
      '    include:',
      ...MAJOR_BRANCHES.map((b) => `      - ${b.toLowerCase()}`),
      'pr: none',
    ],
  };
  // The major branch deployment check: queued on a branch by the run (REST API), never by a push
  const majorTemplate = path.join(sfdxHardisRoot, 'defaults', 'ci', AZURE_MAJOR_CHECK);
  if (fs.existsSync(majorTemplate)) {
    const template = readTemplate(majorTemplate);
    triggers[AZURE_MAJOR_CHECK] = [
      '',
      '# E2E ONLY: queued on a major branch by the run through the REST API',
      ...(template.some((l) => /^trigger:/.test(l)) ? [] : ['trigger: none']),
      ...(template.some((l) => /^pr:/.test(l)) ? [] : ['pr: none']),
    ];
  } else {
    console.warn(`WARN ${AZURE_MAJOR_CHECK}: no template in defaults/ci, not written`);
  }

  const files = [];
  for (const name of Object.keys(triggers)) {
    const lines = readTemplate(path.join(sfdxHardisRoot, 'defaults', 'ci', name));
    const isMajorCheck = name === AZURE_MAJOR_CHECK;
    if (name === 'azure-pipelines-checks.yml') {
      removeAzureJob(lines, name, 'ScratchOrgTests', 'the scratch org tests job of the template is left out (no Dev Hub in this test)');
      removeAzureJob(lines, name, 'MegaLinter', 'the MegaLinter job of the template is left out (one free parallel job, 1800 minutes a month)');
    }
    if (name === 'azure-pipelines-deployment.yml' && lines.some((l) => /^ {2}- job: ScratchOrgSnapshotRefresh\s*$/.test(l))) {
      removeAzureJob(lines, name, 'ScratchOrgSnapshotRefresh', 'the scratch org snapshot refresh job of the template is left out (no Dev Hub in this test)');
    }
    if (image) {
      const containerIndex = lines.findIndex((l) => /^ {4}container: /.test(l));
      if (containerIndex < 0) {
        fail(`${name}: no container line`);
      }
      lines[containerIndex] = `    container: ${image}`;
    }
    if (patToken) {
      const tokenIndex = lines.findIndex((l) => /^ {10}CI_SFDX_HARDIS_AZURE_TOKEN: \$\(System\.AccessToken\)/.test(l));
      if (tokenIndex < 0 && !isMajorCheck) {
        fail(`${name}: no CI_SFDX_HARDIS_AZURE_TOKEN line to map to the PAT`);
      }
      if (tokenIndex >= 0) {
        lines[tokenIndex] = '          CI_SFDX_HARDIS_AZURE_TOKEN: $(CI_SFDX_HARDIS_AZURE_TOKEN) # E2E ONLY: AZURE_E2E_CI_TOKEN=pat';
      }
    }
    const loginIndex = findAzureSfdxStep(lines, name);
    const envIndex = lines.findIndex((l, i) => i > loginIndex && /^ {8}env:\s*$/.test(l));
    if (envIndex < 0) {
      fail(`${name}: no env block in the sfdx-hardis step`);
    }
    lines.splice(envIndex + 1, 0, ...authLines);
    lines.splice(loginIndex, 0, ...linkStep);
    let nameIndex = lines.findIndex((l) => /^name: /.test(l));
    if (nameIndex < 0 && isMajorCheck) {
      // no run name in that template: the lines go just before the first top-level key
      nameIndex = lines.findIndex((l) => /^[A-Za-z]/.test(l)) - 1;
    }
    if (nameIndex < -1 || (nameIndex < 0 && !isMajorCheck)) {
      fail(`${name}: no top-level name line`);
    }
    lines.splice(nameIndex + 1, 0, ...triggers[name]);
    const file = path.join(repositoryRoot, name);
    fs.writeFileSync(file, lines.join('\n'));
    console.log(`written ${file}`);
    files.push({
      file,
      check: (doc, text) => {
        checkText(name, text, sfdxHardisBranch, ['SFDX_AUTH_URL_MAIN: $(SFDX_AUTH_URL_MAIN)']);
        if (!Array.isArray(doc.jobs) || doc.jobs.length !== 1) {
          throw new Error(`${name}: expected one job, found ${Array.isArray(doc.jobs) ? doc.jobs.length : 'none'}`);
        }
        const job = doc.jobs[0];
        const sfdxStep = (job.steps || []).find((s) => typeof s.script === 'string' && s.script.includes('sf hardis:auth:login'));
        if (!sfdxStep || !sfdxStep.env || !sfdxStep.env.SFDX_AUTH_URL_INTEGRATION) {
          throw new Error(`${name}: the sfdx-hardis step does not map SFDX_AUTH_URL_INTEGRATION`);
        }
        const linkIndex = job.steps.findIndex((s) => typeof s.displayName === 'string' && s.displayName.startsWith('E2E ONLY'));
        if (linkIndex < 0 || linkIndex > job.steps.indexOf(sfdxStep)) {
          throw new Error(`${name}: the E2E ONLY step is missing or after the sfdx-hardis step`);
        }
        // a job left out by half leaves its steps in the one before it
        if (job.steps.some((s) => typeof s.script === 'string' && s.script.includes('hardis:scratch:create'))) {
          throw new Error(`${name}: the steps of the scratch org tests job ended in job ${job.job}`);
        }
        if (name === 'azure-pipelines-checks.yml' && doc.trigger !== 'none') {
          throw new Error(`${name}: trigger is not none`);
        }
        if (name === 'azure-pipelines-deployment.yml' && (!doc.trigger || !doc.trigger.branches || doc.trigger.branches.include.length !== 4)) {
          throw new Error(`${name}: the CI trigger does not name the four major branches`);
        }
        if (isMajorCheck && (doc.trigger !== 'none' || doc.pr !== 'none')) {
          throw new Error(`${name}: expected trigger: none and pr: none, a push or a Pull Request must not run the check`);
        }
        if (isMajorCheck && !text.includes('--major-branch-check')) {
          throw new Error(`${name}: the job does not run --major-branch-check`);
        }
      },
    });
  }
  return files;
}

// The line before which the link step goes: the "# Login & ..." comment of the sfdx-hardis step,
// else the comments and the "- script:" line of the step whose script runs sf hardis:auth:login
function findAzureSfdxStep(lines, name) {
  const commentIndex = lines.findIndex((l) => /^ {6}# Login & /.test(l));
  if (commentIndex >= 0) {
    return commentIndex;
  }
  const runIndex = lines.findIndex((l) => /sf hardis:auth:login(\s|$)/.test(l));
  let index = runIndex;
  while (index > 0 && !/^ {6}- script:/.test(lines[index])) {
    index--;
  }
  if (runIndex < 0 || index <= 0) {
    fail(`${name}: no "# Login & ..." step and no script running sf hardis:auth:login`);
  }
  while (index > 0 && /^ {6}#/.test(lines[index - 1])) {
    index--;
  }
  return index;
}

// A job of the checks template, with the comment lines just above it, replaced by one comment.
// The test keeps the DeploymentCheck job alone: every other job of the template is left out here
// (a template that gains a job stops this script at its "expected one job" check: add it here)
function removeAzureJob(lines, name, jobName, why) {
  const jobIndex = lines.findIndex((l) => new RegExp(`^ {2}- job: ${jobName}\\s*$`).test(l));
  if (jobIndex < 0) {
    fail(`${name}: no ${jobName} job to leave out`);
  }
  let start = jobIndex;
  while (start > 0 && /^ {2}#/.test(lines[start - 1])) {
    start--;
  }
  // the body of a job is indented by four spaces at least, blank lines included: it ends at the
  // first line indented by less (the comment lines of the next job, or the next key)
  let end = lines.findIndex((l, i) => i > jobIndex && /^ {0,3}\S/.test(l));
  if (end < 0) {
    end = lines.length;
  }
  lines.splice(start, end - start, `  # E2E ONLY: ${why}`, '');
}

// ------------------------------------------------------------------ Bitbucket Pipelines
function writeBitbucket(sfdxHardisRoot, repositoryRoot, sfdxHardisBranch) {
  const name = 'bitbucket-pipelines.yml';
  const lines = readTemplate(path.join(sfdxHardisRoot, 'defaults', 'ci', name));
  if (image) {
    const imageIndex = lines.findIndex((l) => /^image: /.test(l));
    if (imageIndex < 0) {
      fail(`${name}: no top-level image line`);
    }
    lines[imageIndex] = `image: ${image}`;
  }

  // The scratch org tests step of the pull request pipeline (no Dev Hub in this test), from its
  // comment lines to the end of the parallel block (the first line indented by less than ten spaces)
  const scratchIndex = lines.findIndex((l) => /^ {10}# Scratch org tests/.test(l));
  if (scratchIndex < 0) {
    fail(`${name}: no "Scratch org tests" step in the pull request pipeline, update writeBitbucket`);
  }
  let scratchEnd = lines.findIndex((l, i) => i > scratchIndex && /^ {0,9}\S/.test(l));
  if (scratchEnd < 0) {
    scratchEnd = lines.length;
  }
  lines.splice(scratchIndex, scratchEnd - scratchIndex, '          # E2E ONLY: the scratch org tests step of the template is left out (no Dev Hub in this test)', '');

  // The MegaLinter step and the parallel block around it: the simulate step stays alone, one
  // sequence item deeper, which is still a valid sequence under the "**" key. A template that
  // gains a step in that block stops this script at its "one single step" check: leave it out here
  const parallelIndex = lines.findIndex((l) => /^ {6}- parallel:\s*$/.test(l));
  const megaIndex = lines.findIndex((l) => /^ {10}# Run MegaLinter\s*$/.test(l));
  const simulateIndex = lines.findIndex((l) => /^ {10}# Simulate deployment\s*$/.test(l));
  if (parallelIndex < 0 || megaIndex < 0 || simulateIndex < megaIndex) {
    fail(`${name}: the parallel MegaLinter step of the template has changed, update writeBitbucket`);
  }
  lines.splice(megaIndex, simulateIndex - megaIndex);
  lines[parallelIndex] = '      # E2E ONLY: the MegaLinter step of the template is left out (build minutes)';

  if (sfdxHardisBranch !== '-') {
    const definitionsIndex = lines.findIndex((l) => /^definitions:\s*$/.test(l));
    if (definitionsIndex < 0) {
      fail(`${name}: no definitions block`);
    }
    lines.splice(definitionsIndex + 1, 0, '  # E2E ONLY: the clone and build of sfdx-hardis, reused by the next steps', '  caches:', '    sfdxhardislink: /tmp/sfdx-hardis');
  }
  const commands =
    sfdxHardisBranch === '-'
      ? ['sf plugins']
      : linkCommands(sfdxHardisBranch, '$BITBUCKET_CLONE_DIR', { cached: true, tscPrefix: 'NODE_OPTIONS=--max-old-space-size=3072 ' });
  let steps = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)- sf hardis:auth:login\s*$/);
    if (!m) {
      continue;
    }
    const indent = m[1];
    const insert = [
      `${indent}# E2E ONLY: ${sfdxHardisBranch === '-' ? `sfdx-hardis of the image ${image}` : `sfdx-hardis built from its branch ${sfdxHardisBranch}`}`,
      ...commands.map((c) => `${indent}- ${yamlScalar(c)}`),
    ];
    lines.splice(i, 0, ...insert);
    i += insert.length;
    steps++;
    if (sfdxHardisBranch !== '-') {
      // the step that holds this script: add the cache after its name line
      let s = i;
      while (s > 0 && !/^\s*- step:\s*$/.test(lines[s])) {
        s--;
      }
      const stepIndent = lines[s].match(/^(\s*)/)[1] + '    ';
      const nameIndex = lines.findIndex((l, k) => k > s && l.startsWith(`${stepIndent}name:`));
      if (nameIndex < 0 || nameIndex > i) {
        fail(`${name}: no name line in the step of line ${i}`);
      }
      lines.splice(nameIndex + 1, 0, `${stepIndent}caches:`, `${stepIndent}  - sfdxhardislink`);
      i += 2;
    }
  }
  // The pull request step, the branches step, and the custom major branch check when the template has it
  const hasMajorCheck = lines.some((l) => new RegExp(`^ {4}${BITBUCKET_MAJOR_CHECK}:\\s*$`).test(l));
  if (!hasMajorCheck) {
    console.warn(`WARN ${name}: no custom pipeline ${BITBUCKET_MAJOR_CHECK} in the template`);
  }
  const expectedSteps = hasMajorCheck ? 3 : 2;
  if (steps !== expectedSteps) {
    fail(`${name}: expected ${expectedSteps} steps running sf hardis:auth:login, found ${steps}`);
  }
  const file = path.join(repositoryRoot, name);
  fs.writeFileSync(file, lines.join('\n'));
  console.log(`written ${file}`);
  return [
    {
      file,
      check: (doc, text) => {
        checkText(name, text, sfdxHardisBranch, []);
        const pr = doc.pipelines && doc.pipelines['pull-requests'] && doc.pipelines['pull-requests']['**'];
        if (!Array.isArray(pr) || pr.length !== 1 || !pr[0].step) {
          throw new Error(`${name}: the pull request pipeline is not one single step`);
        }
        const branchKey = Object.keys((doc.pipelines && doc.pipelines.branches) || {}).find((k) =>
          MAJOR_BRANCHES.every((b) => k.includes(b.toLowerCase())),
        );
        if (!branchKey) {
          throw new Error(`${name}: no branches pipeline naming the four major branches`);
        }
        const linkedSteps = [pr[0].step, doc.pipelines.branches[branchKey][0].step];
        if (hasMajorCheck) {
          const custom = ((doc.pipelines.custom || {})[BITBUCKET_MAJOR_CHECK] || [])[0];
          if (!custom || !custom.step) {
            throw new Error(`${name}: the custom pipeline ${BITBUCKET_MAJOR_CHECK} has no step`);
          }
          linkedSteps.push(custom.step);
        }
        for (const step of linkedSteps) {
          const script = step.script.map((c) => (typeof c === 'string' ? c : '')).join('\n');
          if (sfdxHardisBranch !== '-' && (!script.includes(LINK_MARKER) || !(step.caches || []).includes('sfdxhardislink'))) {
            throw new Error(`${name}: step "${step.name}" has no link command or no cache`);
          }
          if (script.includes('hardis:scratch:create')) {
            throw new Error(`${name}: step "${step.name}" holds the commands of the scratch org tests step`);
          }
        }
      },
    },
  ];
}

// ------------------------------------------------------------------ shared helpers

// The shell lines of the link step, shared by every provider. They end back in the checkout of the
// project: on GitLab and Bitbucket the link commands and the script share one shell.
// options.cached: /tmp/sfdx-hardis may come back from a cache, fetch the branch into it then.
// options.tscPrefix: an environment prefix for tsc (a heap limit on small runners)
// options.linkPrefix: a prefix for the link command (sudo where the steps do not run as root)
function linkCommands(sfdxHardisBranch, backTo, options = {}) {
  const clone = `git clone --depth 1 -b ${sfdxHardisBranch} ${SFDX_HARDIS_REPO} /tmp/sfdx-hardis`;
  return [
    options.cached
      ? `if [ -d /tmp/sfdx-hardis/.git ]; then git -C /tmp/sfdx-hardis fetch -q --depth 1 origin ${sfdxHardisBranch} && git -C /tmp/sfdx-hardis reset -q --hard FETCH_HEAD; else ${clone}; fi`
      : clone,
    'cd /tmp/sfdx-hardis',
    'npx --yes yarn@1.22.22 install --frozen-lockfile --ignore-scripts --network-timeout 600000',
    // The Azure hosted agent was 95% full at this point (2026-10-31): drop the yarn cache, and link
    // without the second install `sf plugins link` runs by default, which then failed on a full disk
    'npx --yes yarn@1.22.22 cache clean >/dev/null 2>&1 || true',
    `${options.tscPrefix || ''}npx tsc -p . --pretty`,
    `${options.linkPrefix || ''}${LINK_MARKER} --no-install`,
    'git log --oneline -1',
    ...(BROWSERFORCE_BRANCH
      ? [
          `git clone --depth 1 -b ${BROWSERFORCE_BRANCH} ${BROWSERFORCE_REPO} /tmp/sfdx-browserforce-plugin`,
          'cd /tmp/sfdx-browserforce-plugin',
          // Playwright downloads no browser at install: the jobs use the Chrome of the image
          'npm ci --ignore-scripts --no-audit --no-fund',
          'npx tsc -p . --pretty',
          `${options.linkPrefix || ''}sf plugins link /tmp/sfdx-browserforce-plugin --no-install`,
          'git log --oneline -1',
        ]
      : []),
    ...(backTo ? [`cd "${backTo}"`] : []),
    'sf plugins',
  ];
}

function readTemplate(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  return orgLock ? uncommentOrgLock(lines, path.basename(file)) : lines;
}

// --org-lock: uncomment the code lines of each "one job at a time per org" block of a template. Its
// header says how many ("Uncomment the line below", "Uncomment the N lines below"): they follow the
// Doc line of the block
function uncommentOrgLock(lines, name) {
  let found = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*#/.test(lines[i]) || !lines[i].includes(ORG_LOCK_HEADER)) {
      continue;
    }
    const count = /Uncomment the line below/.test(lines[i]) ? 1 : Number((lines[i].match(/Uncomment the (\d+) lines below/) || [])[1] || 0);
    const docIndex = lines.findIndex((l, j) => j > i && /^\s*# Doc: https:\/\/sfdx-hardis\.cloudity\.com\/.*#one-job-at-a-time-per-org/.test(l));
    if (count === 0 || docIndex < 0 || lines.slice(i + 1, docIndex).some((l) => !/^\s*#/.test(l))) {
      // a comment that only points to the blocks (Azure, setup notes), not a block
      continue;
    }
    for (let k = docIndex + 1; k <= docIndex + count; k++) {
      if (!/^\s*# /.test(lines[k] || '')) {
        fail(`${name}: line ${k + 1} of the block at line ${i + 1} is not a commented line: "${lines[k]}"`);
      }
      lines[k] = lines[k].replace(/^(\s*)# /, '$1');
    }
    found++;
    i = docIndex + count;
  }
  if (name === 'process-deploy.yml') {
    const queueIndex = lines.findIndex((l) => /^ {2}# queue: max\s*$/.test(l));
    if (queueIndex < 0) {
      fail(`${name}: no "# queue: max" in the workflow concurrency`);
    }
    lines[queueIndex] = '  queue: max';
  }
  orgLockFound[name] = (orgLockFound[name] || 0) + found;
  if (found > 0) {
    console.log(`${name}: ${found} "one job at a time per org" block(s) turned on`);
  }
  return lines;
}

function checkOrgLockFound() {
  for (const [name, expected] of Object.entries(ORG_LOCK_EXPECTED[provider])) {
    if ((orgLockFound[name] || 0) < expected) {
      fail(`--org-lock: ${name} holds ${orgLockFound[name] || 0} "${ORG_LOCK_HEADER}" block(s), ${expected} expected: update the template or this script`);
    }
  }
}

// The text of a written file holds the link step (or the version step) and the expected lines
function checkText(name, text, sfdxHardisBranch, mustHold) {
  if (sfdxHardisBranch !== '-' && !text.includes(LINK_MARKER)) {
    throw new Error(`${name}: no "${LINK_MARKER}"`);
  }
  if (!text.includes('sf plugins')) {
    throw new Error(`${name}: no "sf plugins" step`);
  }
  for (const line of mustHold) {
    if (!text.includes(line)) {
      throw new Error(`${name}: no "${line}"`);
    }
  }
}

// Parse every written file back, run its check, and validate Bitbucket against its public schema
async function checkWrittenFiles(files, withBitbucketSchema) {
  const yaml = requireFromSfdxHardis('js-yaml');
  for (const { file, check } of files) {
    const text = fs.readFileSync(file, 'utf8');
    const doc = yaml.load(text);
    check(doc, text);
    if (withBitbucketSchema) {
      await validateBitbucketSchema(file, doc);
    }
    console.log(`checked ${file}: valid YAML, link step and logins in place`);
  }
}

async function validateBitbucketSchema(file, doc) {
  let schema;
  try {
    const answer = await fetch(BITBUCKET_SCHEMA_URL, { signal: AbortSignal.timeout(20000) });
    if (!answer.ok) {
      throw new Error(`HTTP ${answer.status}`);
    }
    schema = await answer.json();
  } catch (e) {
    console.warn(`WARN ${file}: the schema ${BITBUCKET_SCHEMA_URL} could not be read (${e.message}): checked as YAML only`);
    return;
  }
  let Ajv;
  try {
    Ajv = requireFromSfdxHardis('ajv');
  } catch {
    console.warn(`WARN ${file}: ajv is not in the node_modules of sfdx-hardis: checked as YAML only`);
    return;
  }
  const ajv = new Ajv({ allErrors: true, schemaId: 'auto', unknownFormats: 'ignore', validateSchema: false });
  const validate = ajv.compile(schema);
  if (!validate(doc)) {
    throw new Error(`${file} does not match ${BITBUCKET_SCHEMA_URL}: ${ajv.errorsText(validate.errors, { separator: '; ' })}`);
  }
  console.log(`checked ${file} against ${BITBUCKET_SCHEMA_URL}`);
}

function requireFromSfdxHardis(name) {
  return require(require.resolve(name, { paths: [root, env.root, __dirname] }));
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// A YAML plain scalar when safe, double quoted otherwise
function yamlScalar(value) {
  return /^[A-Za-z][^:#"'{}[\]&*!|>%@`]*$/.test(value) ? value : JSON.stringify(value);
}
