import { describe, expect, it } from 'vitest';
import { RemoteBrowser } from '../src/remoteBrowser';

/** a socket double: what it was sent, and a way to say something to it */
function sock() {
  const handlers: Record<string, Array<(...a: any[]) => void>> = {};
  const s = {
    readyState: 1,
    sent: [] as any[],
    send(d: string) {
      s.sent.push(JSON.parse(d));
    },
    close() {
      s.readyState = 3;
      for (const f of handlers.close ?? []) f();
    },
    on(ev: string, fn: (...a: any[]) => void) {
      (handlers[ev] ??= []).push(fn);
    },
    emit(m: object) {
      for (const f of handlers.message ?? []) f(JSON.stringify(m));
    },
  };
  return s;
}

describe("a session's browser on your other devices", () => {
  it('renders a tab on the PC only while a screen watches it; its picture goes to the watcher, its input to the page', () => {
    const rb = new RemoteBrowser();
    let changes = 0;
    rb.onChange = () => changes++;
    expect(rb.open('s1', 'file:///etc/passwd')).toBeNull();
    const t = rb.open('s1', 'https://gitlab.com/x')!;
    expect(rb.open('s1', 'https://gitlab.com/x')!.id).toBe(t.id);
    const pc = sock();
    rb.attachDesktop(pc as never);
    expect(rb.available).toBe(true);
    // nobody watching: nothing asked of the PC
    expect(pc.sent).toEqual([]);
    const ipad = sock();
    expect(rb.attachViewer(ipad as never, t.id)).toBe(true);
    expect(rb.attachViewer(sock() as never, 'nope')).toBe(false);
    ipad.emit({ t: 'size', w: 1024, h: 700 });
    expect(pc.sent).toContainEqual({ t: 'open', id: t.id, url: 'https://gitlab.com/x', w: 1024, h: 700 });
    // the picture to the watcher; the page's state to everyone
    pc.emit({ t: 'frame', id: t.id, data: 'abc', w: 1024, h: 700 });
    expect(ipad.sent).toContainEqual({ t: 'frame', data: 'abc', w: 1024, h: 700 });
    pc.emit({ t: 'state', id: t.id, url: 'https://gitlab.com/x/-/merge_requests/1', title: 'MR 1', canBack: true });
    expect(rb.list()[0]).toMatchObject({ url: 'https://gitlab.com/x/-/merge_requests/1', title: 'MR 1', canBack: true });
    // a tap, and a navigation, to the page; a non-http address isn't
    ipad.emit({ t: 'input', ev: { type: 'tap', x: 10, y: 20 } });
    ipad.emit({ t: 'go', url: 'javascript:alert(1)' });
    ipad.emit({ t: 'nav', action: 'back' });
    expect(pc.sent).toContainEqual({ t: 'input', id: t.id, ev: { type: 'tap', x: 10, y: 20 } });
    expect(pc.sent.some((m) => m.t === 'go')).toBe(false);
    expect(pc.sent).toContainEqual({ t: 'nav', id: t.id, action: 'back' });
    // a popup: a tab of its own
    pc.emit({ t: 'popup', id: t.id, url: 'https://jira.example.com/browse/X-1' });
    expect(rb.list().map((x) => x.url)).toContain('https://jira.example.com/browse/X-1');
    // closed: its watcher's stream ends, the PC lets the page go
    rb.close(t.id);
    expect(ipad.readyState).toBe(3);
    expect(pc.sent).toContainEqual({ t: 'close', id: t.id });
    expect(changes).toBeGreaterThan(2);
  });
});

describe('pictures as bytes, paced by the screen', () => {
  /** a socket that keeps the bytes it is sent apart from its messages */
  function bsock(backlog = 0) {
    const handlers: Record<string, Array<(...a: any[]) => void>> = {};
    const s = {
      readyState: 1,
      bufferedAmount: backlog,
      sent: [] as any[],
      bytes: [] as Buffer[],
      send(d: string | Uint8Array) {
        if (typeof d === 'string') s.sent.push(JSON.parse(d));
        else s.bytes.push(Buffer.from(d));
      },
      close() {},
      on(ev: string, fn: (...a: any[]) => void) {
        (handlers[ev] ??= []).push(fn);
      },
      emit(m: object) {
        for (const f of handlers.message ?? []) f(JSON.stringify(m));
      },
      emitBytes(b: Buffer) {
        for (const f of handlers.message ?? []) f(b, true);
      },
    };
    return s;
  }
  const picture = (id: string, w: number, h: number, body: string) => {
    const idb = Buffer.from(id);
    const head = Buffer.alloc(1 + idb.length + 4);
    head.writeUInt8(idb.length, 0);
    idb.copy(head, 1);
    head.writeUInt16BE(w, 1 + idb.length);
    head.writeUInt16BE(h, 3 + idb.length);
    return Buffer.concat([head, Buffer.from(body)]);
  };

  it("passes a tab's picture to its screens without the id, and their word back to the PC", () => {
    const rb = new RemoteBrowser();
    const t = rb.open('s1', 'https://example.com/')!;
    const pc = bsock();
    rb.attachDesktop(pc as never);
    const phone = bsock();
    rb.attachViewer(phone as never, t.id);
    phone.emit({ t: 'size', w: 390, h: 700 });
    pc.emitBytes(picture(t.id, 390, 700, 'JPEG'));
    expect(phone.bytes).toHaveLength(1);
    expect([phone.bytes[0].readUInt16BE(0), phone.bytes[0].readUInt16BE(2), phone.bytes[0].subarray(4).toString()]).toEqual([390, 700, 'JPEG']);
    phone.emit({ t: 'ack' });
    expect(pc.sent).toContainEqual({ t: 'ack', id: t.id });
    // whether a field has the focus reaches the screen
    pc.emit({ t: 'editable', id: t.id, on: true });
    expect(phone.sent).toContainEqual({ t: 'editable', on: true });
  });
  it('skips a screen that is far behind, and tells the PC not to wait for it', () => {
    const rb = new RemoteBrowser();
    const t = rb.open('s1', 'https://example.com/')!;
    const pc = bsock();
    rb.attachDesktop(pc as never);
    const slow = bsock(5_000_000);
    rb.attachViewer(slow as never, t.id);
    slow.emit({ t: 'size', w: 390, h: 700 });
    pc.emitBytes(picture(t.id, 390, 700, 'JPEG'));
    expect(slow.bytes).toHaveLength(0);
    expect(pc.sent).toContainEqual({ t: 'ack', id: t.id });
  });
  it('ignores bytes for a tab it does not have, or cut short', () => {
    const rb = new RemoteBrowser();
    const t = rb.open('s1', 'https://example.com/')!;
    const pc = bsock();
    rb.attachDesktop(pc as never);
    const phone = bsock();
    rb.attachViewer(phone as never, t.id);
    pc.emitBytes(picture('nope', 1, 1, 'x'));
    pc.emitBytes(Buffer.from([9, 1]));
    pc.emitBytes(Buffer.alloc(0));
    expect(phone.bytes).toHaveLength(0);
  });
});
