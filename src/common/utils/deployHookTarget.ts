import { AsyncLocalStorage } from 'node:async_hooks';
import type { Connection } from '@salesforce/core';

type HookTarget = { username: string; connection: () => Connection };
const hooks = new AsyncLocalStorage<{ target?: HookTarget }>();

// Concurrent deployments may interleave at any await. Never change the parent CLI's
// default org, and expire even the context inherited by detached hook callbacks.
export async function withDeployHookTarget<T>(target: HookTarget, run: () => Promise<T>): Promise<T> {
  const scope: { target?: HookTarget } = { target };
  try {
    return await hooks.run(scope, run);
  } finally {
    delete scope.target;
  }
}

export function deployHookUsername(): string | undefined {
  return hooks.getStore()?.target?.username;
}

export function actionConnection(): Connection {
  const target = hooks.getStore()?.target;
  return target ? target.connection() : globalThis.jsForceConn;
}
