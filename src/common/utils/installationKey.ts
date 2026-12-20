import { rmSync } from 'node:fs';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const KEY_DIR_PREFIX = 'sf-key-';
// Longer than the longest keyed install (--wait 60 plus startup): an older folder has no live owner
const STALE_KEY_DIR_MS = 2 * 60 * 60_000;

export async function withInstallationKey<T>(key: string, run: (dir: string, env: NodeJS.ProcessEnv) => Promise<T>) {
  // sf trims flag files, splits lines and skips comments. Let oclif reject recognized flag collisions.
  if (!key || key.trim() !== key || /[\r\n]|^(#|\/\/)/.test(key) ||
    key.includes('\0') || Buffer.from(key).toString() !== key) {
    throw new Error('Unsupported installation key format');
  }
  await removeStaleKeyDirs();
  const dir = await mkdtemp(resolve(tmpdir(), KEY_DIR_PREFIX));
  // A stopped process never reaches finally: the key must not stay on disk then either
  const removeNow = () => rmSync(dir, { recursive: true, force: true });
  const onSignal = (signal: NodeJS.Signals) => {
    removeNow();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('exit', removeNow);
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    await writeFile(join(dir, 'installation-key'), key, { mode: 0o600, flag: 'wx' });
    // sf's pre-parse debug output includes the expanded file contents.
    return await run(dir, {
      DEBUG: '', SF_DEBUG: '0', SFDX_DEBUG: '0', NODE_DEBUG: '',
      SF_DISABLE_LOG_FILE: 'true', SF_LOG_LEVEL: 'fatal',
    });
  } finally {
    process.removeListener('exit', removeNow);
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await rm(dir, { recursive: true, force: true });
  }
}

// A process killed without notice (task kill, cancelled CI job) leaves its folder behind: the next
// keyed install removes it.
async function removeStaleKeyDirs() {
  const root = tmpdir();
  const names = await readdir(root).catch(() => [] as string[]);
  await Promise.all(names
    .filter((name) => /^sf-key-\w{6}$/.test(name))
    .map(async (name) => {
      const dir = join(root, name);
      const info = await stat(dir).catch(() => null);
      if (info?.isDirectory() && Date.now() - info.mtimeMs > STALE_KEY_DIR_MS) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    }));
}
