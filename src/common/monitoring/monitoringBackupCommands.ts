import c from 'chalk';
import { execCommand, uxLog } from '../utils/index.js';
import { t } from '../utils/i18n.js';

export interface BackupPostRetrieveCommand {
  id?: string;
  label?: string;
  command: string;
}

// Commands of the project that change the retrieved files (sort keys, format...) before the changes
// are listed and notified. Never throws: the metadata is retrieved, a command that fails must not
// fail the backup.
export async function runBackupPostRetrieveCommands(config: any, commandThis: any): Promise<void> {
  const commands = config?.monitoringBackupCommandsPostRetrieve;
  if (commands == null || (Array.isArray(commands) && commands.length === 0)) {
    return;
  }
  if (!Array.isArray(commands)) {
    uxLog("warning", commandThis, c.yellow(t('backupPostRetrieveCommandNotValid', { definition: JSON.stringify(commands) })));
    return;
  }
  uxLog("action", commandThis, c.cyan(t('backupPostRetrieveCommandsRunning', { count: commands.length })));
  for (const definition of commands as BackupPostRetrieveCommand[]) {
    const command = definition?.command;
    if (typeof command !== 'string' || command.trim() === '') {
      uxLog("warning", commandThis, c.yellow(t('backupPostRetrieveCommandNotValid', { definition: JSON.stringify(definition) })));
      continue;
    }
    const label = definition.label || definition.id || command;
    uxLog("log", commandThis, c.grey(`- ${label}`));
    try {
      await execCommand(command, commandThis, { fail: true, output: true });
    } catch (e: any) {
      uxLog("warning", commandThis, c.yellow(t('backupPostRetrieveCommandFailed', { label, message: e?.message || String(e) })));
    }
  }
}
