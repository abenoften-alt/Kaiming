import { useEffect, useState } from 'react';
import type { RpcClient } from './rpc';

export interface RuntimeStatus {
  readonly specialists: { readonly used: number; readonly max: number };
  readonly sandbox: {
    readonly mode: 'auto' | 'strict' | 'off';
    readonly backend: 'sandbox-exec' | 'bwrap' | 'none';
    readonly active: boolean;
    readonly reason: string | null;
  } | null;
}

const EMPTY: RuntimeStatus = { specialists: { used: 0, max: 0 }, sandbox: null };

/** Global runtime facts for the top bar: specialist capacity and the live sandbox probe. */
export function useRuntimeStatus(rpc: RpcClient, refreshKey = 0): RuntimeStatus {
  const [status, setStatus] = useState<RuntimeStatus>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const read = await rpc.call<RuntimeStatus>('runtime.status', {});
        if (!cancelled) setStatus(read);
      } catch {
        if (!cancelled) setStatus(EMPTY);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [rpc, refreshKey]);
  return status;
}
