import { AsyncLocalStorage } from 'node:async_hooks';

export const commandSignal = new AsyncLocalStorage<AbortSignal>();
