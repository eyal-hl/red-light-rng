import { isFreshWidgetCommand, parseWidgetCommand, type WidgetCommand } from '../domain/widget-state';

/** Native take-and-clear of the one pending widget request (written by the widget tap). */
export interface WidgetCommandSource {
  takePendingCommand(): Promise<string | null>;
}

const MAX_REMEMBERED_IDS = 32;

/**
 * Consume-once view of widget requests. The native side already clears a request when it is taken;
 * this adds an expiry (a forgotten tap must not arm a ride later), malformed-payload rejection and
 * an in-memory id guard so a re-delivered request can never run twice.
 */
export class WidgetCommandInbox {
  private readonly seen: string[] = [];

  constructor(
    private readonly source: WidgetCommandSource,
    private readonly now: () => number = () => Date.now(),
  ) {}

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
    return command;
  }
}
