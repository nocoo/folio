import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Button, Input, ThemeToggle } from '@nocoo/basalt';
import { LoginScreen } from '@nocoo/basalt/components/login-badge';
import { Lock } from '@nocoo/basalt/icons';
import { authViewModel } from '../viewmodels';
import type { Client } from '../api/client';

export function PinView({
  client,
  onUnlock,
  inline = false,
  scopeLabel,
}: {
  client: Client;
  onUnlock: () => void;
  inline?: boolean;
  scopeLabel?: string;
}) {
  const [vm] = useState(() => authViewModel(client));
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async () => {
    if (pin.length < 4 || busy) return;
    setBusy(true);
    setError('');
    try {
      await vm.unlock();
      onUnlock();
    } catch (e) {
      setError((e as Error).message);
      setPin(vm.pin);
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submit();
  };

  const heading = scopeLabel ? `Unlock ${scopeLabel}` : 'Enter PIN';

  const stage = (
    <div className={inline ? 'pin-stage pin-stage-inline' : 'pin-stage'}>
      {inline ? (
        <span className="pin-lock-badge" aria-hidden="true">
          <Lock size={20} strokeWidth={1.6} />
        </span>
      ) : (
        <img
          src="/logo-mark.png?v=0.9.1"
          alt=""
          width={40}
          height={40}
          className="pin-brand-mark"
        />
      )}

      <div className="pin-header">
        {inline ? (
          <h2 className="pin-title">{heading}</h2>
        ) : (
          <h1 className="pin-title">{heading}</h1>
        )}
        {inline && (
          <p className="pin-subtitle">
            Enter your PIN once to unlock all protected modules in this session.
          </p>
        )}
      </div>

      <form className="pin-form" onSubmit={handleSubmit} noValidate>
        <Input
          ref={inputRef}
          autoFocus
          aria-label="PIN"
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="go"
          autoComplete="current-password"
          placeholder="••••"
          value={pin}
          maxLength={8}
          className="pin-input"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setPin(vm.clear());
              setError('');
            }
          }}
          onChange={(e) => {
            vm.clear();
            for (const c of e.target.value) vm.input(c);
            setPin(vm.pin);
            setError('');
          }}
        />
        <Button
          type="submit"
          variant="secondary"
          size="lg"
          className="pin-submit"
          disabled={pin.length < 4 || busy}
          loading={busy}
        >
          Unlock
        </Button>
        {error ? (
          <p className="pin-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );

  if (inline) {
    return (
      <div
        className="pin-inline-gate view-enter"
        role="region"
        aria-label={heading}
      >
        {stage}
      </div>
    );
  }

  return <LoginScreen actions={<ThemeToggle />}>{stage}</LoginScreen>;
}
