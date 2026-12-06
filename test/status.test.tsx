import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { nightsOnDisk, readStatus } from '../src/status.js';

let runsDir: string;
const config = () => ({ adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir });

beforeEach(() => {
  runsDir = mkdtempSync(join(tmpdir(), 'rig-status-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(runsDir, { recursive: true, force: true });
});

describe('status board', () => {
  it('preserves the board and links every night with valid event counts, newest first', async () => {
    vi.stubEnv('LANE_MARKER', 'TEST-MARKER');
    const statuses = ['ok', 'retry', 'retry', 'retry', 'fail', 'ok'];
    const events = statuses.map((status, index) => JSON.stringify({
      at: `2026-10-28T01:00:0${index}+01:00`, job: 'one-job', owner: null, status,
    }));
    writeFileSync(join(runsDir, '2026-10-28.jsonl'), [...events, 'not json', '{"status":"ok"}'].join('\n'));
    writeFileSync(join(runsDir, '2026-10-27.jsonl'), '');
    writeFileSync(join(runsDir, 'notes.txt'), 'not a night');

    const res = await createApp(config()).request('/');
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('TEST-MARKER');
    expect(html).toContain('<h1>status</h1>');
    expect(html).toContain('shim');
    expect(html).toContain('2026-10-29T14:06:00+01:00');
    expect(html).toContain('last beat');
    expect(html).toContain('<a href="/digest/2026-10-28">2026-10-28</a> · ok 2 / retry 3 / fail 1');
    expect(html).toContain('<a href="/digest/2026-10-27">2026-10-27</a> · ok 0 / retry 0 / fail 0');
    expect(html.indexOf('/digest/2026-10-28')).toBeLessThan(html.indexOf('/digest/2026-10-27'));
    expect(html).not.toContain('notes.txt');
    expect(html).not.toContain('<script');
  });

  it('keeps a link with missing counts when a listed file is no longer readable because it is missing', async () => {
    symlinkSync(join(runsDir, 'gone.jsonl'), join(runsDir, '2026-10-28.jsonl'));
    const res = await createApp(config()).request('/');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<a href="/digest/2026-10-28">2026-10-28</a> · ok — / retry — / fail —');
  });

  it('shows the empty state for a missing runs directory', async () => {
    const res = await createApp({ ...config(), runsDir: join(runsDir, 'missing') }).request('/');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('nothing in runs/');
  });

  it('does not hide unexpected directory listing errors', () => {
    const file = join(runsDir, 'not-a-directory');
    writeFileSync(file, '');
    expect(() => nightsOnDisk(file)).toThrow(expect.objectContaining({ code: 'ENOTDIR' }));
  });

  it('does not hide unexpected night read errors', () => {
    mkdirSync(join(runsDir, '2026-10-28.jsonl'));
    expect(() => readStatus(config())).toThrow(expect.objectContaining({ code: 'EISDIR' }));
  });

  it('health answers with the lane id', async () => {
    const res = await createApp({ ...config(), runsDir: join(runsDir, 'missing') }).request('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, lane: 'lane-07' });
  });
});
