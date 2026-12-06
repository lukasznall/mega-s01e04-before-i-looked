import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { DigestNight, DigestRow } from '../src/digest/types.js';
import { DigestPage } from '../src/views/digest.js';
import { Layout } from '../src/views/layout.js';

const row: DigestRow = {
  job: 'alpha',
  owner: null,
  runs: 5,
  retries: 3,
  lastStatus: 'fail',
  lastError: null,
  firstAt: '2026-10-28T01:00:00+02:00',
  lastAt: '2026-10-28T02:00:00+02:00',
};

async function render(rows: DigestRow[], badLines = 0, night = '2026-10-28') {
  const digest: DigestNight = {
    night, rows, badLines, counts: { ok: 0, retry: 0, fail: 0 },
  };
  const app = new Hono();
  app.get('/', (c) => c.html(
    <Layout title="digest" lane={{ id: 'lane-07', marker: 'TEST-MARKER' }}>
      <DigestPage digest={digest} />
    </Layout>,
  ));
  return (await app.request('/')).text();
}

describe('digest view', () => {
  it('renders every row field, null placeholders, original offsets and the lane', async () => {
    const html = await render([row, { ...row, job: 'beta', owner: 'rook', lastError: 'timeout' }], 1);
    expect(html).toContain('TEST-MARKER');
    expect(html).toContain('digest · 2026-10-28');
    expect(html).toContain('bad lines: 1');
    expect(html).toContain('<td>alpha</td><td>—</td><td>5</td>');
    expect(html).toContain('<td class="warn">3</td><td class="warn">fail</td><td>—</td>');
    expect(html).toContain('<td>rook</td>');
    expect(html).toContain('<td>timeout</td>');
    expect(html).toContain(`<td>${row.firstAt}</td><td>${row.lastAt}</td>`);
    expect(html.indexOf('data-job="alpha"')).toBeLessThan(html.indexOf('data-job="beta"'));
    expect(html).not.toContain('<script');
  });

  it('only warns on retries at least three and failed status', async () => {
    const html = await render([{ ...row, retries: 2, lastStatus: 'retry' }]);
    expect(html).toContain('<td>2</td><td>retry</td>');
    expect(html).not.toContain('class="warn"');
    expect(html).not.toContain('bad lines:');
  });

  it('renders an empty night and still reports bad lines', async () => {
    const html = await render([], 2);
    expect(html).toContain('nothing ran');
    expect(html).toContain('bad lines: 2');
    expect(html).not.toContain('<table');
  });

  it('escapes text and data-job attributes using JSX', async () => {
    const input = '<script>alert("x")</script>';
    const html = await render([{ ...row, job: input, owner: input, lastError: input }], 0, input);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('data-job="<');
    expect(html).toContain('data-job="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"');
  });
});
