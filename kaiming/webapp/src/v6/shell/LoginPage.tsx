import { useState, type JSX } from 'react';
import type { RpcClient } from '../data/rpc';
import { useI18n } from '../i18n/I18nProvider';

/** The access gate. The prototype has no login page, so it follows the same cards/buttons/ink. */
export function LoginPage({ rpc, onSuccess }: { rpc: RpcClient; onSuccess: () => void }): JSX.Element {
  const { t } = useI18n();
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
      setError(t('login.failed'));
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
              <span style={{ width: 28, height: 28, borderRadius: 7, background: 'var(--ink)', color: 'var(--inkfg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>{t('brand.mark')}</span>
              <span className="b6 t16">{t('login.title')}</span>
            </div>
            <div className="t13 f2">{t('login.intro')}</div>
            <input
              className="inp"
              type="password"
              autoFocus
              autoComplete="current-password"
              placeholder={t('login.password')}
              aria-label={t('login.password')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="password"
            />
            {error !== null && <div className="err">{error}</div>}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn pri" disabled={busy || password === ''} data-testid="login">
                {busy ? t('login.checking') : t('login.enter')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
