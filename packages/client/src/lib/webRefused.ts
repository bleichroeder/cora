/**
 * What a page asked for that Cora's browser refused (location, camera, notifications...), in words, for the note by
 * its address. Cora's browser allows pages clipboard writes and fullscreen only (the Tools' sites a little more): a
 * page that needs more is opened in your own browser.
 */
const NAMES: Record<string, string> = {
  geolocation: 'your location',
  media: 'the camera or microphone',
  mediaKeySystem: 'protected media playback',
  notifications: 'notifications',
  midi: 'MIDI devices',
  midiSysex: 'MIDI devices',
  pointerLock: 'locking the pointer',
  keyboardLock: 'locking the keyboard',
  'clipboard-read': 'reading the clipboard',
  'display-capture': 'sharing the screen',
  openExternal: 'opening another app',
  'window-management': 'placing windows',
  'local-fonts': 'your installed fonts',
  'idle-detection': 'knowing when you are idle',
  'storage-access': 'its cookies inside another site',
  'top-level-storage-access': 'its cookies inside another site',
  'speaker-selection': 'choosing the speaker',
  hid: 'a device',
  serial: 'a device',
  usb: 'a device',
};

export const refusedName = (perm: string): string => NAMES[perm] ?? perm.replace(/[-_]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

export type Refused = { host: string; perms: string[] };

/** A page was refused something: kept per tab for the site it is on (another site starts clean), each thing once. */
export function withRefused(cur: Refused | undefined, host: string, perm: string): Refused {
  const name = refusedName(perm);
  if (!cur || cur.host !== host) return { host, perms: [name] };
  return cur.perms.includes(name) ? cur : { host, perms: [...cur.perms, name] };
}

/** The note for the page on show: nothing once the tab is on another site. */
export function refusedNote(cur: Refused | undefined, host: string | null): { short: string; title: string } | null {
  if (!cur || !host || cur.host !== host || !cur.perms.length) return null;
  const list = cur.perms.length === 1 ? cur.perms[0] : `${cur.perms.slice(0, -1).join(', ')} and ${cur.perms.at(-1)}`;
  return { short: cur.perms.length === 1 ? `Blocked: ${cur.perms[0]}` : `Blocked: ${cur.perms.length} requests`, title: `This page asked for ${list}. Cora's browser does not allow that. If the page needs it, open it in your own browser.` };
}
