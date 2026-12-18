export type MemoryGuardErrorCode =
  | 'MEMORY_BUDGET_EXCEEDED'
  | 'INVALID_BUDGET_CONFIG'
  | 'PAYLOAD_LIMIT_EXCEEDED'
  | 'CONTEXT_LIMIT_EXCEEDED';

export interface MemoryBudgetSnapshot {
  rssBytes: number;
  heapUsedBytes: number;
  maxRssBytes: number;
  utilizationRatio: number;
  withinBudget: boolean;
}

export class MemoryBudgetError extends Error {
  public readonly code: MemoryGuardErrorCode;
  public readonly snapshot: MemoryBudgetSnapshot;

  constructor(code: MemoryGuardErrorCode, message: string, snapshot: MemoryBudgetSnapshot) {
    super(`[${code}] ${message}`);
    this.name = 'MemoryBudgetError';
    this.code = code;
    this.snapshot = snapshot;
  }
}

export interface MemoryBudgetGuardOptions {
  /** Default hard ceiling: 2 GiB */
  maxRssBytes?: number;
  /** Default single payload ceiling: 512 KiB */
  maxPayloadBytes?: number;
  /** Default total context slice ceiling: 1 MiB */
  maxContextBytes?: number;
  /** Optional injectable reader for deterministic unit tests */
  readMemory?: () => { rss: number; heapUsed: number };
}

export interface ContextSlice {
  label: string;
  content: string | Buffer;
}

export interface ContextBudgetReport {
  totalBytes: number;
  sliceCount: number;
  snapshot: MemoryBudgetSnapshot;
}

const DEFAULT_MAX_RSS_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const DEFAULT_MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KiB
const DEFAULT_MAX_CONTEXT_BYTES = 1024 * 1024; // 1 MiB

function payloadByteLength(payload: string | Buffer): number {
  return typeof payload === 'string' ? Buffer.byteLength(payload, 'utf8') : payload.byteLength;
}

export class MemoryBudgetGuard {
  public readonly maxRssBytes: number;
  public readonly maxPayloadBytes: number;
  public readonly maxContextBytes: number;
  private readonly readMemory: () => { rss: number; heapUsed: number };

  constructor(options: MemoryBudgetGuardOptions = {}) {
    const maxRss = options.maxRssBytes ?? DEFAULT_MAX_RSS_BYTES;
    const maxPayload = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    const maxContext = options.maxContextBytes ?? DEFAULT_MAX_CONTEXT_BYTES;

    if (
      !Number.isFinite(maxRss) ||
      maxRss <= 0 ||
      !Number.isFinite(maxPayload) ||
      maxPayload <= 0 ||
      !Number.isFinite(maxContext) ||
      maxContext <= 0
    ) {
      throw new MemoryBudgetError(
        'INVALID_BUDGET_CONFIG',
        'Memory budget limits must be positive finite numbers.',
        {
          rssBytes: 0,
          heapUsedBytes: 0,
          maxRssBytes: maxRss,
          utilizationRatio: 0,
          withinBudget: false,
        }
      );
    }

    this.maxRssBytes = Math.floor(maxRss);
    this.maxPayloadBytes = Math.floor(maxPayload);
    this.maxContextBytes = Math.floor(maxContext);
    this.readMemory = options.readMemory ?? (() => process.memoryUsage());
  }

  public snapshot(): MemoryBudgetSnapshot {
    const mem = this.readMemory();
    // Non-finite readings must fail closed rather than silently appear safe.
    const rssBytes = Number.isFinite(mem.rss) ? Math.max(0, mem.rss) : Number.POSITIVE_INFINITY;
    const heapUsedBytes = Number.isFinite(mem.heapUsed) ? Math.max(0, mem.heapUsed) : Number.POSITIVE_INFINITY;
    const ratio = Number.isFinite(rssBytes)
      ? Number((rssBytes / this.maxRssBytes).toFixed(4))
      : Number.POSITIVE_INFINITY;
    return {
      rssBytes,
      heapUsedBytes,
      maxRssBytes: this.maxRssBytes,
      utilizationRatio: ratio,
      withinBudget: rssBytes <= this.maxRssBytes,
    };
  }

  public assertWithinBudget(contextLabel = 'operation'): MemoryBudgetSnapshot {
    const snap = this.snapshot();
    if (!snap.withinBudget) {
      throw new MemoryBudgetError(
        'MEMORY_BUDGET_EXCEEDED',
        `Operation "${contextLabel}" blocked: RSS ${snap.rssBytes} bytes exceeds ceiling ${snap.maxRssBytes} bytes.`,
        snap
      );
    }
    return snap;
  }

  public assertPayloadSize(payload: string | Buffer, contextLabel = 'payload'): number {
    const bytes = payloadByteLength(payload);
    const snap = this.assertWithinBudget(contextLabel);
    if (bytes > this.maxPayloadBytes) {
      throw new MemoryBudgetError(
        'PAYLOAD_LIMIT_EXCEEDED',
        `Payload "${contextLabel}" (${bytes} bytes) exceeds limit (${this.maxPayloadBytes} bytes).`,
        snap
      );
    }
    return bytes;
  }

  /**
   * Validates context slices incrementally without concatenating them.
   * Time O(slices), space O(1) beyond the caller-owned slices.
   */
  public assertContextSlices(
    slices: readonly ContextSlice[],
    contextLabel = 'context'
  ): ContextBudgetReport {
    const snap = this.assertWithinBudget(contextLabel);
    let totalBytes = 0;
    for (let index = 0; index < slices.length; index += 1) {
      const slice = slices[index];
      const label = slice.label?.trim() || `${contextLabel}[${index}]`;
      const bytes = payloadByteLength(slice.content);
      if (bytes > this.maxPayloadBytes) {
        throw new MemoryBudgetError(
          'PAYLOAD_LIMIT_EXCEEDED',
          `Context slice "${label}" (${bytes} bytes) exceeds payload limit (${this.maxPayloadBytes} bytes).`,
          snap
        );
      }
      totalBytes += bytes;
      if (totalBytes > this.maxContextBytes) {
        throw new MemoryBudgetError(
          'CONTEXT_LIMIT_EXCEEDED',
          `Context "${contextLabel}" (${totalBytes} bytes) exceeds limit (${this.maxContextBytes} bytes).`,
          snap
        );
      }
    }
    return { totalBytes, sliceCount: slices.length, snapshot: snap };
  }
}
