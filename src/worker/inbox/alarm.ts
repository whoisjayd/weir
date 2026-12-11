/**
 * A Durable Object has one alarm, shared by the daily cleanup and the live feed's
 * authentication timeout. Every alarm call costs a row written, so the pending time is tracked
 * in memory and storage is only touched when it has to change.
 */
export class AlarmScheduler {
  private pending: number | null | undefined;

  constructor(private readonly storage: DurableObjectStorage) {}

  /** Make sure an alarm fires at or before `at`; a sooner existing alarm is left alone. */
  async ensureBy(at: number): Promise<void> {
    if (this.pending === undefined) this.pending = await this.storage.getAlarm();
    if (this.pending !== null && this.pending <= at) return;
    await this.storage.setAlarm(at);
    this.pending = at;
  }

  /** Called when the alarm handler starts: the alarm that fired is gone. */
  fired(): void {
    this.pending = null;
  }

  /** Replace the alarm with exactly `at`, or remove it when `at` is null. */
  async set(at: number | null): Promise<void> {
    if (this.pending === at) return;
    if (at === null) await this.storage.deleteAlarm();
    else await this.storage.setAlarm(at);
    this.pending = at;
  }
}
