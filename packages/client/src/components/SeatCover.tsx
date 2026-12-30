import { useEffect } from 'react';
import { create } from 'zustand';

/** Cora in use on another of your devices (its name): this screen is covered until you use it here. */
export const useSeat = create<{ elsewhere: string | null }>(() => ({ elsewhere: null }));

/**
 * Cora in use on another device: nothing of Cora is
 * drawn here. The screen goes to the lock screen in its seat mode (lock.html?seat): Cora's orb, and your PIN on its
 * keypad to use Cora here (a device can't without a PIN set; the PC can); on the PC, Disconnect remote devices too.
 * It comes back to the dashboard once Cora is in use here.
 */
export function SeatCover() {
  const name = useSeat((s) => s.elsewhere);
  useEffect(() => {
    if (name) location.replace('/lock.html?seat');
  }, [name]);
  // the moment before the lock screen loads: the same dark, nothing of Cora
  return name ? <div style={{ position: 'fixed', inset: 0, background: '#09090b' }} /> : null;
}
