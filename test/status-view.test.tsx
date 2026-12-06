import { describe, expect, it } from 'vitest';
import type { Status } from '../src/status.js';
import { StatusBoard } from '../src/views/status.js';

const status: Status = {
  adapter: 'shim',
  installed: '2026-10-29T14:06:00+01:00',
  lastBeat: { at: '2026-10-29T14:07:00+01:00', pid: 123, laneId: 'lane-07' },
  nights: [],
};

describe('status board view', () => {
  it('renders links and event counts beside each night, including zeros', () => {
    const html = StatusBoard({ status: {
      ...status,
      nights: [
        { night: '2026-10-28', counts: { ok: 2, retry: 3, fail: 1 } },
        { night: '2026-10-27', counts: { ok: 0, retry: 0, fail: 0 } },
      ],
    } }).toString();
    expect(html).toContain('<a href="/digest/2026-10-28">2026-10-28</a> · ok 2 / retry 3 / fail 1');
    expect(html).toContain('<a href="/digest/2026-10-27">2026-10-27</a> · ok 0 / retry 0 / fail 0');
    expect(html).toContain('2026-10-29T14:07:00+01:00 · pid 123');
    expect(html).not.toContain('<script');
  });

  it('keeps missing information visible instead of dropping the night', () => {
    const html = StatusBoard({ status: {
      ...status,
      lastBeat: null,
      nights: [{ night: '2026-10-28', counts: null }],
    } }).toString();
    expect(html).toContain('<a href="/digest/2026-10-28">2026-10-28</a> · ok — / retry — / fail —');
    expect(html).toContain('<span class="warn">none</span>');
  });

  it('preserves the empty state and escapes board data', () => {
    const html = StatusBoard({ status: { ...status, adapter: '<script>alert(1)</script>' } }).toString();
    expect(html).toContain('nothing in runs/');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script');
  });
});
