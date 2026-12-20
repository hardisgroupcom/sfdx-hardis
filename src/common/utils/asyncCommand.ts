import { JsonCommand } from './jsonCommand.js';
import { commandSignal } from './commandSignal.js';

export { commandSignal };

export abstract class AsyncCommand extends JsonCommand {
  private readonly interrupt = new AbortController();

  public override async _run<R>(): Promise<R> {
    // SfCommand installs one anonymous listener per signal synchronously before
    // its first await. Its exit(130) throws outside the command's try/finally.
    // Replace only that registration, leaving other plugins' listeners intact.
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
    const before = signals.map(signal => process.listenerCount(signal));
    const running = commandSignal.run(this.interrupt.signal, () => super._run<R>());
    const stop = () => {
      // Give the command one interrupt to save its receipt and unwind. A second
      // interrupt must also stop work that never checks the abort signal.
      if (this.interrupt.signal.aborted) process.exit(130);
      this.interrupt.abort();
    };
    try {
      signals.forEach((signal, index) => {
        const listeners = process.rawListeners(signal);
        if (listeners.length !== before[index] + 1) return;
        process.off(signal, listeners[before[index]] as NodeJS.SignalsListener);
        process.on(signal, stop);
      });
      const result = await running;
      if (this.interrupt.signal.aborted) this.exit(130);
      return result;
    } finally {
      for (const signal of signals) process.off(signal, stop);
    }
  }

  public override logJson(json: unknown): void {
    // SfCommand adds local paths to both the stack and the inspected cause.
    if (json && typeof json === 'object' && 'name' in json && json.name === 'AsyncJobCleanupError') {
      return super.logJson({ ...json, stack: undefined, cause: undefined });
    }
    super.logJson(json);
  }

  protected override toSuccessJson(result: unknown) {
    // oclif emits the envelope before _run can exit with the interrupt code.
    const json = super.toSuccessJson(result);
    return this.interrupt.signal.aborted ? { ...json, status: 130 } : json;
  }

  protected override async catch(error: Error): Promise<never> {
    if (this.interrupt.signal.aborted && error === this.interrupt.signal.reason) this.exit(130);
    return super.catch(error);
  }
}
