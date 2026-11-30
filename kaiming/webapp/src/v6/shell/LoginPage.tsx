import { useState, type JSX } from 'react';
import type { RpcClient } from '../data/rpc';

/** The access gate. The prototype has no login page, so it follows the same cards/buttons/ink. */
export function LoginPage({ rpc, onSuccess }: { rpc: RpcClient; onSuccess: () => void }): JSX.Element {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (password === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      await rpc.login(password);
      onSuccess();
    } catch {
      setError('口令不正确。');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v6">
      <div className="km">
        <div className="login">
          <form
            className="card"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="row" style={{ gap: 10 }}>
              <span style={{ width: 28, height: 28, borderRadius: 7, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>开</span>
              <span className="b6 t16">开明</span>
            </div>
            <div className="t13 f2">输入访问口令，进入工作台。</div>
            <input
              className="inp"
              type="password"
              autoFocus
              autoComplete="current-password"
              placeholder="访问口令"
              aria-label="访问口令"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="password"
            />
            {error !== null && <div className="err">{error}</div>}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn pri" disabled={busy || password === ''} data-testid="login">
                进入
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
