/**
 * Adapts a {@link PerspectiveStore} to the datavis-ace Prefs backend contract.
 *
 * `registerPerspectiveStore(options)` registers a backend type bound to the
 * store and returns the type name to pass to `new Prefs(name, bindings,
 * { backend: { type } })`. (Prefs deep-copies its options, so the store can't
 * travel through them; the registered class captures it instead.)
 *
 * The backend keeps the store's records in memory, presents them to Prefs via
 * the pure rules in perspective-merge.ts, and serialises writes so bursts of
 * autosaves reach the store in order.
 */

import { PREFS_BACKEND_REGISTRY } from 'datavis-ace';
import {
  accessFor,
  applyOperations,
  planDelete,
  planReset,
  planSave,
  planVisibility,
  resolveDefaultId,
  resolvePerspectives,
  type ResolvedPerspective,
  type StoreOperation,
} from './perspective-merge';
import type {
  PerspectiveAccess,
  PerspectiveConfig,
  PerspectiveRecord,
  PerspectiveStoreOptions,
  PerspectiveVisibility,
} from './perspective-store';

type Cont<T> = (value: T) => void;

/** The datavis-ace Perspective fields the backend reads. */
interface AcePerspective {
  id: string;
  name: string;
  config: PerspectiveConfig;
}

/** The slice of a datavis-ace Prefs instance the backend touches. */
interface AcePrefs {
  backend?: unknown;
  perspectives?: Record<string, { name: string; config: PerspectiveConfig } | undefined>;
  currentPerspective?: { id: string } | null;
  setCurrentPerspective?(id: string, cont?: (ok: boolean) => void): void;
}

const registry = PREFS_BACKEND_REGISTRY as { set(type: string, ctor: unknown): void };
let registeredCount = 0;

function cloneConfig(config: PerspectiveConfig): PerspectiveConfig {
  return JSON.parse(JSON.stringify(config ?? {})) as PerspectiveConfig;
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export class PerspectiveStoreBackend {
  private records: PerspectiveRecord[] = [];
  private entries: ResolvedPerspective[] = [];
  /** Session selection when the store doesn't persist the current perspective. */
  private currentId: string | null = null;
  private loaded: Promise<void> | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly gridKey: string,
    private readonly prefs: AcePrefs,
    private readonly options: PerspectiveStoreOptions,
  ) {}

  // ── Store bookkeeping ─────────────────────────

  private canWrite = (record: PerspectiveRecord) => this.options.store.canWrite?.(record) ?? false;

  private canShare = (visibility: Exclude<PerspectiveVisibility, 'private'>) =>
    this.options.store.canShare?.(visibility) ?? false;

  private setRecords(records: PerspectiveRecord[]) {
    this.records = records;
    this.entries = resolvePerspectives(records, this.options.defaults, this.canWrite);
    this.listeners.forEach((listener) => listener());
  }

  private ensureLoaded(): Promise<void> {
    this.loaded ??= this.refresh();
    return this.loaded;
  }

  /** Re-read the store (e.g. after another user shared a perspective). */
  async refresh(): Promise<void> {
    this.setRecords(await this.options.store.list(this.gridKey));
  }

  private entry(id: string): ResolvedPerspective | undefined {
    return this.entries.find((e) => e.id === id);
  }

  /** Run planned operations against the store, one batch at a time. Callers report failures. */
  private run(planned: StoreOperation[]): Promise<void> {
    const job = this.writes.then(async () => {
      const applied: StoreOperation[] = [];
      for (const step of planned) {
        if (step.kind === 'save') {
          const saved = await this.options.store.save(this.gridKey, step.record);
          applied.push({ kind: 'save', record: saved ?? step.record });
        } else {
          await this.options.store.remove(this.gridKey, step.id);
          applied.push(step);
        }
      }
      if (applied.length > 0) this.setRecords(applyOperations(this.records, applied));
    });
    this.writes = job.catch(() => undefined);
    return job;
  }

  private report<T>(operation: string, promise: Promise<T>, cont: Cont<T> | undefined, fallback: T) {
    promise.then(
      (value) => cont?.(value),
      (error) => {
        this.options.onError?.(error, operation);
        cont?.(fallback);
      },
    );
  }

  // ── datavis-ace PrefsBackend contract ─────────

  load(id: string, cont: Cont<PerspectiveConfig | null>): void {
    // Prefs passes the result straight to addPerspective() as the config.
    this.report('load', this.ensureLoaded().then(() => {
      const found = this.entry(id);
      return found ? cloneConfig(found.record.config) : null;
    }), cont, null);
  }

  loadAll(cont: Cont<Record<string, AcePerspective>>): void {
    this.report('loadAll', this.ensureLoaded().then(() =>
      Object.fromEntries(this.entries.map((e) => [
        e.id,
        { id: e.id, name: e.record.name, config: cloneConfig(e.record.config) },
      ])),
    ), cont, {});
  }

  getPerspectives(cont: Cont<string[]>): void {
    this.report('getPerspectives', this.ensureLoaded().then(() => this.entries.map((e) => e.id)), cont, []);
  }

  save(perspective: AcePerspective, cont?: Cont<boolean>): void {
    this.report('save', this.ensureLoaded().then(() => this.run(planSave(
      this.entries,
      { id: perspective.id, name: perspective.name, config: perspective.config },
      { persistFilters: this.options.persistFilters, newId },
    ))).then(() => true), cont, false);
  }

  getCurrent(cont: Cont<string | null>): void {
    this.report('getCurrent', this.ensureLoaded().then(async () => {
      const { store } = this.options;
      const stored = store.getCurrentId ? await store.getCurrentId(this.gridKey) : this.currentId;
      if (stored && this.entry(stored)) return stored;
      return resolveDefaultId(this.entries) ?? this.entries[0]?.id ?? null;
    }), cont, null);
  }

  setCurrent(id: string, cont?: Cont<boolean>): void {
    this.currentId = id;
    const { store } = this.options;
    this.report('setCurrent', (store.setCurrentId?.(this.gridKey, id) ?? Promise.resolve()).then(() => true), cont, false);
  }

  /** Prefs renames by saving the perspective with its new name; this legacy hook is unused. */
  rename(_oldName: string, _newName: string, cont?: Cont<boolean>): void {
    cont?.(false);
  }

  deletePerspective(id: string, cont?: Cont<boolean>): void {
    this.report('delete', this.ensureLoaded().then(async () => {
      const planned = planDelete(this.entries, id);
      if (!planned) return false;
      await this.run(planned);
      return true;
    }), cont, false);
  }

  /**
   * "Reset all preferences": drop the user's copy-on-write overrides and
   * session selection. Private and shared perspectives are kept, since in a
   * shared store they are saved work rather than local preferences.
   */
  reset(cont?: Cont<boolean>): void {
    this.currentId = null;
    this.report('reset', this.ensureLoaded().then(async () => {
      const overrides = this.entries.flatMap((e) => (e.override ? [{ kind: 'remove' as const, id: e.override.id }] : []));
      await this.run(overrides);
      return true;
    }), cont, false);
  }

  // ── NITRO extensions (perspective UI) ─────────

  getAccess(id: string): PerspectiveAccess | null {
    const found = this.entry(id);
    return found ? accessFor(found, this.canShare) : null;
  }

  /** Drop the user's override of a shared perspective and show the shared version again. */
  async resetToDefault(id: string): Promise<boolean> {
    return this.attempt('resetToDefault', async () => {
      await this.ensureLoaded();
      const planned = planReset(this.entries, id);
      if (!planned) return false;
      await this.run(planned);
      this.reloadIntoPrefs(id);
      return true;
    });
  }

  /** Move a perspective to another audience (private / team / everyone). */
  async setVisibility(id: string, visibility: PerspectiveVisibility): Promise<boolean> {
    return this.attempt('setVisibility', async () => {
      await this.ensureLoaded();
      const planned = planVisibility(this.entries, id, visibility, this.canShare);
      if (!planned) return false;
      await this.run(planned);
      return true;
    });
  }

  private async attempt(operation: string, action: () => Promise<boolean>): Promise<boolean> {
    try {
      return await action();
    } catch (error) {
      this.options.onError?.(error, operation);
      return false;
    }
  }

  /** Called after any change to the records (load, save, share, reset). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Replace the Prefs' in-memory copy of a perspective with the store's, reloading it if current. */
  private reloadIntoPrefs(id: string) {
    const found = this.entry(id);
    const live = this.prefs.perspectives?.[id];
    if (!found || !live) return;
    live.name = found.record.name;
    live.config = cloneConfig(found.record.config);
    if (this.prefs.currentPerspective?.id === id) this.prefs.setCurrentPerspective?.(id);
  }
}

/**
 * Register a datavis-ace Prefs backend type backed by `options.store` and
 * return its name. Pass `type` to choose the name (re-registering replaces it).
 */
export function registerPerspectiveStore(options: PerspectiveStoreOptions, type?: string): string {
  registeredCount += 1;
  const backendType = type ?? `perspectiveStore:${registeredCount}`;
  class BoundPerspectiveStoreBackend extends PerspectiveStoreBackend {
    constructor(gridKey: string, prefs: AcePrefs) {
      super(gridKey, prefs, options);
    }
  }
  registry.set(backendType, BoundPerspectiveStoreBackend);
  return backendType;
}

/** The perspective-store backend behind a Prefs instance, or null for other backends. */
export function getPerspectiveStoreBackend(prefs: unknown): PerspectiveStoreBackend | null {
  const backend = (prefs as AcePrefs | null | undefined)?.backend;
  return backend instanceof PerspectiveStoreBackend ? backend : null;
}
