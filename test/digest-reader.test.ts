import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readNight } from '../src/digest/reader.js';

const night = '2026-10-28';
const event = {
  at: '2026-10-28T23:00:00+01:00', job: 'lane/sync', status: 'ok', owner: 'rook',
};

describe('night reader', () => {
  let runsDir: string;

  beforeEach(() => { runsDir = mkdtempSync(join(tmpdir(), 'rig-reader-')); });
  afterEach(() => { rmSync(runsDir, { recursive: true, force: true }); });

  function writeEvents(events: unknown[]) {
    writeFileSync(join(runsDir, `${night}.jsonl`), events.map((item) => JSON.stringify(item)).join('\n'));
  }

  it('reads the real fixture without changing it: five jobs and one bad line', () => {
    const digest = readNight(new URL('../runs/', import.meta.url).pathname, night);
    expect(digest).not.toBeNull();
    expect(digest?.badLines).toBe(1);
    expect(digest?.counts).toEqual({ ok: 10, retry: 4, fail: 1 });
    expect(digest?.rows.map((row) => row.job)).toEqual([
      'digest/render', 'fixtures/refresh', 'lane/sync', 'notes/backup', 'rig/rotate-logs',
    ]);
    expect(digest?.rows.find((row) => row.job === 'fixtures/refresh')).toEqual({
      job: 'fixtures/refresh', owner: 'rook', runs: 4, retries: 3,
      lastStatus: 'ok', lastError: 'upstream 503',
      firstAt: '2026-10-29T01:30:00+01:00', lastAt: '2026-10-29T01:37:00+01:00',
    });
    expect(digest?.rows.find((row) => row.job === 'digest/render')?.owner).toBeNull();
  });

  it('returns an empty digest, not null, for an empty or blank-only file', () => {
    for (const source of ['', '\n  \r\n\t\n']) {
      writeFileSync(join(runsDir, `${night}.jsonl`), source);
      expect(readNight(runsDir, night)).toEqual({
        night, rows: [], badLines: 0, counts: { ok: 0, retry: 0, fail: 0 },
      });
    }
  });

  it('returns null for missing files or a missing runs directory', () => {
    expect(readNight(runsDir, night)).toBeNull();
    expect(readNight(join(runsDir, 'missing'), night)).toBeNull();
  });

  it.each([
    '', '../2026-10-28', '/2026-10-28', '2026-10-28/../2026-10-28',
    '2026-10-28\\other', '2026-10-28\0', '2026-10-28.jsonl',
    '2026-1-01', '2026-00-01', '2026-13-01', '2026-04-31',
    '2026-02-29', '1900-02-29', '2026-01-00', '2026-10-28\n',
  ])('rejects invalid nights and traversal attempts: %j', (invalid) => {
    writeEvents([event]);
    expect(readNight(runsDir, invalid)).toBeNull();
  });

  it.each(['2024-02-29', '2000-02-29'])('accepts real leap dates: %s', (leapNight) => {
    writeFileSync(join(runsDir, `${leapNight}.jsonl`), '');
    expect(readNight(runsDir, leapNight)?.night).toBe(leapNight);
  });

  it('rejects invalid night names even when a matching file exists', () => {
    writeFileSync(join(runsDir, `${night}\n.jsonl`), '');
    writeFileSync(join(runsDir, '2026-02-29.jsonl'), '');
    expect(readNight(runsDir, `${night}\n`)).toBeNull();
    expect(readNight(runsDir, '2026-02-29')).toBeNull();
  });

  it('propagates unexpected IO errors rather than reporting a missing night', () => {
    mkdirSync(join(runsDir, `${night}.jsonl`));
    expect(() => readNight(runsDir, night)).toThrow();
    writeFileSync(join(runsDir, 'not-a-directory'), '');
    expect(() => readNight(join(runsDir, 'not-a-directory'), night)).toThrow();
  });

  it('counts malformed JSON and schema-invalid nonblank records, keeping valid rows', () => {
    const invalidRecords: unknown[] = [
      null, [], 42, 'text', {},
      { ...event, at: 'not a date' },
      { ...event, at: '2026-02-30T12:00:00Z' },
      { ...event, at: '2026-10-28T24:00:00Z' },
      { ...event, at: '2026-10-28T23:00:00' },
      { ...event, at: '2026-10-28T23:00:00Z\n' },
      { ...event, job: null }, { ...event, job: '  ' },
      { ...event, status: 'unknown' }, { ...event, owner: 7 },
      { ...event, owner: undefined }, { ...event, error: 7 }, { ...event, error: null },
    ];
    const lines = invalidRecords.map((item) => JSON.stringify(item));
    writeFileSync(join(runsDir, `${night}.jsonl`), [
      '{broken', '', '  ', ...lines, JSON.stringify({ ...event, owner: null }), '',
    ].join('\r\n'));
    const digest = readNight(runsDir, night);
    expect(digest?.badLines).toBe(invalidRecords.length + 1);
    expect(digest?.counts).toEqual({ ok: 1, retry: 0, fail: 0 });
    expect(digest?.rows).toEqual([{
      job: event.job, owner: null, runs: 1, retries: 0, lastStatus: 'ok',
      lastError: null, firstAt: event.at, lastAt: event.at,
    }]);
  });

  it('keeps a present night even if every record is invalid', () => {
    writeEvents([null, { invalid: true }]);
    expect(readNight(runsDir, night)).toEqual({
      night, rows: [], badLines: 2, counts: { ok: 0, retry: 0, fail: 0 },
    });
  });

  it('aggregates by instant, preserves offsets, and keeps the latest error after success', () => {
    writeEvents([
      { ...event, at: '2026-10-29T02:30:00+02:00', status: 'retry', error: 'latest error' },
      { ...event, at: '2026-10-29T01:00:00Z', owner: null },
      { ...event, at: '2026-10-29T01:00:00+01:00', status: 'fail', error: 'older error' },
      { ...event, at: '2026-10-28T23:30:00Z', owner: 'first owner' },
    ]);
    expect(readNight(runsDir, night)).toEqual({
      night, badLines: 0, counts: { ok: 2, retry: 1, fail: 1 },
      rows: [{
        job: event.job, owner: null, runs: 4, retries: 1, lastStatus: 'ok',
        lastError: 'latest error', firstAt: '2026-10-28T23:30:00Z', lastAt: '2026-10-29T01:00:00Z',
      }],
    });
  });

  it('resolves equal instants with the later line for owner, status, and error', () => {
    writeEvents([
      { ...event, at: '2026-10-28T23:00:00+01:00', status: 'fail', error: 'first' },
      { ...event, at: '2026-10-28T22:00:00Z', owner: null, status: 'retry', error: 'second' },
      { ...event, at: '2026-10-28T22:00:00.000Z', owner: 'last' },
    ]);
    expect(readNight(runsDir, night)?.rows[0]).toEqual({
      job: event.job, owner: 'last', runs: 3, retries: 1, lastStatus: 'ok', lastError: 'second',
      firstAt: '2026-10-28T23:00:00+01:00', lastAt: '2026-10-28T22:00:00.000Z',
    });
  });

  it('sorts jobs deterministically and treats special object keys as ordinary jobs', () => {
    const jobs = ['z', '__proto__', 'a', 'Z', 'constructor', 'A'];
    writeEvents(jobs.map((job) => ({ ...event, job })));
    expect(readNight(runsDir, night)?.rows.map((row) => row.job)).toEqual([
      'A', 'Z', '__proto__', 'a', 'constructor', 'z',
    ]);
  });
});
