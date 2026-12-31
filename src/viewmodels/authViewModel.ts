import type { Client } from '../api/client';
export function authViewModel(client: Client) {
  let pin = '';
  return {
    get pin() {
      return pin;
    },
    input(value: string) {
      if (/^\d$/.test(value) && pin.length < 8) pin += value;
      return pin;
    },
    backspace() {
      pin = pin.slice(0, -1);
      return pin;
    },
    clear() {
      pin = '';
      return pin;
    },
    async status() {
      return client.auth();
    },
    async unlock() {
      if (pin.length < 4) throw new Error('Enter at least 4 digits');
      try {
        await client.unlock(pin);
        pin = '';
      } catch (error) {
        pin = '';
        throw error;
      }
    },
    async lock() {
      await client.lock();
      pin = '';
    },
  };
}
