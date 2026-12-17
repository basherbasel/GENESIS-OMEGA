export type MemoryGuardErrorCode =
  | 'MEMORY_BUDGET_EXCEEDED'
  | 'INVALID_BUDGET_CONFIG'
  | 'PAYLOAD_LIMIT_EXCEEDED';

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
  /** Optional injectable reader for deterministic unit tests */
  readMemory?: () => { rss: number; heapUsed: number };
}

const DEFAULT_MAX_RSS_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const DEFAULT_MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KiB

export class MemoryBudgetGuard {
  public readonly maxRssBytes: number;
  public readonly maxPayloadBytes: number;
  private readonly readMemory: () => { rss: number; heapUsed: number };

  constructor(options: MemoryBudgetGuardOptions = {}) {
    const maxRss = options.maxRssBytes ?? DEFAULT_MAX_RSS_BYTES;
    const maxPayload = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;

    if (!Number.isFinite(maxRss) || maxRss <= 0 || !Number.isFinite(maxPayload) || maxPayload <= 0) {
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
    this.readMemory = options.readMemory ?? (() => process.memoryUsage());
  }

  public snapshot(): MemoryBudgetSnapshot {
    const mem = this.readMemory();
    const rssBytes = Math.max(0, mem.rss);
    const heapUsedBytes = Math.max(0, mem.heapUsed);
    const ratio = Number((rssBytes / this.maxRssBytes).toFixed(4));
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
    const bytes = typeof payload === 'string' ? Buffer.byteLength(payload, 'utf8') : payload.byteLength;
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
}
