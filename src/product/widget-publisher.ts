import {
  projectWidgetSnapshot,
  widgetSnapshotKey,
  type WidgetProjectionInput,
  type WidgetSnapshot,
} from '../domain/widget-state';

export interface WidgetSink {
  publish(snapshot: WidgetSnapshot): void | Promise<void>;
}

export type WidgetPublisherDeps = {
  /** Reads canonical committed state (never coordinates/traces). Called at publish time. */
  readInput: () => Promise<Omit<WidgetProjectionInput, 'nowMs'>>;
  sink: WidgetSink;
  now?: () => number;
};

/**
 * Publishes the widget projection. Requests are coalesced and serialized, the state is re-read from
 * the canonical store on every run (so a request fired by a headless background task or by the UI
 * always publishes what is committed NOW), and the sink is only written when what the widget shows
 * changed, or when forced by app startup/resume. Failures never propagate to the caller.
 */
export class WidgetPublisher {
  private lastKey: string | null = null;
  private loop: Promise<void> | null = null;
  private dirty = false;
  private forceNext = false;
  private readonly now: () => number;

  constructor(private readonly deps: WidgetPublisherDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** Resolves once a publish that began after this call has finished. Never rejects. */
  publish(options: { force?: boolean } = {}): Promise<void> {
    this.dirty = true;
    if (options.force) {
      this.forceNext = true;
    }
    if (!this.loop) {
      this.loop = this.drain().finally(() => {
        this.loop = null;
      });
    }
    return this.loop;
  }

  private async drain(): Promise<void> {
    while (this.dirty) {
      this.dirty = false;
      const force = this.forceNext;
      this.forceNext = false;
      try {
        await this.publishOnce(force);
      } catch {
        // Advisory display only: forget the key so the next request retries the write.
        this.lastKey = null;
      }
    }
  }

  private async publishOnce(force: boolean): Promise<void> {
    const nowMs = this.now();
    const input = await this.deps.readInput();
    const snapshot = projectWidgetSnapshot({ ...input, nowMs });
    const key = widgetSnapshotKey(snapshot);
    if (!force && key === this.lastKey) {
      return;
    }
    await this.deps.sink.publish(snapshot);
    this.lastKey = key;
  }
}
