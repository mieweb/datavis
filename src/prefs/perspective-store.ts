/**
 * Perspective store types — the persistence seam for DataVis perspectives.
 *
 * A host implements {@link PerspectiveStore} against its own storage (a
 * server, a database, localStorage) and registers it with
 * `registerPerspectiveStore`, which adapts it to the datavis-ace Prefs
 * backend contract. Records carry sharing metadata so a host can offer
 * system defaults and team/everyone perspectives alongside each user's
 * private ones.
 */

/** Who can see a perspective. */
export type PerspectiveVisibility = 'private' | 'team' | 'everyone';

/** Serialised perspective configuration as produced by the datavis-ace Prefs modules. */
export type PerspectiveConfig = Record<string, unknown>;

/** One stored perspective and its sharing metadata. */
export interface PerspectiveRecord {
  /** Store-unique id. */
  id: string;
  name: string;
  config: PerspectiveConfig;
  visibility: PerspectiveVisibility;
  /** User who owns the record (set by the store; informational to DataVis). */
  ownerId?: string;
  /** Team the record is shared with when `visibility` is `'team'`. */
  teamId?: string;
  /**
   * Opened first for its audience. When several apply, the most specific
   * wins: private, then team, then everyone, then system.
   */
  isDefault?: boolean;
  /** Shipped/system default: users can't rename or delete it, only override it. */
  isSystem?: boolean;
  /**
   * Set on a user's private copy-on-write edit of a shared perspective; holds
   * the id of the shared record it overrides.
   */
  overridesId?: string;
  /** ISO timestamp of the last change (set by the store; used to pick between duplicate overrides). */
  updatedAt?: string;
}

/**
 * Host-implemented persistence. All methods are scoped by `gridKey` (the Prefs
 * name) and act on behalf of the current user; the store decides which records
 * that user can see and enforces permissions server-side.
 */
export interface PerspectiveStore {
  /** Every record the current user can see: their private ones plus shared ones. */
  list(gridKey: string): Promise<PerspectiveRecord[]>;
  /**
   * Create or update a record. May return the stored record (e.g. with a
   * server-assigned id or timestamps); DataVis uses it in place of the input.
   */
  save(gridKey: string, record: PerspectiveRecord): Promise<PerspectiveRecord | void>;
  /** Delete a record by store id. */
  remove(gridKey: string, id: string): Promise<void>;
  /** The user's last-selected perspective id; without it the selection lasts for the session. */
  getCurrentId?(gridKey: string): Promise<string | null>;
  setCurrentId?(gridKey: string, id: string): Promise<void>;
  /**
   * Whether the current user may change a shared (team/everyone/system) record
   * in place, e.g. an admin customising a default. Defaults to `false`, so
   * edits become private copy-on-write overrides.
   */
  canWrite?(record: PerspectiveRecord): boolean;
  /** Whether the current user may share perspectives with this audience. Defaults to `false`. */
  canShare?(visibility: Exclude<PerspectiveVisibility, 'private'>): boolean;
}

/** A shipped default perspective; seeded as an `isSystem` record visible to everyone. */
export interface DefaultPerspective {
  id: string;
  name: string;
  config: PerspectiveConfig;
  isDefault?: boolean;
}

export interface PerspectiveStoreOptions {
  store: PerspectiveStore;
  /**
   * Shipped default perspectives. A store record with the same id replaces the
   * shipped one, which is how admins customise defaults.
   */
  defaults?: DefaultPerspective[];
  /**
   * When `false`, filter values are stripped before every save so they never
   * reach the store (e.g. when filters may contain PHI). Filters still apply
   * for the current session. Defaults to `true`.
   */
  persistFilters?: boolean;
  /** Called when a store operation fails; DataVis otherwise reports the failure to Prefs and carries on. */
  onError?: (error: unknown, operation: string) => void;
}

/** What the current user may do with a perspective, for the perspective UI. */
export interface PerspectiveAccess {
  visibility: PerspectiveVisibility;
  isSystem: boolean;
  isDefault: boolean;
  /** The user has a private copy-on-write edit of this shared perspective. */
  isOverridden: boolean;
  canRename: boolean;
  canDelete: boolean;
  /** "Reset to default" drops the user's override. */
  canReset: boolean;
  /** Audiences the user may move this perspective to (empty when sharing isn't possible). */
  shareableVisibilities: PerspectiveVisibility[];
}
