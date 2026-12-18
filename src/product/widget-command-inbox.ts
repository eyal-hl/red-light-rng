import { isFreshWidgetCommand, parseWidgetCommand, type WidgetCommand } from '../domain/widget-state';

/** Native take-and-clear of the one pending widget request (written by the widget tap). */
export interface WidgetCommandSource {
  takePendingCommand(): Promise<string | null>;
}

const MAX_REMEMBERED_IDS = 32;

/**
 * Attempt-lifecycle reasons (from the runtime's lifecycle observer) that end a START window: any
 * widget START issued before one of these describes a state the user has already moved past, so it
 * must never arm a new ride. Startup reconciliation ('reconciled') and metadata-only changes are
 * deliberately excluded so an ordinary cold-start tap is not rejected by its own launch work.
 */
const START_WINDOW_CLOSING_REASONS = new Set([
  'armed',
  'activated',
  'finished',
  'ended',
  'cancelled',
  'abandoned',
  'acknowledged',
  'deleted',
]);

export function lifecycleReasonClosesStartWindow(reason: string): boolean {
  return START_WINDOW_CLOSING_REASONS.has(reason);
}

/**
 * Consume-once view of widget requests. The native side already clears a request when it is taken;
 * this adds an expiry (a forgotten tap must not arm a ride later), malformed-payload rejection and
 * an in-memory id guard so a re-delivered request can never run twice.
 *
 * Stale STARTs (#87 race rule): a START is only accepted when it was issued AFTER the most recent
 * "start window closing" point this process observed: an attempt lifecycle transition (arm, finish,
 * cancel, ...), the app leaving the foreground, or another START being consumed. A START left pending
 * while the app was already in the foreground (for example a double tap during launch) is therefore
 * discarded once the user has moved on, even if it is still inside the TTL.
 */
export class WidgetCommandInbox {
  private readonly seen: string[] = [];
  private lastClosingMs = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly source: WidgetCommandSource,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Records that a START window closed now (or at `atMs`). Never moves backwards. */
  markTransition(atMs: number = this.now()): void {
    if (Number.isFinite(atMs)) {
      this.lastClosingMs = Math.max(this.lastClosingMs, atMs);
    }
  }

  async take(): Promise<WidgetCommand | null> {
    let raw: string | null;
    try {
      raw = await this.source.takePendingCommand();
    } catch {
      return null;
    }
    const command = parseWidgetCommand(raw);
    if (!command || this.seen.includes(command.id) || !isFreshWidgetCommand(command, this.now())) {
      return null;
    }
    this.seen.push(command.id);
    if (this.seen.length > MAX_REMEMBERED_IDS) {
      this.seen.shift();
    }
    if (command.action === 'start') {
      if (command.issuedAtMs <= this.lastClosingMs) {
        return null;
      }
      // Consuming a START closes the window for any other START issued before now (a second tap
      // that raced this one must not run after it).
      this.markTransition();
    }
    return command;
  }
}
