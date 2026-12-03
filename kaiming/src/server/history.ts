/**
 * Reading a session's Pi history for the browser (R1 `session.messages.list`).
 *
 * The history file is the authority; this reader is deliberately forgiving about lines it cannot
 * parse (they are reported, never guessed) and correlates each message with the input that produced
 * it through the host's own marker entries - the same correlation the runtime uses to recover.
 *
 * The file is append-only during a session, so unchanged files are cached by identity and stat.
 * A reconnect snapshot only needs the tail; `readPiHistoryTail` reads backwards and falls back to
 * the full reader whenever the tail cannot prove the same correlation.
 */
import {
  closeSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  type BigIntStats,
} from 'node:fs';
import { projectContentImages } from './image-projection.ts';

export const INPUT_MARKER_CUSTOM_TYPE = 'kaiming.input-marker';

export interface HistoryRecord {
  readonly index: number;
  readonly id: string | null;
  readonly type: string;
  readonly role: 'user' | 'assistant' | 'system' | 'toolResult' | null;
  readonly content: unknown;
  /** Tool identity, only for a result message (PI's ToolResultMessage carries them). */
  readonly toolCallId: string | null;
  readonly toolName: string | null;
  readonly isError: boolean | null;
  readonly timestamp: string | null;
  /** The input this entry belongs to, when a host marker precedes it. */
  readonly inputId: string | null;
  readonly marker: { readonly inputId: string; readonly requestDigest?: string } | null;
}

export interface HistoryRead {
  readonly found: boolean;
  readonly header: { readonly sessionId: string | null; readonly cwd: string | null; readonly version: number | null } | null;
  readonly records: readonly HistoryRecord[];
  readonly problems: readonly string[];
}

const HISTORY_CACHE_ENTRIES = 8;
const HISTORY_CACHE_BYTES = 64 * 1024 * 1024;
const TAIL_CHUNK_BYTES = 256 * 1024;
const TAIL_MAX_BYTES = 8 * 1024 * 1024;

interface CachedHistory {
  readonly path: string;
  readonly read: HistoryRead;
  readonly bytes: number;
}

const historyCache = new Map<string, CachedHistory>();
let historyCacheBytes = 0;

function historyKey(piFile: string, stamp: BigIntStats, agentDir: string | undefined): string {
  return [
    piFile,
    agentDir ?? '',
    stamp.dev.toString(),
    stamp.ino.toString(),
    stamp.size.toString(),
    stamp.mtimeNs.toString(),
  ].join('\0');
}

function trimHistoryCache(): void {
  while (historyCache.size > HISTORY_CACHE_ENTRIES || historyCacheBytes > HISTORY_CACHE_BYTES) {
    const oldest = historyCache.entries().next();
    if (oldest.done === true) {
      historyCacheBytes = 0;
      return;
    }
    const [key, entry] = oldest.value;
    historyCache.delete(key);
    historyCacheBytes -= entry.bytes;
  }
}

function cacheHistory(key: string, path: string, read: HistoryRead, fileBytes: number): HistoryRead {
  for (const [existingKey, existing] of historyCache) {
    if (existing.path === path && existingKey !== key) {
      historyCache.delete(existingKey);
      historyCacheBytes -= existing.bytes;
    }
  }
  const bytes = fileBytes + read.records.length * 256;
  historyCache.set(key, { path, read, bytes });
  historyCacheBytes += bytes;
  trimHistoryCache();
  return read;
}

/** Test hook: cached history must not leak between fixtures with identical stats. */
export function clearPiHistoryCache(): void {
  historyCache.clear();
  historyCacheBytes = 0;
}

/**
 * Read the file. `agentDir` is where image bytes live: a message that carries base64 is projected to
 * an attachment address, because the browser must never be handed the bytes themselves.
 *
 * The stat identity is part of the key, so an append, truncation, replacement or a different agent
 * directory cannot return a stale transcript. A miss parses the whole file; a hit returns the same
 * immutable value the first caller received.
 */
export function readPiHistory(piFile: string | undefined, agentDir?: string): HistoryRead {
  if (piFile === undefined) {
    return { found: false, header: null, records: [], problems: [] };
  }
  let stamp: BigIntStats;
  try {
    stamp = statSync(piFile, { bigint: true });
  } catch {
    return { found: false, header: null, records: [], problems: [] };
  }
  const key = historyKey(piFile, stamp, agentDir);
  const cached = historyCache.get(key);
  if (cached !== undefined) {
    // Refresh insertion order: the cache is an LRU, not a FIFO.
    historyCache.delete(key);
    historyCache.set(key, cached);
    return cached.read;
  }
  let text: string;
  try {
    text = readFileSync(piFile, 'utf8');
  } catch {
    return { found: false, header: null, records: [], problems: [] };
  }
  const read = parsePiHistory(text, agentDir);
  return cacheHistory(key, piFile, read, Number(stamp.size));
}

function parsePiHistory(text: string, agentDir: string | undefined): HistoryRead {
  const problems: string[] = [];
  const records: HistoryRecord[] = [];
  let header: HistoryRead['header'] = null;
  let currentInputId: string | null = null;
  const lines = text.split('\n');
  for (const [index, raw] of lines.entries()) {
    if (raw.trim() === '') {
      continue;
    }
    let entry: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== 'object' || parsed === null) {
        problems.push(`line ${index + 1}: not a JSON object`);
        continue;
      }
      entry = parsed as Record<string, unknown>;
    } catch {
      problems.push(`line ${index + 1}: not JSON`);
      continue;
    }
    const type = typeof entry['type'] === 'string' ? entry['type'] : 'unknown';
    if (type === 'session') {
      header = {
        sessionId: typeof entry['id'] === 'string' ? entry['id'] : null,
        cwd: typeof entry['cwd'] === 'string' ? entry['cwd'] : null,
        version: typeof entry['version'] === 'number' ? entry['version'] : null,
      };
      continue;
    }
    const id = typeof entry['id'] === 'string' ? entry['id'] : null;
    const timestamp = typeof entry['timestamp'] === 'string' ? entry['timestamp'] : null;
    if (type === 'custom' && entry['customType'] === INPUT_MARKER_CUSTOM_TYPE) {
      const data = (typeof entry['data'] === 'object' && entry['data'] !== null
        ? entry['data']
        : {}) as Record<string, unknown>;
      const inputId = typeof data['inputId'] === 'string' ? data['inputId'] : '';
      currentInputId = inputId === '' ? currentInputId : inputId;
      records.push({
        index,
        id,
        type,
        role: null,
        content: null,
        toolCallId: null,
        toolName: null,
        isError: null,
        timestamp,
        inputId: currentInputId,
        marker: {
          inputId: currentInputId ?? '',
          ...(typeof data['requestDigest'] === 'string' ? { requestDigest: data['requestDigest'] } : {}),
        },
      });
      continue;
    }
    if (type !== 'message') {
      // Other session entries (compaction, branches) are not conversation and are not listed.
      continue;
    }
    const message = (typeof entry['message'] === 'object' && entry['message'] !== null
      ? entry['message']
      : {}) as Record<string, unknown>;
    const role =
      message['role'] === 'user' || message['role'] === 'assistant' || message['role'] === 'system' || message['role'] === 'toolResult'
        ? message['role']
        : null;
    records.push({
      index,
      id,
      type,
      role,
      content: projectContentImages(message['content'] ?? null, agentDir),
      toolCallId: typeof message['toolCallId'] === 'string' ? message['toolCallId'] : null,
      toolName: typeof message['toolName'] === 'string' ? message['toolName'] : null,
      isError: typeof message['isError'] === 'boolean' ? message['isError'] : null,
      timestamp,
      inputId: currentInputId,
      marker: null,
    });
  }
  return { found: true, header, records, problems };
}

export interface HistoryTail {
  readonly messages: readonly HistoryRecord[];
  readonly hasEarlier: boolean;
  readonly leaf: string | null;
  readonly problems: readonly string[];
}

function tailFromRead(read: HistoryRead, limit: number): HistoryTail {
  const messages = tailHistory(read, limit).records;
  return {
    messages,
    hasEarlier: read.records.filter((record) => record.type === 'message').length > limit,
    leaf: read.records.at(-1)?.id ?? null,
    problems: read.problems,
  };
}

/**
 * Read only the tail of a history file. This is for a reconnect snapshot, not for pagination:
 * the full reader remains the authority for `session.messages.list` and its boundary/correlation
 * summary.
 *
 * A backwards read is only accepted when the first retained message has a marker at or before it
 * (so `inputId` is not guessed). Anything ambiguous falls back to the full parse; the tail reader
 * must not be faster by changing the answer.
 */
export function readPiHistoryTail(piFile: string | undefined, limit: number, agentDir?: string): HistoryTail {
  if (piFile === undefined) {
    return { messages: [], hasEarlier: false, leaf: null, problems: [] };
  }
  let stamp: BigIntStats;
  try {
    stamp = statSync(piFile, { bigint: true });
  } catch {
    return { messages: [], hasEarlier: false, leaf: null, problems: [] };
  }
  if (stamp.size <= BigInt(TAIL_CHUNK_BYTES)) {
    return tailFromRead(readPiHistory(piFile, agentDir), limit);
  }
  let fd: number;
  try {
    fd = openSync(piFile, 'r');
  } catch {
    return { messages: [], hasEarlier: false, leaf: null, problems: [] };
  }
  try {
    let offset = Number(stamp.size);
    const chunks: Buffer[] = [];
    let bytes = 0;
    let nextParseAt = 0;
    while (offset > 0 && bytes < TAIL_MAX_BYTES) {
      const start = Math.max(0, offset - TAIL_CHUNK_BYTES);
      const length = offset - start;
      const chunk = readRange(fd, start, length);
      if (chunk === null) {
        return tailFromRead(readPiHistory(piFile, agentDir), limit);
      }
      chunks.unshift(chunk);
      bytes += length;
      offset = start;
      if (offset > 0 && bytes < nextParseAt) {
        continue;
      }
      nextParseAt = bytes + 1024 * 1024;
      const text = Buffer.concat(chunks).toString('utf8');
      const complete = offset === 0 || byteBefore(fd, offset) === 0x0a;
      const segment = complete ? text : text.slice(text.indexOf('\n') + 1);
      if (segment === '' && offset > 0) {
        continue;
      }
      const parsed = parsePiHistory(segment, agentDir);
      if (parsed.problems.length > 0) {
        // The full reader owns problem reporting; never hide a malformed line behind a tail.
        return tailFromRead(readPiHistory(piFile, agentDir), limit);
      }
      const tail = tailFromRead(parsed, limit);
      if (offset === 0) {
        return tail;
      }
      const messageCount = parsed.records.filter((record) => record.type === 'message').length;
      if (messageCount > limit && markerCoversFirst(parsed, tail.messages[0])) {
        return {
          ...tail,
          hasEarlier: true,
        };
      }
    }
    return tailFromRead(readPiHistory(piFile, agentDir), limit);
  } finally {
    closeSync(fd);
  }
}

function readRange(fd: number, start: number, length: number): Buffer | null {
  const buffer = Buffer.allocUnsafe(length);
  let filled = 0;
  while (filled < length) {
    const read = readSync(fd, buffer, filled, length - filled, start + filled);
    if (read <= 0) break;
    filled += read;
  }
  return filled === length ? buffer : null;
}

function byteBefore(fd: number, offset: number): number | null {
  if (offset <= 0) {
    return null;
  }
  const byte = Buffer.allocUnsafe(1);
  return readSync(fd, byte, 0, 1, offset - 1) === 1 ? (byte[0] ?? null) : null;
}

function markerCoversFirst(parsed: HistoryRead, first: HistoryRecord | undefined): boolean {
  if (first === undefined || first.inputId !== null) {
    return true;
  }
  const firstMessageIndex = parsed.records.indexOf(first);
  if (firstMessageIndex < 0) {
    return false;
  }
  return parsed.records
    .slice(0, firstMessageIndex + 1)
    .some((record) => record.marker !== null);
}

/** Page the message records: the cursor is a previous page's last entry id (stable across appends). */
export function pageHistory(
  read: { records: readonly HistoryRecord[] },
  cursor: string | undefined,
  limit: number,
): { readonly records: readonly HistoryRecord[]; readonly nextCursor: string | null; readonly unknownCursor: boolean } {
  const messages = read.records.filter((record) => record.type === 'message');
  let start = 0;
  if (cursor !== undefined) {
    const found = messages.findIndex((record) => record.id === cursor);
    if (found < 0) {
      return { records: [], nextCursor: null, unknownCursor: true };
    }
    start = found + 1;
  }
  const page = messages.slice(start, start + limit);
  const next = start + limit < messages.length ? (page[page.length - 1]?.id ?? null) : null;
  return { records: page, nextCursor: next, unknownCursor: false };
}

/**
 * The page of messages strictly BEFORE one entry, so a reader can walk a long conversation backwards
 * (the forward cursor only ever moves towards the newest message).
 *
 * Returns `previousCursor` = the first entry of this page, or null at the beginning of the history.
 */
export function pageHistoryBefore(
  read: { records: readonly HistoryRecord[] },
  before: string,
  limit: number,
): {
  readonly records: readonly HistoryRecord[];
  readonly previousCursor: string | null;
  readonly unknownCursor: boolean;
} {
  const messages = read.records.filter((record) => record.type === 'message');
  const found = messages.findIndex((record) => record.id === before);
  if (found < 0) {
    return { records: [], previousCursor: null, unknownCursor: true };
  }
  const start = Math.max(found - limit, 0);
  const page = messages.slice(start, found);
  return {
    records: page,
    previousCursor: start > 0 ? (page[0]?.id ?? null) : null,
    unknownCursor: false,
  };
}

/** The LAST `limit` message records: a reconnect snapshot must describe the conversation's
 *  tail — the first-page cut silently dropped the newest turns once history passed the cap. */
export function tailHistory(
  read: { records: readonly HistoryRecord[] },
  limit: number,
): { readonly records: readonly HistoryRecord[] } {
  const messages = read.records.filter((record) => record.type === 'message');
  return { records: messages.slice(Math.max(messages.length - limit, 0)) };
}
