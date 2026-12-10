class e {
  #s;
  #i;
  #h;
  #e;
  /** Changes on every start and stop, so a round that was running when we stopped knows it must not schedule another. */
  #t = 0;
  /**
   * @param refresh    does the refresh
   * @param canRefresh asked at the start of every round; a round where it says no is skipped (tab hidden, card being dragged)
   */
  constructor(t, s, i = 15e3) {
    this.#s = t, this.#i = s, this.#h = i;
  }
  start() {
    this.stop(), this.#r(this.#t);
  }
  stop() {
    this.#t++, clearTimeout(this.#e);
  }
  #r(t) {
    this.#e = setTimeout(async () => {
      if (this.#i())
        try {
          await this.#s();
        } catch {
        }
      t === this.#t && this.#r(t);
    }, this.#h);
  }
}
export {
  e as A
};
//# sourceMappingURL=auto-refresh.js.map
