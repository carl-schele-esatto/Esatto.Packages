// Keeps the board fresh without anyone pressing a button: asks for a refresh every REFRESH_INTERVAL_MS while it is allowed to.
//
// One round at a time: the next round is counted from when the previous one finished, so a slow server is never hit by a pile of
// overlapping requests. A refresh that fails is not this class's business (the caller decides what to tell the user); the loop just
// tries again next round.

/** Often enough that a colleague's change shows up while you are looking at the board, rare enough to cost the server nothing. */
export const REFRESH_INTERVAL_MS = 15_000;

export class AutoRefresh {
  readonly #refresh: () => Promise<void> | void;
  readonly #canRefresh: () => boolean;
  readonly #intervalMs: number;
  #timer?: ReturnType<typeof setTimeout>;
  /** Changes on every start and stop, so a round that was running when we stopped knows it must not schedule another. */
  #generation = 0;

  /**
   * @param refresh    does the refresh
   * @param canRefresh asked at the start of every round; a round where it says no is skipped (tab hidden, card being dragged)
   */
  constructor(refresh: () => Promise<void> | void, canRefresh: () => boolean, intervalMs = REFRESH_INTERVAL_MS) {
    this.#refresh = refresh;
    this.#canRefresh = canRefresh;
    this.#intervalMs = intervalMs;
  }

  start(): void {
    this.stop();
    this.#schedule(this.#generation);
  }

  stop(): void {
    this.#generation++;
    clearTimeout(this.#timer);
  }

  #schedule(generation: number): void {
    this.#timer = setTimeout(async () => {
      if (this.#canRefresh()) {
        try {
          await this.#refresh();
        } catch {
          // the next round tries again
        }
      }
      if (generation === this.#generation) this.#schedule(generation);
    }, this.#intervalMs);
  }
}
