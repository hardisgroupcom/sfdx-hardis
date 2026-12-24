import { strict as assert } from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import MonitorAll from '../../src/commands/hardis/org/monitor/all.js';
import { AiProvider } from '../../src/common/aiProvider/index.js';
import { NotifProvider } from '../../src/common/notifProvider/index.js';

const ENV_VARS = ['SFDX_HARDIS_CODING_AGENT_GENERATE_REPORTS', 'MONITORING_NOTIF_OUTPUT_DIR', 'MONITORING_IGNORE_FREQUENCY', 'SKIP_TECHNICAL_ORG'];

// The documentation says that the summary email carries the PowerPoint report
describe('hardis:org:monitor:all summary notification', () => {
  const originalPost = NotifProvider.postNotifications;
  const originalIsAiAvailable = AiProvider.isAiAvailable;
  const originalCommands = MonitorAll.monitoringCommandsDefault;
  const originalConnection = (globalThis as any).jsForceConn;
  const originalCwd = process.cwd();
  const originalEnv = ENV_VARS.map((name) => [name, process.env[name]] as const);
  let tmpDir: string;
  let posted: any[] = [];

  beforeEach(() => {
    posted = [];
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'monitor-all-'));
    process.chdir(tmpDir);
    // Whether the folder is a git repository is cached by the first test file that asks, for the whole run
    execFileSync('git', ['init', '--quiet']);
    ENV_VARS.forEach((name) => delete process.env[name]);
    process.env.SKIP_TECHNICAL_ORG = 'true';
    (NotifProvider as any).postNotifications = async (message: any) => {
      posted.push(message);
    };
    (AiProvider as any).isAiAvailable = async () => false;
    // No check is run: only what follows them is tested
    (MonitorAll as any).monitoringCommandsDefault = [];
  });

  afterEach(() => {
    (NotifProvider as any).postNotifications = originalPost;
    (AiProvider as any).isAiAvailable = originalIsAiAvailable;
    (MonitorAll as any).monitoringCommandsDefault = originalCommands;
    for (const [name, value] of originalEnv) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    (globalThis as any).jsForceConn = originalConnection;
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const runMonitoring = async () => {
    const connection = { instanceUrl: 'https://example.my.salesforce.com', accessToken: 'token', getUsername: () => 'user@example.com' };
    const command: any = Object.create(MonitorAll.prototype);
    command.parse = async () => ({ flags: { 'force-all': true, agent: true, 'target-org': { getConnection: () => connection } } });
    await command.run();
    assert.equal(posted.length, 1);
    assert.equal(posted[0].type, 'MONITORING_SUMMARY');
    return posted[0];
  };

  it('attaches the PowerPoint report when it is enabled, without raising the severity', async () => {
    process.env.SFDX_HARDIS_CODING_AGENT_GENERATE_REPORTS = 'true';
    const notif = await runMonitoring();
    assert.equal(notif.attachedFiles.length, 1);
    assert.ok(notif.attachedFiles[0].endsWith('.pptx'));
    assert.ok(fs.statSync(notif.attachedFiles[0]).size > 0);
    assert.equal(notif.severity, 'log');
  });

  it('attaches nothing when the report is disabled', async () => {
    process.env.SFDX_HARDIS_CODING_AGENT_GENERATE_REPORTS = 'false';
    const notif = await runMonitoring();
    assert.deepEqual(notif.attachedFiles, []);
  });
});
