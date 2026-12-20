import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

// Load the real command with per-test dependencies. Keep the CLI, Git, org and
// process state out of these tests, including the dynamic replacement rules import.
const source = new URL(
  "../../../../../src/commands/hardis/project/deploy/smart.ts",
  import.meta.url
);
const { outputText } = ts.transpileModule(
  readFileSync(source, "utf8").replace(
    "import.meta.url",
    JSON.stringify(source.href)
  ),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }
);
const load = compileFunction(
  outputText,
  ["exports", "require", "process", "globalThis"],
  {
    filename: source.pathname,
  }
);
function noop(): void {}
const identity = (value: string) => value;
const result = { orgId: "org", deployId: "job", deployStatus: "Succeeded" };
const outputs = [{ command: "echo ${{ actions.build.outputs.name }}" }];

// A supported plan must not trip the unsupported-feature guard. Let unrelated
// errors propagate so a broken dependency is distinguishable from a guard failure.
async function supported<T>(operation: Promise<T>) {
  await assert.doesNotReject(operation, /^Error: asyncSmartUnsupported$/);
  return operation;
}

// A selected org with a username must pass the job lookup guard.
// Propagate every other rejection unchanged.
async function withResolvedUsername<T>(operation: Promise<T>) {
  await assert.doesNotReject(operation, /^Error: asyncJobMissing$/);
  return operation;
}

function fixture(
  flags: Record<string, unknown> = {},
  config: Record<string, unknown> = {}
) {
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const org = {
    getUsername: (): string | undefined => "selected",
    getConnection: () => ({}),
    getOrgId: () => "org",
  };
  const env: Record<string, string> = {};
  const services = {
    AsyncCommand: class {},
    SfError: Error,
    Flags: { string: noop, boolean: noop },
    Messages: {
      importMessagesDirectoryFromMetaUrl: noop,
      loadMessages: () => ({ getMessage: identity }),
    },
    CONSTANTS: {},
    t: identity,
    isCI: true,
    isJenkins: () => false,
    GitProvider: {
      assertGitRepositoryNotRefused: noop,
      managePostPullRequestComment: record("comment"),
    },
    assertSmartFlags: record("flags"),
    getConfig: () => config,
    getCurrentGitBranch: () => "topic",
    isFlagTyped: () => false,
    resolveTargetUsername: () => ({ username: "selected" }),
    getTargetOrg: () => org,
    setConnectionVariables: noop,
    assertPromotionBranchIsNotDeployed: noop,
    isMajorBranchCheckMode: () => false,
    isDeploymentActionsDisabled: () => false,
    listAllPullRequestsForCurrentScope: (_checkOnly: boolean): number[] => [],
    freezePullRequestScopedConfigs: async (_prs: unknown[]): Promise<unknown[]> => [],
    getPullRequestScopedSfdxHardisConfig: () => ({
      commandsPostDeploy: outputs,
    }),
    RUNNING_DEPLOYMENT_SIMULATION_FILE: "simulation",
    uxLog: (level: string, _command: unknown, message: string) =>
      record(level)(message),
    runSmartForeground: (_orgId: string, work: () => Promise<unknown>) => work(),
    runSmartCheck: async (
      _org: unknown,
      _flags: unknown,
      _prepare: any,
      _finish: any,
      _submit: unknown,
      _poll: unknown,
      simulation: unknown
    ) => {
      record("submit")(simulation);
      return result;
    },
    setActionsPhaseScope: record("scope"),
    applyPromotionInheritedBehaviors: record("inherit"),
    buildCheckDeployCommitSummary: record("summary"),
    isReleaseVersioningActive: () => {
      record("release")();
      return false;
    },
    finishSmartCheck: (
      _report: unknown,
      _context: unknown,
      _command: unknown,
      user: string,
      _conn: unknown,
      release: boolean
    ) => {
      record("finish")(user, release);
      return result;
    },
    emitDeploymentStartEvent: noop,
    assertNoPromotionConflictMarkers: noop,
    FlowDeletionHandler: class {
      hasPostDeployDeletions = false;
      prepare() {}
      execute = record("flow");
    },
    resolveReplacementRulesTargetBranch: () => "topic",
    smartDeploy: () => ({
      messages: ["done"],
      quickDeploy: false,
      deployXmlCount: 1,
      deploymentMetrics: result,
    }),
    handlePostDeploymentNotifications: (
      _org: unknown,
      user: string,
      quick: boolean,
      delta: boolean
    ) => record("notify")(user, quick, delta),
    handlePostDeploymentReleaseVersion: () => record("tag")(),
    publishVersionRelease: noop,
    updateDevOrgsAfterMerge: noop,
    restoreListViewMine: () => record("restore")(),
  };
  const module: any = {};
  load(
    module,
    (name: string) => (name === "chalk" ? { yellow: identity } : services),
    { env },
    Object.create(globalThis)
  );
  const command = Object.assign(new module.default(), {
    targetOrg: org,
    configInfo: config,
    smartDeployOptions: {},
    parse: () => ({ flags }),
    applyRestDeploymentOption: noop,
    applyDeploymentActionsSplit: noop,
    initTestLevelAndTestClasses: noop,
    handlePackages: record("packages"),
    initPackageXmlAndDestructiveChanges: record("manifest"),
    handleMetadataChangesSkip: record("skip"),
    handleDeltaDeployment: record("delta"),
    setAdditionalOptions: noop,
    applyPluginTestSelection: noop,
  });
  const deploy = (plan?: unknown) =>
    command.processDeployment(flags, "topic", "selected", plan);
  return { command, services, calls, org, env, deploy };
}

describe("Smart deployment command contracts", () => {
  it("validates flags before resolving the checkout", async () => {
    const { command, services, calls } = fixture({ resume: true, delta: true });
    services.assertSmartFlags = () => {
      throw Error("incompatible flags");
    };
    services.GitProvider.assertGitRepositoryNotRefused = () => {
      calls.push(["checkout"]);
    };
    await assert.rejects(command.run(), /incompatible flags/);
    assert.deepEqual(calls, []);
  });

  for (const flags of [{ async: true }, { check: true }]) {
    it(
      "requires a resolved username for " + JSON.stringify(flags),
      async () => {
        const { command, org } = fixture(flags);
        org.getUsername = () => undefined;
        await assert.rejects(command.run(), /asyncJobMissing/);
      }
    );
  }

  for (const origin of ["branch", "pull request"]) {
    it(
      "rejects post actions consuming " + origin + " outputs before submission",
      async () => {
        const { command, services, calls } = fixture(
          { async: true },
          origin === "branch" ? { commandsPostDeploy: outputs } : {}
        );
        if (origin === "pull request")
          services.listAllPullRequestsForCurrentScope = () => [7];
        await assert.rejects(command.run(), /asyncSmartUnsupported/);
        assert.deepEqual(calls, [["flags", { async: true }]]);
      }
    );
  }

  it("submits in CI with disabled actions and reports job status", async () => {
    const { command, services, calls } = fixture(
      { async: true },
      { commandsPostDeploy: outputs }
    );
    services.isDeploymentActionsDisabled = () => true;
    assert.deepEqual(await supported(withResolvedUsername(command.run())), result);
    assert.deepEqual(calls, [
      ["flags", { async: true }],
      ["submit", { file: "simulation" }],
      ["log", "job Succeeded"],
    ]);
  });

  for (const real of [true, false]) {
    it(
      "resumes a " +
        (real ? "deployment" : "validation") +
        " using the saved context",
      async () => {
        const { command, services, calls } = fixture({
          resume: true,
          "job-id": "job",
        });
        services.runSmartCheck = async (_org, passed: any, _prepare, finish) => {
          assert.equal(command.checkOnly, true);
          assert.equal(typeof passed.resolveSmartConfig, "function");
          await finish(result, {
            real,
            skipPost: real,
            delta: true,
            quick: true,
          });
          return result;
        };
        await withResolvedUsername(command.run());
        assert.equal(command.checkOnly, !real);
        assert.deepEqual(
          calls.slice(1),
          real
            ? [
                ["scope", "post-deploy", "none"],
                ["inherit", false],
                ["release"],
                ["finish", "selected", false],
                ["notify", "selected", true, true],
                ["log", "job Succeeded"],
              ]
            : [
                ["inherit", true],
                ["summary"],
                ["finish", "selected", false],
                ["log", "job Succeeded"],
              ]
        );
      }
    );
  }

  it("rejects a foreground plan without a completion callback", async () => {
    const { command, services } = fixture({ check: true });
    command.processDeployment = noop;
    services.runSmartCheck = async (
      _org, _flags, prepare, finish, _submit, _poll, _simulation,
      _interval?: unknown, stage?: unknown
    ) => {
      assert.equal(stage, undefined, "foreground checks must omit the async staging callback");
      await prepare({});
      await finish(result);
      return result;
    };
    await assert.rejects(command.run(), /asyncSmartUnsupported/);
  });

  it("returns the foreground validation report from the prepared plan", async () => {
    const { command, services } = fixture({ check: true });
    command.processDeployment = (
      _flags: unknown,
      _branch: unknown,
      _user: unknown,
      plan: any
    ) => {
      plan.finish = (report: typeof result) => "validated " + report.deployId;
    };
    services.runSmartCheck = async (
      _org,
      _flags,
      prepare,
      finish,
      _submit,
      _poll,
      simulation,
      _interval?: unknown,
      stage?: unknown
    ) => {
      assert.deepEqual(simulation, { file: "simulation" });
      assert.equal(stage, undefined, "foreground checks must omit the async staging callback");
      await prepare({});
      await finish(result);
      return result;
    };
    assert.deepEqual(await supported(command.run()), {
      ...result,
      outputString: "validated job",
    });
  });

  it("keeps debug checks on the direct path", async () => {
    const { command, env } = fixture({ check: true });
    env.SFDX_DEPLOY_DEV_DEBUG = "true";
    command.processDeployment = (...args: unknown[]) => args;
    assert.deepEqual(await supported(command.run()), [
      { check: true },
      "topic",
      "selected",
    ]);
  });

  it("uses the requested manifest and delta for a direct deployment", async () => {
    const { command, calls, services } = fixture({
      packagexml: "custom.xml",
      delta: true,
    });
    services.runSmartForeground = async (orgId, work) => {
      calls.push(["reserve", orgId]);
      const output = await work();
      calls.push(["release workflow"]);
      return output;
    };
    assert.deepEqual(await supported(command.run()), {
      ...result,
      outputString: "done",
    });
    assert.deepEqual(calls.slice(1), [
      ["reserve", "org"],
      ["inherit", false],
      ["packages", "selected"],
      ["manifest", "custom.xml", "selected"],
      ["skip", "topic", false],
      ["delta", true, "selected", "topic"],
      ["flow", "pre"],
      ["release"],
      ["flow", "post"],
      ["notify", "selected", false, false],
      ["release workflow"],
    ]);
  });

  it("blocks default package installation before async deployment", async () => {
    const { deploy } = fixture({ async: true }, { installedPackages: [{}] });
    await assert.rejects(deploy({ args: ["start"] }), /asyncSmartUnsupported/);
  });

  for (const plan of [{ args: ["start"] }, { quickValidation: "validated" }]) {
    it(
      "defers completion for " +
        Object.keys(plan)[0] +
        " with opted-out packages",
      async () => {
        const { deploy, calls } = fixture(
          { async: true },
          { installedPackages: [{ installDuringDeployments: false }] }
        );
        assert.deepEqual(await supported(deploy(plan)), { orgId: "org" });
        assert.deepEqual(
          calls.map(([name]) => name),
          ["inherit", "manifest", "skip", "delta", "flow", "release"]
        );
      }
    );
  }

  for (const phase of ["pre", "post"]) {
    it(
      "blocks async deployment when preparation finds " +
        phase +
        " Flow deletions",
      async () => {
        const { deploy, services, command } = fixture({ async: true });
        services.FlowDeletionHandler = class extends (
          services.FlowDeletionHandler
        ) {
          hasPostDeployDeletions = phase === "post";
          prepare() {
            if (phase === "pre")
              command.smartDeployOptions.preDestructiveChanges = "filtered.xml";
          }
        };
        await assert.rejects(deploy({}), /asyncSmartUnsupported/);
      }
    );
  }

  it("handles packages during async validation without restoring list views", async () => {
    const { command, deploy, calls } = fixture(
      { async: true },
      { installedPackages: [{}], listViewsToSetToMine: ["Accounts"] }
    );
    command.checkOnly = true;
    assert.deepEqual(await supported(deploy({})), {
      ...result,
      outputString: "done",
    });
    assert.deepEqual(
      calls.map(([name]) => name),
      ["inherit", "packages", "summary", "manifest", "skip", "delta", "release"]
    );
  });

  it("skips list view restoration when no metadata was deployed", async () => {
    const { deploy, services, calls } = fixture(
      {},
      { listViewsToSetToMine: ["Accounts"] }
    );
    const deployment = services.smartDeploy();
    services.smartDeploy = () => ({ ...deployment, deployXmlCount: 0 });
    await supported(deploy());
    assert.equal(
      calls.some(([name]) => name === "restore"),
      false
    );
  });

  it("restores list views and finishes post deletions before the deferred comment", async () => {
    const { deploy, services, calls } = fixture(
      {},
      { listViewsToSetToMine: ["Accounts"] }
    );
    services.FlowDeletionHandler = class extends services.FlowDeletionHandler {
      hasPostDeployDeletions = true;
    };
    await supported(deploy());
    assert.deepEqual(calls.slice(-4), [
      ["restore"],
      ["flow", "post"],
      ["comment", false],
      ["notify", "selected", false, false],
    ]);
  });
});

describe("Smart command configuration binding", () => {
  const config = {
    commandsPreDeploy: [{ id: "pre", command: "echo pre" }],
    commandsPostDeploy: [{ id: "marker", command: "echo before" }],
  };
  async function bound(flags: Record<string, unknown>, settings: Record<string, unknown>) {
    const { command, services } = fixture(flags, settings);
    let seen: any;
    command.processDeployment = (_flags: unknown, _branch: unknown, _user: unknown, plan: any) => {
      plan.finish = () => "validated";
    };
    services.runSmartCheck = async (_org: unknown, passed: any) => {
      if (passed.resume) assert.equal(typeof passed.resolveSmartConfig, "function");
      seen = passed.resume ? { ...passed, smartConfig: await passed.resolveSmartConfig(true) } : passed;
      return result;
    };
    await withResolvedUsername(command.run());
    return seen;
  }

  it("passes the same configuration to foreground and async validations", async () => {
    const foreground = await bound({ check: true }, config);
    const submitted = await bound({ async: true, check: true }, config);
    assert.equal(typeof foreground.smartConfig, "string");
    assert.equal(foreground.smartConfig, submitted.smartConfig);
    assert.match(foreground.smartConfig, /echo before/);
    assert.equal(foreground.check, true);
  });

  it("changes the binding when only a post-deployment command changes", async () => {
    const changed = { ...config, commandsPostDeploy: [{ id: "marker", command: "echo after" }] };
    assert.notEqual((await bound({ check: true }, config)).smartConfig, (await bound({ check: true }, changed)).smartConfig);
  });

  // Completion runs the Pull Request actions too: they are frozen and bound on every Smart path.
  async function boundWithPullRequestActions(flags: Record<string, unknown>, pre: Partial<ReturnType<typeof fixture>["services"]> = {}) {
    const { command, services } = fixture(flags, config);
    const frozen: unknown[][] = [];
    let seen: any;
    services.getPullRequestScopedSfdxHardisConfig = () => ({ commandsPostDeploy: [{ id: "pr", command: "echo from-pr" }] });
    Object.assign(services, pre);
    services.listAllPullRequestsForCurrentScope = (checkOnly) => checkOnly ? [7] : [8];
    services.freezePullRequestScopedConfigs = async (prs: unknown[]) => {
      frozen.push(prs);
      return [[String(prs[0]), null, [{ id: "pr", command: "echo from-pr" }]]];
    };
    command.processDeployment = (_flags: unknown, _branch: unknown, _user: unknown, plan: any) => {
      if (plan) plan.finish = () => "validated";
    };
    services.runSmartCheck = async (_org: unknown, passed: any) => {
      if (passed.resume) assert.deepEqual(frozen, []);
      if (passed.resume) assert.equal(typeof passed.resolveSmartConfig, "function");
      seen = passed.resume ? await passed.resolveSmartConfig(true) : passed.smartConfig;
      return result;
    };
    await withResolvedUsername(command.run());
    return { smartConfig: seen, frozen };
  }

  for (const flags of [{ check: true }, { async: true, check: true }, { async: true }, { resume: true }]) {
    it("binds the frozen Pull Request actions for " + JSON.stringify(flags), async () => {
      const { smartConfig, frozen } = await boundWithPullRequestActions(flags);
      assert.deepEqual(frozen, flags.check || flags.resume ? [[7]] : [[8]]);
      assert.match(smartConfig, /echo from-pr/);
      assert.notEqual(smartConfig, (await bound(flags, config)).smartConfig);
    });
  }

  it("binds the same Pull Request actions on foreground and async validations", async () => {
    assert.equal((await boundWithPullRequestActions({ check: true })).smartConfig,
      (await boundWithPullRequestActions({ async: true, check: true })).smartConfig);
  });

  it("leaves a synchronous real deployment reading its actions live", async () => {
    const { smartConfig, frozen } = await boundWithPullRequestActions({});
    assert.deepEqual(frozen, []);
    assert.equal(smartConfig, undefined);
  });

  for (const [label, pre] of [
    ["disabled deployment actions", { isDeploymentActionsDisabled: () => true }],
    ["a major branch check", { isMajorBranchCheckMode: () => true }],
  ] as const) {
    it("neither freezes nor binds Pull Request actions with " + label, async () => {
      const { smartConfig, frozen } = await boundWithPullRequestActions({ async: true, check: true }, pre as any);
      assert.deepEqual(frozen, []);
      assert.doesNotMatch(smartConfig, /echo from-pr/);
    });
  }
});

describe("Smart promotion checks", () => {
  for (const resume of [false, true]) {
    for (const checkOnly of [false, true]) {
      const action = resume ? "resuming" : "submitting";
      const job = checkOnly ? "a validation" : "a deployment";
      it(`checks promotion once before binding actions when ${action} ${job}`, async () => {
        const config = { deploymentWaitFor: 10 };
        const flags = resume
          ? { resume: true, "job-id": "job" }
          : { async: true, check: checkOnly };
        const { command, services } = fixture(flags, config);
        const events: unknown[][] = [];
        services.assertPromotionBranchIsNotDeployed = (...args: unknown[]) => {
          const [owner, settings, mode, branch] = args;
          assert.equal(owner, command);
          assert.equal(settings, config);
          // Snapshot the mode before completion can overwrite it.
          events.push(["promotion", mode, command.checkOnly, branch]);
        };
        services.listAllPullRequestsForCurrentScope = (mode) => {
          events.push(["scope", mode]);
          return [];
        };
        services.runSmartCheck = async (_org, passed: any) => {
          if (resume) {
            events.push(["load", command.checkOnly]);
            assert.equal(typeof passed.resolveSmartConfig, "function");
            await passed.resolveSmartConfig(checkOnly);
            events.push(["resolved", command.checkOnly]);
          } else {
            events.push(["submit", command.checkOnly]);
          }
          return result;
        };

        assert.deepEqual(await withResolvedUsername(command.run()), result);
        assert.deepEqual(events, [
          ...(resume ? [["load", true]] : []),
          ["promotion", checkOnly, checkOnly, "topic"],
          ["scope", checkOnly],
          [resume ? "resolved" : "submit", checkOnly],
        ]);
      });
    }
  }
});
