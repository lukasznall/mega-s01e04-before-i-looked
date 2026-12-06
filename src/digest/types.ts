export type DigestRow = {
  job: string;
  owner: string | null;
  /** All valid events for this job, including retries and failures. */
  runs: number;
  retries: number;
  lastStatus: 'ok' | 'retry' | 'fail';
  /** Most recent recorded error; a later success does not clear it. */
  lastError: string | null;
  /** Chronological bounds, preserving the original timestamp strings/offsets. */
  firstAt: string;
  lastAt: string;
};

export type DigestNight = {
  night: string;
  /** Sorted by job in ascending code-unit order (independent of locale). */
  rows: DigestRow[];
  /** Invalid nonblank JSON or schema-invalid records. */
  badLines: number;
  /** Counts of valid input events, not final job statuses. */
  counts: { ok: number; retry: number; fail: number };
};

/**
 * Read runsDir/<night>.jsonl synchronously. Night must be a real YYYY-MM-DD date.
 * Missing files and invalid nights return null; existing empty files do not.
 * Unexpected IO errors propagate. Owner/status follow the latest event; errors
 * follow the latest event containing an error. Equal timestamps use the later
 * input line. Empty/blank lines are ignored.
 */
export type ReadNight = (runsDir: string, night: string) => DigestNight | null;
