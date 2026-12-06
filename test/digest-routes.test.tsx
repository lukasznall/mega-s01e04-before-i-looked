import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { RigConfig } from '../src/config.js';
import type { DigestNight } from '../src/digest/types.js';

const night = '2026-10-28';

// Only inspect the agreed table/row contract, not column order or heading copy.
function decode(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
    if (entity.startsWith('#')) {
      return String.fromCodePoint(
        entity[1].toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10),
      );
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity.toLowerCase()] ?? '';
  });
}

function textContent(html: string) {
  return decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function tableRows(html: string) {
  const body = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? '';
  return Array.from(body.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi), (match) => ({
    job: decode(match[1].match(/\bdata-job=(['"])(.*?)\1/i)?.[2] ?? ''),
    markup: match[0],
    cells: Array.from(match[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), (cell) =>
      textContent(cell[1]),
    ),
  }));
}

function hasWarning(markup: string) {
  return /\bclass=(['"])[^'"]*\bwarn\b[^'"]*\1/i.test(markup);
}

describe('digest routes', () => {
  let runsDir: string;
  let config: RigConfig;

  beforeEach(() => {
    runsDir = mkdtempSync('/tmp/opencode/digest-routes-');
    config = {
      adapter: 'shim',
      installed: '2026-10-29T14:06:00+01:00',
      beatEverySeconds: 60,
      runsDir,
    };
  });

  afterEach(() => {
    rmSync(runsDir, { recursive: true, force: true });
  });

  function writeNight(lines: unknown[]) {
    writeFileSync(join(runsDir, `${night}.jsonl`), lines.map((line) => JSON.stringify(line)).join('\n'));
  }

  function successFixture(): DigestNight {
    const event = (job: string, status: string, hour: number, owner: string | null, error?: string) => ({
      at: `${night}T${hour.toString().padStart(2, '0')}:00:00+02:00`, job, status, owner, error,
    });
    writeNight([
      event('beta', 'retry', 1, 'bea'),
      event('alpha', 'ok', 4, null),
      event('zeta', 'ok', 1, 'zed'),
      event('alpha', 'retry', 1, null, 'first error'),
      event('Zeta', 'fail', 1, 'zoe', 'still broken'),
      event('alpha', 'retry', 3, null, 'latest error'),
      event('_queued', 'retry', 1, 'quinn'),
      event('beta', 'retry', 2, 'bea'),
      event('alpha', 'retry', 2, null),
      event('beta', 'ok', 3, 'bea'),
    ]);
    const at = (hour: number) => `${night}T0${hour}:00:00+02:00`;
    return {
      night,
      rows: [
        { job: 'Zeta', owner: 'zoe', runs: 1, retries: 0, lastStatus: 'fail', lastError: 'still broken', firstAt: at(1), lastAt: at(1) },
        { job: '_queued', owner: 'quinn', runs: 1, retries: 1, lastStatus: 'retry', lastError: null, firstAt: at(1), lastAt: at(1) },
        { job: 'alpha', owner: null, runs: 4, retries: 3, lastStatus: 'ok', lastError: 'latest error', firstAt: at(1), lastAt: at(4) },
        { job: 'beta', owner: 'bea', runs: 3, retries: 2, lastStatus: 'ok', lastError: null, firstAt: at(1), lastAt: at(3) },
        { job: 'zeta', owner: 'zed', runs: 1, retries: 0, lastStatus: 'ok', lastError: null, firstAt: at(1), lastAt: at(1) },
      ],
      badLines: 0,
      counts: { ok: 3, retry: 6, fail: 1 },
    };
  }

  it('returns aggregated JSON rows in code-unit order, keeping offsets and the last recorded error', async () => {
    const expected = successFixture();
    const response = await createApp(config).request(`/api/digest/${night}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/application\/json/);
    expect(await response.json()).toEqual(expected);
  });

  it('renders the layout and every row field, matching JSON jobs and order', async () => {
    const expected = successFixture();
    const app = createApp(config);
    const response = await app.request(`/digest/${night}`);
    const jsonResponse = await app.request(`/api/digest/${night}`);

    expect(response.status).toBe(200);
    expect(jsonResponse.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/text\/html/);
    const html = await response.text();
    const json = await jsonResponse.json() as DigestNight;
    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toMatch(/<header\b/);
    expect(html).toMatch(/<style\b/);
    expect(html).not.toMatch(/<script\b/i);
    expect(html.match(/<table\b/gi)).toHaveLength(1);
    const rows = tableRows(html);
    expect(rows.map((row) => row.job)).toEqual(expected.rows.map((row) => row.job));
    expect(rows.map((row) => row.job)).toEqual(json.rows.map((row) => row.job));
    for (const [index, row] of expected.rows.entries()) {
      const cells = rows[index].cells;
      for (const value of Object.values(row)) {
        expect(cells).toContain(value === null ? '—' : String(value));
      }
      expect(cells.filter((cell) => cell === '—')).toHaveLength(
        Number(row.owner === null) + Number(row.lastError === null),
      );
      expect(hasWarning(rows[index].markup)).toBe(row.retries >= 3 || row.lastStatus === 'fail');
    }
  });

  it.each(['/digest', '/api/digest'])('%s returns 404 for a missing night', async (route) => {
    const response = await createApp(config).request(`${route}/${night}`);
    expect(response.status).toBe(404);
  });

  it.each(['not-a-night', '2026-02-30', '2026-13-01'])('rejects invalid night %s on both routes even if a file exists', async (invalidNight) => {
    writeFileSync(join(runsDir, `${invalidNight}.jsonl`), '');
    const app = createApp(config);
    expect((await app.request(`/digest/${invalidNight}`)).status).toBe(404);
    expect((await app.request(`/api/digest/${invalidNight}`)).status).toBe(404);
  });

  it('serves an existing empty night as 200 with no rows and a nothing-ran message', async () => {
    writeFileSync(join(runsDir, `${night}.jsonl`), '');
    const app = createApp(config);
    const page = await app.request(`/digest/${night}`);
    const api = await app.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(api.status).toBe(200);
    const html = await page.text();
    expect(textContent(html)).toMatch(/nothing ran/i);
    expect(tableRows(html)).toEqual([]);
    expect(await api.json()).toEqual({ night, rows: [], badLines: 0, counts: { ok: 0, retry: 0, fail: 0 } });
  });

  it('keeps valid rows when a line is malformed and exposes the bad-line count on both routes', async () => {
    const path = join(runsDir, `${night}.jsonl`);
    // Blank lines are not malformed events.
    writeFileSync(path, `${JSON.stringify({ at: `${night}T01:00:00-04:00`, job: 'survivor', owner: null, status: 'ok' })}\n\nnot json\n`);
    const app = createApp(config);
    const page = await app.request(`/digest/${night}`);
    const api = await app.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(api.status).toBe(200);
    const json = await api.json() as DigestNight;
    expect(json).toEqual({
      night,
      rows: [{ job: 'survivor', owner: null, runs: 1, retries: 0, lastStatus: 'ok', lastError: null, firstAt: `${night}T01:00:00-04:00`, lastAt: `${night}T01:00:00-04:00` }],
      badLines: 1,
      counts: { ok: 1, retry: 0, fail: 0 },
    });
    const html = await page.text();
    expect(tableRows(html).map((row) => row.job)).toEqual(json.rows.map((row) => row.job));
    expect(textContent(html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '')).toMatch(
      /(?:\b1\s+(?:(?:bad|malformed|invalid|skipped)\s+)+lines?\b|\b(?:bad|malformed|invalid|skipped)\s+lines?\s*[:=]?\s*1\b)/i,
    );
  });

  it('escapes log strings in table text and data-job while JSON preserves the original values', async () => {
    const job = '<script>alert("job")</script>&';
    const owner = '<img src=x onerror="alert(1)">&';
    const error = '<svg onload="alert(2)">error & details</svg>';
    writeNight([{ at: `${night}T01:00:00+01:00`, job, owner, status: 'fail', error }]);
    const app = createApp(config);
    const page = await app.request(`/digest/${night}`);
    const api = await app.request(`/api/digest/${night}`);

    expect(page.status).toBe(200);
    expect(api.status).toBe(200);
    const html = await page.text();
    expect(html).not.toMatch(/<(?:script|img|svg)\b/i);
    expect(html).not.toContain(job);
    expect(html).not.toContain(owner);
    expect(html).not.toContain(error);
    const rows = tableRows(html);
    expect(rows).toHaveLength(1);
    expect(rows[0].job).toBe(job);
    expect(rows[0].cells).toEqual(expect.arrayContaining([job, owner, error]));
    const json = await api.json() as DigestNight;
    expect(json.rows).toHaveLength(1);
    expect(json.rows[0]).toMatchObject({ job, owner, lastError: error });
  });
});
