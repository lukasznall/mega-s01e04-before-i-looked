import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DigestNight, DigestRow, ReadNight } from './types.js';

type RunEvent = {
  at: string;
  job: string;
  owner: string | null;
  status: DigestRow['lastStatus'];
  error?: string;
};

function validDate(value: string): boolean {
  if (value.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1];
}

function validTimestamp(value: string): boolean {
  return value.trim() === value
    && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    && validDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function isRunEvent(value: unknown): value is RunEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return typeof event.at === 'string' && validTimestamp(event.at)
    && typeof event.job === 'string' && event.job.trim().length > 0
    && (event.owner === null || typeof event.owner === 'string')
    && (event.status === 'ok' || event.status === 'retry' || event.status === 'fail')
    && (!('error' in event) || typeof event.error === 'string');
}

export const readNight: ReadNight = (runsDir, night) => {
  if (!validDate(night)) return null;

  let source: string;
  try {
    source = readFileSync(join(runsDir, `${night}.jsonl`), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }

  const digest: DigestNight = {
    night, rows: [], badLines: 0, counts: { ok: 0, retry: 0, fail: 0 },
  };
  const jobs = new Map<string, { row: DigestRow; first: number; last: number; errorAt: number }>();

  for (const line of source.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      digest.badLines++;
      continue;
    }
    if (!isRunEvent(event)) {
      digest.badLines++;
      continue;
    }

    digest.counts[event.status]++;
    const at = Date.parse(event.at);
    const existing = jobs.get(event.job);
    if (!existing) {
      jobs.set(event.job, {
        row: {
          job: event.job, owner: event.owner, runs: 1,
          retries: event.status === 'retry' ? 1 : 0,
          lastStatus: event.status, lastError: event.error ?? null,
          firstAt: event.at, lastAt: event.at,
        },
        first: at, last: at, errorAt: event.error === undefined ? -Infinity : at,
      });
      continue;
    }

    const { row } = existing;
    row.runs++;
    if (event.status === 'retry') row.retries++;
    if (at < existing.first) {
      existing.first = at;
      row.firstAt = event.at;
    }
    if (at >= existing.last) {
      existing.last = at;
      row.lastAt = event.at;
      row.lastStatus = event.status;
      row.owner = event.owner;
    }
    if (event.error !== undefined && at >= existing.errorAt) {
      existing.errorAt = at;
      row.lastError = event.error;
    }
  }

  digest.rows = [...jobs.values()].map(({ row }) => row)
    .sort((a, b) => a.job < b.job ? -1 : a.job > b.job ? 1 : 0);
  return digest;
};
