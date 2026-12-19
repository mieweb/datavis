/**
 * Function source — a DataVis ACE source origin whose rows come from a
 * callback rather than a URL, a file or a `window` global. The callback can
 * hand over rows the page already has or fetch them through any client (a
 * Meteor method, GraphQL…), so the data never sits on `window`.
 *
 * Registered with ACE as source type `'function'` (see registerFunctionSource):
 *
 *   new Source({ type: 'function', fetch: () => rows, rowId: 'id' })
 *
 * `fetch` runs when the view first needs data and again on each refresh.
 * With `rowId`, each row's own id becomes its `_rowId`, so selection follows
 * the row (not its position) when a refresh reorders the rows.
 */

import { OrdMap, Source } from 'datavis-ace';

import { buildLocalSourceTypeInfo, normalizeLocalSourceRows } from './wcdatavis-interop';

export type FunctionSourceRow = Record<string, unknown>;

export interface FunctionSourceFieldType {
  field: string;
  type?: string;
  format?: unknown;
  [key: string]: unknown;
}

export type FunctionSourceResult =
  | readonly FunctionSourceRow[]
  | { data: readonly FunctionSourceRow[]; typeInfo?: readonly FunctionSourceFieldType[] };

/** A field name, or a function returning the row's id. Ids must be unique. */
export type FunctionSourceRowId =
  | string
  | ((row: FunctionSourceRow) => string | number | null | undefined);

export interface FunctionSourceSpec {
  type: 'function';
  fetch: () => FunctionSourceResult | Promise<FunctionSourceResult>;
  /** Field types; a result's own `typeInfo` takes precedence. Unlisted fields are guessed. */
  typeInfo?: readonly FunctionSourceFieldType[];
  rowId?: FunctionSourceRowId;
  name?: string;
}

type Cache = { data: FunctionSourceRow[]; typeInfo: InstanceType<typeof OrdMap> };

class FunctionSourceOrigin {
  cache: Cache | null = null;
  private pending: Promise<void> | null = null;
  /** Bumped by clearCachedData, so a fetch that was overtaken doesn't fill the cache. */
  private generation = 0;

  private readonly baseUserTypeInfo: Record<string, unknown> | undefined;

  constructor(
    private readonly spec: FunctionSourceSpec,
    _userTypeInfo?: unknown,
    private readonly source?: { userTypeInfo?: Record<string, unknown> },
  ) {
    this.baseUserTypeInfo = source?.userTypeInfo;
  }

  private rowIdOf(row: FunctionSourceRow): string | undefined {
    const { rowId } = this.spec;
    const id = typeof rowId === 'function' ? rowId(row) : rowId ? row[rowId] : undefined;
    return id == null || id === '' ? undefined : String(id);
  }

  private load(cont: (ok: boolean) => void) {
    if (this.cache) {
      cont(true);
      return;
    }
    if (!this.pending) {
      const generation = this.generation;
      this.pending = Promise.resolve()
        .then(() => this.spec.fetch())
        .then((result) => {
          if (generation !== this.generation) return;
          const rows = Array.isArray(result) ? result : (result as { data: FunctionSourceRow[] }).data;
          const fieldTypes = (!Array.isArray(result) && (result as { typeInfo?: FunctionSourceFieldType[] }).typeInfo)
            || this.spec.typeInfo
            || [];
          // Every field gets a type (the caller's, or one inferred from the
          // values), and values are coerced to it, as for local sources.
          const fieldTypeMap = buildLocalSourceTypeInfo(
            rows as FunctionSourceRow[],
            fieldTypes.map((fti) => ({ field: fti.field, typeInfo: fti as { type?: string } })),
          );
          const ids = rows.map((row) => this.rowIdOf(row));
          const keyed = ids.some((id) => id !== undefined);
          delete fieldTypeMap._rowId;
          const typeInfo = new OrdMap();
          for (const fti of Object.values(fieldTypeMap)) typeInfo.set(fti.field, fti);
          if (keyed) typeInfo.set('_rowId', { field: '_rowId', type: 'string' });
          // The engine guesses a type for every string field unless the user
          // set it. The caller's types and the row ids are kept as given (so
          // ids like "0042" stay strings), which also skips scanning them.
          if (this.source) {
            const declared = fieldTypes
              .filter((fti) => fti.type != null && fieldTypeMap[fti.field])
              .map((fti) => [fti.field, { ...fieldTypeMap[fti.field] }]);
            if (keyed) declared.push(['_rowId', { field: '_rowId', type: 'string' }]);
            this.source.userTypeInfo = { ...this.baseUserTypeInfo, ...Object.fromEntries(declared) };
          }
          // Copies, as the engine decodes values in place. Every row needs
          // the id field once one has it; a row without an id gets one that
          // can't match a caller's.
          const data = normalizeLocalSourceRows(rows as FunctionSourceRow[], fieldTypeMap);
          if (keyed) data.forEach((row, index) => { row._rowId = ids[index] ?? `\u0000row-${index}`; });
          this.cache = { data, typeInfo };
        })
        .finally(() => {
          if (generation === this.generation) this.pending = null;
        });
    }
    this.pending.then(
      // Cleared while fetching (a refresh): wait for the newer fetch instead.
      () => (this.cache ? cont(true) : this.load(cont)),
      (error: unknown) => {
        console.error(`[DataVis // FunctionSource(${this.getName()})] fetch failed:`, error);
        cont(false);
      },
    );
  }

  getData(_params: unknown, cont: (ok: boolean, data?: FunctionSourceRow[]) => void) {
    this.load((ok) => cont(ok, this.cache?.data));
  }

  getTypeInfo(cont: (ok: boolean, typeInfo?: Cache['typeInfo']) => void) {
    this.load((ok) => cont(ok, this.cache?.typeInfo));
  }

  clearCachedData() {
    this.generation += 1;
    this.cache = null;
    this.pending = null;
  }

  getName() {
    return this.spec.name ?? 'function';
  }
}

/**
 * Register the `'function'` source type with the engine (idempotent). Called
 * before creating such a source, rather than on import, so bundlers that
 * drop side-effect-only imports keep it.
 */
export function registerFunctionSource() {
  const { sources } = Source as { sources: Record<string, unknown> };
  if (sources.function !== FunctionSourceOrigin) sources.function = FunctionSourceOrigin;
}
