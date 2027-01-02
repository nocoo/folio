import { useEffect, useRef, useState } from 'react';
import { Button, Input, ThemeToggle } from '@nocoo/basalt';
import { LoginBadge, LoginScreen } from '@nocoo/basalt/components/login-badge';
import { Delete, Lock } from '@nocoo/basalt/icons';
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

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Enter') void submit();
      if (e.key === 'Escape') {
        setPin(vm.clear());
        setError('');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const heading = scopeLabel ? `Unlock ${scopeLabel}` : 'Enter PIN';

  const badge = (
    <LoginBadge
      className={inline ? 'pin-badge pin-badge-inline' : 'pin-badge'}
      brandName="Folio"
      roleLabel={inline ? 'PROTECTED' : 'PRIVATE'}
      badgeId={
        scopeLabel ? scopeLabel.toUpperCase().slice(0, 18) : 'PERSONAL-ARCHIVE'
      }
      brandLogo={
        inline ? (
          <Lock size={17} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <img
            src="/logo-mark.png?v=0.7.1"
            alt=""
            width={20}
            height={20}
            className="brand-mark-sm"
          />
        )
      }
      mark={null}
      title={heading}
      subtitle={
        inline
          ? 'Enter your PIN once to unlock all protected modules in this session.'
          : 'Personal Media & Knowledge Archive'
      }
      error={error || undefined}
    >
      <div className="pin-form">
        <Input
          ref={inputRef}
          autoFocus
          aria-label="PIN"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          value={pin}
          maxLength={8}
          className="pin-input"
          onChange={(e) => {
            vm.clear();
            for (const c of e.target.value) vm.input(c);
            setPin(vm.pin);
            setError('');
          }}
        />
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(
            (key, i) =>
              key ? (
                <Button
                  key={key}
                  variant={key === '⌫' ? 'ghost' : 'outline'}
                  className="keypad-key"
                  aria-label={key === '⌫' ? 'Backspace' : key}
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setPin(key === '⌫' ? vm.backspace() : vm.input(key));
                  }}
                >
                  {key === '⌫' ? (
                    <Delete size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    key
                  )}
                </Button>
              ) : (
                <span key={`gap-${i}`} aria-hidden="true" />
              ),
          )}
        </div>
        <Button
          variant="secondary"
          disabled={pin.length < 4 || busy}
          loading={busy}
          onClick={() => void submit()}
        >
          Unlock
        </Button>
      </div>
    </LoginBadge>
  );

  if (inline) {
    return (
      <div
        className="pin-inline-gate view-enter"
        role="region"
        aria-label={heading}
      >
        {badge}
      </div>
    );
  }

  return <LoginScreen actions={<ThemeToggle />}>{badge}</LoginScreen>;
}
