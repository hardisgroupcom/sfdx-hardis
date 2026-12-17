import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export async function withInstallationKey<T>(key: string, run: (dir: string, env: NodeJS.ProcessEnv) => Promise<T>) {
  // sf trims flag files, splits lines and skips comments. Let oclif reject recognized flag collisions.
  if (!key || key.trim() !== key || /[\r\n]|^(#|\/\/)/.test(key) ||
    key.includes('\0') || Buffer.from(key).toString() !== key) {
    throw new Error('Unsupported installation key format');
  }
  const dir = await mkdtemp(resolve(tmpdir(), 'sf-key-'));
  try {
    await writeFile(join(dir, 'installation-key'), key, { mode: 0o600, flag: 'wx' });
    // sf's pre-parse debug output includes the expanded file contents.
    return await run(dir, {
      DEBUG: '', SF_DEBUG: '0', SFDX_DEBUG: '0', NODE_DEBUG: '',
      SF_DISABLE_LOG_FILE: 'true', SF_LOG_LEVEL: 'fatal',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
