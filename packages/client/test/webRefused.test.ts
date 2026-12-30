import { describe, expect, it } from 'vitest';
import { refusedName, refusedNote, withRefused } from '../src/lib/webRefused';

describe('what a page was refused, by its address', () => {
  it('names what was asked for; an unknown one by its own name', () => {
    expect(refusedName('geolocation')).toBe('your location');
    expect(refusedName('openExternal')).toBe('opening another app');
    expect(refusedName('someNew-thing')).toBe('some new thing');
  });
  it('each thing once per site; another site starts clean', () => {
    let r = withRefused(undefined, 'a.example', 'geolocation');
    r = withRefused(r, 'a.example', 'geolocation');
    expect(r).toEqual({ host: 'a.example', perms: ['your location'] });
    r = withRefused(r, 'a.example', 'midi');
    expect(withRefused(r, 'a.example', 'midiSysex').perms).toEqual(['your location', 'MIDI devices']);
    expect(withRefused(r, 'b.example', 'media')).toEqual({ host: 'b.example', perms: ['the camera or microphone'] });
  });
  it('the note shows only while the tab is on that site', () => {
    const one = withRefused(undefined, 'a.example', 'geolocation');
    expect(refusedNote(one, 'a.example')).toMatchObject({ short: 'Blocked: your location' });
    expect(refusedNote(one, 'a.example')!.title).toContain('asked for your location.');
    expect(refusedNote(one, 'b.example')).toBeNull();
    expect(refusedNote(undefined, 'a.example')).toBeNull();
    const two = withRefused(one, 'a.example', 'notifications');
    expect(refusedNote(two, 'a.example')).toMatchObject({ short: 'Blocked: 2 requests' });
    expect(refusedNote(two, 'a.example')!.title).toContain('your location and notifications.');
  });
});
