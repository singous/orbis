export type AutosaveState = "saved" | "dirty" | "saving" | "error" | "conflict";

type AutosaveOptions<T> = {
  delayMs: number;
  manualCommit?: boolean;
  /**
   * Minimum time between two saves. Bursts separated by short pauses coalesce
   * into one save — keeps full-document saves from scaling with keystroke
   * rhythm on long documents.
   */
  minIntervalMs?: number;
  /**
   * Maximum time a draft may stay dirty without a save attempt, even while
   * the user keeps typing — bounds the crash data-loss window.
   */
  maxDelayMs?: number;
  fingerprint: (value: T) => string;
  save: (current: T, saved: T) => Promise<T>;
  onStateChange?: (state: AutosaveState) => void;
  hasPendingWrite?:()=>boolean;
};

function isConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "status" in error && error.status === 409;
}

export class AutosaveCoordinator<T> {
  readonly manualCommit: boolean;
  readonly #delayMs: number;
  readonly #minIntervalMs: number;
  readonly #maxDelayMs: number | null;
  readonly #fingerprint: (value: T) => string;
  readonly #save: (current: T, saved: T) => Promise<T>;
  readonly #hasPendingWrite:()=>boolean;
  #disposed=false;
  readonly #onStateChange?: (state: AutosaveState) => void;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #inFlight: Promise<void> | null = null;
  #external: Promise<void> | null = null;
  #externalQueue: Promise<void> = Promise.resolve();
  #current: T | null = null;
  #saved: T | null = null;
  #currentFingerprint: string | null = null;
  #savedFingerprint: string | null = null;
  #state: AutosaveState = "saved";
  #dirtySince: number | null = null;
  #lastFlushAt = Number.NEGATIVE_INFINITY;

  constructor(options: AutosaveOptions<T>) {
    this.manualCommit = options.manualCommit ?? false;
    this.#delayMs = options.delayMs;
    this.#minIntervalMs = options.minIntervalMs ?? 0;
    this.#maxDelayMs = options.maxDelayMs ?? null;
    this.#fingerprint = options.fingerprint;
    this.#save = options.save;
    this.#onStateChange = options.onStateChange;
    this.#hasPendingWrite=options.hasPendingWrite??(()=>false);
  }

  get state(): AutosaveState {
    return this.#state;
  }

  get current(): T | null {
    return this.#current;
  }

  get saved(): T | null {
    return this.#saved;
  }

  get hasUnsavedChanges(): boolean { return this.#currentFingerprint !== this.#savedFingerprint || this.#hasPendingWrite(); }

  holdConflict(): void {
    this.#clearTimer();
    this.#setState("conflict");
  }

  async settlePendingSave(): Promise<void> {
    if (this.#inFlight) await this.#inFlight;
  }

  /** Add server-read data to both baselines without treating loading as an edit. */
  extend(transform: (value: T) => T): void {
    if (this.#inFlight) throw new Error("Wait for the current save before extending its snapshot");
    if (!this.#saved || !this.#current) return;
    this.#saved = transform(this.#saved);
    this.#current = transform(this.#current);
    this.#savedFingerprint = this.#fingerprint(this.#saved);
    this.#currentFingerprint = this.#fingerprint(this.#current);
    if (this.#state === "error" || this.#state === "conflict") return;
    if (this.#currentFingerprint === this.#savedFingerprint && !this.#hasPendingWrite()) {
      this.#clearTimer(); this.#dirtySince = null; this.#setState("saved");
    } else {
      this.#setState("dirty"); this.#schedule();
    }
  }

  alignCurrentAfterRead(value: T): void {
    this.#current = value;
    this.#currentFingerprint = this.#fingerprint(value);
    // Reading another page is not permission to retry an unresolved save.
    if (this.#state === "error" || this.#state === "conflict") return;
    if (this.#currentFingerprint === this.#savedFingerprint && !this.#hasPendingWrite()) {
      this.#clearTimer(); this.#dirtySince = null; this.#setState("saved");
    } else {
      this.#setState("dirty"); this.#schedule();
    }
  }

  hydrate(value: T): void {
    this.#disposed=false;
    this.#clearTimer();
    this.#current = value;
    this.#saved = value;
    this.#currentFingerprint = this.#savedFingerprint = this.#fingerprint(value);
    this.#dirtySince = this.#hasPendingWrite()?Date.now():null;
    this.#setState(this.#hasPendingWrite()?"dirty":"saved");
    if(this.#hasPendingWrite())this.#schedule();
  }

  change(value: T): void {
    this.#current = value;
    this.#currentFingerprint = this.#fingerprint(value);
    if (this.#saved && this.#currentFingerprint === this.#savedFingerprint && !this.#hasPendingWrite()) {
      this.#clearTimer();
      this.#dirtySince = null;
      this.#setState("saved");
      return;
    }
    this.#dirtySince ??= Date.now();
    this.#setState("dirty");
    this.#schedule();
  }

  async flush(): Promise<void> {
    if (this.#external) await this.#external;
    this.#clearTimer();
    if (this.#inFlight) {
      await this.#inFlight;
    }
    const current = this.#current;
    const saved = this.#saved;
    if (!current || !saved || this.#currentFingerprint === this.#savedFingerprint && !this.#hasPendingWrite()) {
      this.#dirtySince = null;
      this.#setState("saved");
      return;
    }

    this.#lastFlushAt = Date.now();
    this.#dirtySince = null;
    this.#setState("saving");
    const savingFingerprint = this.#currentFingerprint;
    this.#inFlight = this.#save(current, saved)
      .then((nextSaved) => {
        this.#saved = nextSaved;
        this.#savedFingerprint = this.#fingerprint(nextSaved);
        if (this.#current && this.#currentFingerprint !== this.#savedFingerprint) {
          this.#dirtySince ??= Date.now();
          this.#setState("dirty");
          this.#schedule();
        } else {
          if (this.#current && this.#currentFingerprint === savingFingerprint) {
            this.#current = nextSaved;
            this.#currentFingerprint = this.#savedFingerprint;
          }
          this.#setState("saved");
        }
      })
      .catch((error: unknown) => {
        this.#dirtySince ??= Date.now();
        this.#setState(isConflict(error) ? "conflict" : "error");
      })
      .finally(() => {
        this.#inFlight = null;
      });
    await this.#inFlight;
  }

  async retry(): Promise<void> {
    await this.flush();
  }

  /** Serialize an external document mutation while preserving concurrent typing. */
  externalChange<R>(perform: (saved: T) => Promise<{ result: R; transform: (value: T) => T }>): Promise<R> {
    const operation = this.#externalQueue.then(() => this.#performExternalChange(perform));
    this.#externalQueue = operation.then(() => {}, () => {});
    return operation;
  }

  async #performExternalChange<R>(perform: (saved: T) => Promise<{ result: R; transform: (value: T) => T }>): Promise<R> {
    if (this.#external) await this.#external;
    await this.flush();
    if (this.#state !== "saved" || !this.#saved) throw new Error("请先处理正文保存失败或版本冲突，本机草稿仍保留。");
    this.#clearTimer();
    let release!: () => void;
    this.#external = new Promise<void>(resolve => { release = resolve; });
    try {
      const update = await perform(this.#saved);
      this.extend(update.transform);
      return update.result;
    } catch (error) {
      if (isConflict(error)) this.#setState("conflict");
      throw error;
    } finally {
      this.#external = null;
      release();
      if (this.#currentFingerprint !== this.#savedFingerprint && this.state !== "conflict") this.#schedule();
    }
  }

  dispose(flush = false): void {
    this.#disposed=true;
    this.#clearTimer();
    if (flush && !this.manualCommit) {
      void this.flush();
    }
  }

  #schedule(): void {
    this.#clearTimer();
    if(this.#disposed || this.manualCommit)return;
    if (this.#external) return;
    const now = Date.now();
    // Quiet period coalesces keystrokes; the min interval rate-limits
    // back-to-back saves; the max delay caps the crash-loss window.
    const quietAt = now + this.#delayMs;
    const intervalAt = this.#lastFlushAt + this.#minIntervalMs;
    const maxAt =
      this.#maxDelayMs != null && this.#dirtySince != null
        ? this.#dirtySince + this.#maxDelayMs
        : Number.POSITIVE_INFINITY;
    const fireAt = Math.min(Math.max(quietAt, intervalAt), maxAt);
    this.#timer = setTimeout(() => {
      void this.flush();
    }, Math.max(0, fireAt - now));
  }

  #clearTimer(): void {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  #setState(state: AutosaveState): void {
    this.#state = state;
    this.#onStateChange?.(state);
  }
}
