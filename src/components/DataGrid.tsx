/**
 * DataGrid — Top-level React component replacing the jQuery Grid class.
 *
 * Composes: TitleBar, Toolbar, ControlPanel placeholder, OperationsPalette,
 * loading overlay, and content area.
 */

import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  useImperativeHandle,
  useRef,
  useState,
  useCallback,
  useMemo,
  useEffect,
} from 'react';

import { useDataVisEvent } from '../adapters/event-bridge';
import { useView, useSource, type ViewData, type ViewInstance } from '../adapters/use-data';
import { usePrefs, type PrefsInstance } from '../adapters/use-prefs';
import {
  buildGroupSpec,
  getGroupFunctionLabel,
  filterGroupFunctionsForType,
  needsGroupFunction,
} from '../adapters/group-adapter';
import { toLegacyAggregateSpec } from '../adapters/wcdatavis-interop';
import { ASSISTANT_SPEC_CHANGE_EVENT, ASSISTANT_GLOBAL_SEARCH_EVENT, registerAssistantEvents } from '../assistant/grid-tools';
import { useTranslation } from 'react-i18next';
import { LocaleProvider } from '../i18n';
import { PinnedPerspectivePersistenceProvider } from './toolbars/PinnedPerspectivePills';
import { COLUMN_DRAG_MIME } from './controls/column-drag';
import { TitleBar } from './TitleBar';
import { MinimalMenu } from './MinimalMenu';
import { rowsToCsv, downloadCsv, copyToClipboard, buildCsvFilename } from './export-utils';
import { GridToolbar } from './GridToolbar';
import { ControlPanel } from './controls/ControlPanel';
import { type ControlFieldItem } from './controls/ControlSection';
import { type AggregateEntry, type AggregateFunction } from './controls/AggregateSection';
import { isAggregateEntryCommitted } from './controls/aggregate-utils';
import { type ColumnFilterConfig, type FieldFilterSpec, type FilterSpec } from './filters/types';
import { FilterContext, columnToFilterConfig, type FilterContextValue } from './filters/FilterContext';
import { getStableRowId } from './table/row-identity';
import type { TableColumn, TableRow, MultiSortSpec, RowData, RowScroller, SortDirection, SelectionState } from './table/types';
import { sameRowSet } from './table/useRowSelection';
import { updateScrollMargins } from './table/useGridNavigation';
import { clampColumnWidth, measureColumnWidth } from './table/column-autosize';
import {
  mergeColumnState,
  sortRowsWithColumnCompare,
  type ColumnStateEntry,
  type DataGridHandle,
  type ScrollAlign,
} from './grid-api';
import { SortContext, type SortContextValue } from './table/SortContext';
import { ColumnConfigContext, type ColumnConfigContextValue } from './table/ColumnConfigContext';
import { OperationsPalette, type Operation } from './OperationsPalette';
import { DetailSlider } from './DetailSlider';
import { LoadingOverlay } from './LoadingOverlay';
import { ColumnConfigDialog, type ColumnConfig } from './dialogs/ColumnConfigDialog';
import type { TemplateData } from './dialogs/TemplateEditorDialog';
import { GridTableOptionsDialog, type DisplayFormatConfig } from './dialogs/GridTableOptionsDialog';
import { GroupFunctionDialog } from './dialogs/GroupFunctionDialog';
import type { GroupFunction as GroupFunctionDef } from './dialogs/GroupFunctionDialog';
import { PerspectiveManagerDialog } from './dialogs/PerspectiveManagerDialog';
import type { TableRendererProps } from './table/TableRenderer';
import type { DateFormatPreset } from './table/format-cell';
import {
  createSearchTextIndex,
  filterPlainViewData,
} from './global-search/search-utils';

const DEFAULT_ROW_BATCH_SIZE = 100;

// Stable default for omitted array props; a fresh `[]` per render re-fires effects keyed on them.
const EMPTY_ARRAY: never[] = [];

function limitPlainViewData(viewData: ViewData | null, visibleRowCount: number): ViewData | null {
  if (!viewData?.isPlain || !Array.isArray(viewData.data)) {
    return viewData;
  }

  const limitedData = viewData.data.slice(0, visibleRowCount);
  if (limitedData.length === viewData.data.length) {
    return viewData;
  }

  const limitedRowIds = new Set(
    limitedData
      .map((row) => (row as Record<string, unknown>)?._rowId)
      .filter((rowId): rowId is string => typeof rowId === 'string'),
  );

  const limitedDataByRowId = viewData.dataByRowId
    ? Object.fromEntries(
        Object.entries(viewData.dataByRowId).filter(([rowId]) => limitedRowIds.has(rowId)),
      )
    : undefined;

  return {
    ...viewData,
    data: limitedData,
    ...(limitedDataByRowId ? { dataByRowId: limitedDataByRowId } : {}),
  };
}

interface LegacyGroupFieldSpec {
  field?: unknown;
  fun?: unknown;
}

interface LegacyGroupSpec {
  fieldNames?: LegacyGroupFieldSpec[];
}

interface LegacyAggregateItem {
  fn?: unknown;
  fun?: unknown;
  fields?: unknown;
}

interface LegacyAggregateSpec {
  group?: LegacyAggregateItem[];
  pivot?: LegacyAggregateItem[];
  cell?: LegacyAggregateItem[];
  all?: LegacyAggregateItem[];
}

function parseGroupSpec(spec: unknown): Array<{ field: string; fun?: string }> {
  if (!spec || typeof spec !== 'object') {
    return [];
  }

  const fieldNames = (spec as LegacyGroupSpec).fieldNames;
  if (!Array.isArray(fieldNames)) {
    return [];
  }

  return fieldNames.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || typeof entry.field !== 'string') {
      return [];
    }

    const parsed: { field: string; fun?: string } = { field: entry.field };
    if (typeof entry.fun === 'string' && entry.fun.length > 0) {
      parsed.fun = entry.fun;
    }
    return [parsed];
  });
}

/**
 * Reconstruct control-panel aggregate entries from the view's committed legacy
 * aggregate spec (used when syncing state from the view).
 */
function parseAggregateEntries(spec: unknown): AggregateEntry[] {
  if (!spec || typeof spec !== 'object') {
    return [];
  }

  const aggregateSpec = spec as LegacyAggregateSpec;
  const channel = [aggregateSpec.group, aggregateSpec.pivot, aggregateSpec.cell, aggregateSpec.all]
    .find((entries) => Array.isArray(entries) && entries.length > 0);

  if (!Array.isArray(channel)) {
    return [];
  }

  return channel.flatMap((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      return [];
    }

    const fn = typeof entry.fn === 'string'
      ? entry.fn
      : typeof entry.fun === 'string'
        ? entry.fun
        : null;

    if (!fn) {
      return [];
    }

    const fields = Array.isArray(entry.fields)
      ? entry.fields.filter((field): field is string => typeof field === 'string')
      : [];

    return [{
      id: `agg-loaded-${index}-${fn}`,
      functionName: fn,
      fields,
      visible: true,
    } satisfies AggregateEntry];
  });
}

/**
 * Reconstruct the React MultiSortSpec from the view's committed legacy sort
 * spec (`{ vertical: [{ field, dir }] }` — dir is 'ASC'/'DESC'; a single
 * object is also accepted). Used when syncing external spec changes.
 */
function parseLegacySortSpec(spec: unknown): MultiSortSpec {
  if (!spec || typeof spec !== 'object') return [];
  const vertical = (spec as { vertical?: unknown }).vertical;
  const entries = Array.isArray(vertical) ? vertical : vertical ? [vertical] : [];
  return entries.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const { field, dir } = entry as { field?: unknown; dir?: unknown };
    if (typeof field !== 'string') return [];
    const direction: SortDirection = typeof dir === 'string' && dir.toLowerCase() === 'desc' ? 'desc' : 'asc';
    return [{ field, direction }];
  });
}

function parseFilterSpec(spec: unknown): FilterSpec {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return {};
  }

  const result: FilterSpec = {};
  for (const [field, value] of Object.entries(spec as Record<string, unknown>)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[field] = value as FilterSpec[string];
    }
  }

  return result;
}

// ───────────────────────────────────────────────────────────
// Types
// ───────────────────────────────────────────────────────────

/** Grid table definition — mirrors Grid~Defn.table */
export interface GridTableDef {
  id?: string;
  columns?: unknown[];
  features?: Record<string, boolean>;
  limit?: { autoShowMore?: boolean; limit?: number };
  rowMode?: 'wrapped' | 'clipped';
  groupMode?: 'summary' | 'detail';
  whenGroup?: {
    showTotalRow?: boolean;
    showExpandedGroups?: boolean;
    pinRowvals?: boolean;
  };
  whenPivot?: {
    showTotalCol?: boolean;
    hideBottomValueAggResults?: boolean;
  };
  [key: string]: unknown;
}

/** Grid header display mode. See `DataGridProps.mode`. */
export type GridMode = 'default' | 'full' | 'minimal';

export interface DataGridProps {
  /** ComputedView instance from wcdatavis core */
  view: ViewInstance;
  /** Whether the grid requests data when mounted. */
  autoFetch?: boolean;
  /** Optional Prefs instance for perspective management */
  prefs?: PrefsInstance;
  /**
   * Whether pinned-perspective names may persist to localStorage. Set to `false`
   * on untrusted/public devices so pins stay in memory for the session only
   * (mirrors a `temporary` Prefs backend). Defaults to `true`.
   */
  persistPinnedPerspectives?: boolean;
  /** Grid table definition */
  tableDef?: GridTableDef;
  /** Grid title */
  title?: string;
  /** Help text shown as tooltip */
  helpText?: string;
  /** Whether to show the toolbar */
  showToolbar?: boolean;
  /** Whether to show controls (filter/group/pivot/aggregate) initially */
  showControls?: boolean;
  /**
   * Display mode for the grid header:
   * - `'default'` (new default): title bar with a smaller title, no seeded count
   *   footer, and the minimal-mode hamburger menu replacing the inline
   *   perspective/refresh/gear buttons.
   * - `'full'`: the classic title bar with row count and inline perspective and
   *   action buttons.
   * - `'minimal'`: no title bar — a floating hamburger menu overlays the table.
   */
  mode?: GridMode;
  /**
   * @deprecated Use `mode="minimal"` instead. Kept for backward compatibility;
   * when `true` it forces `mode="minimal"`.
   */
  minimalMode?: boolean;
  /** Grid height (CSS value) */
  height?: string;
  /** Operations for the operations palette */
  operations?: Operation[];
  /** Callback when grid visibility is toggled */
  onToggle?: (visible: boolean) => void;
  /** Custom className */
  className?: string;
  /** Children rendered in the content area (e.g. table renderer) */
  children?: React.ReactNode;
  /** When provided, each plain-mode row gets a disclosure toggle that expands
      a full-width detail row rendered by this callback. Forwarded to the
      child table renderer (a renderer's own prop takes precedence). */
  renderDetailRow?: TableRendererProps['renderDetailRow'];
  /** Expand (true) or collapse (false) all detail rows. Changing the value
      overrides individual toggles; leave undefined for per-row control only. */
  detailRowsExpanded?: boolean;
  /** Custom actions rendered in the title bar, right-aligned before the
      built-in controls (hidden in `mode="minimal"`, which has no title bar). */
  titleActions?: React.ReactNode;
  /** BCP-47 locale for number/date formatting (e.g. 'en-US'). Defaults to browser locale. */
  locale?: string;
  /** Enable debug button */
  debug?: boolean;
  /** Preserve a child renderer's explicitly supplied viewData prop instead of replacing it with useView output. */
  preserveChildViewData?: boolean;
  /** Column filter configurations for the filter bar */
  filterColumns?: ColumnFilterConfig[];
  /** All table columns — used to derive filter configs when filter icon is clicked */
  allColumns?: TableColumn[];
  /** Available fields for group/pivot controls */
  controlFields?: { field: string; displayName: string; disabled?: boolean; type?: string }[];
  /** Available fields for aggregate controls */
  aggregateFields?: { field: string; displayName: string }[];
  /** Available aggregate functions */
  aggregateFunctions?: AggregateFunction[];
  /** Column configs for the Column Configuration dialog */
  columnConfigs?: ColumnConfig[];
  /** Callback when column configuration is saved */
  onColumnConfigSave?: (columns: ColumnConfig[], clearRenderCache: string[]) => void;
  /** Template data for the Template Editor dialog */
  templates?: TemplateData;
  /** Callback when templates are saved */
  onTemplateSave?: (templates: TemplateData) => void;
  /** Display format config for the Grid Table Options dialog */
  displayFormat?: DisplayFormatConfig;
  /** Callback when display format is saved */
  onDisplayFormatSave?: (displayFormat: DisplayFormatConfig) => void;
  /** Group function definitions for the Group Function dialog */
  groupFunctionDefs?: GroupFunctionDef[];
  /** Callback when a group function is selected */
  onGroupFunctionSelect?: (fieldName: string, functionName: string | null) => void;
  /** Sort applied on mount when the view has none (e.g. newest first). */
  defaultSort?: MultiSortSpec;
  /** Called when the sort changes, whether by the user, a perspective or the `ref` handle. */
  onSortChange?: (sort: MultiSortSpec) => void;
  /**
   * Called with the selected rows' data whenever the selection changes,
   * including `clearSelection()` / `selectRows()` through the `ref` handle.
   */
  onSelectedRowsChange?: (rows: RowData[]) => void;
  /** Called when column order, width, visibility or pinning changes (debounce it before persisting). */
  onColumnStateChange?: (state: ColumnStateEntry[]) => void;
}

/** Same sort keys and directions in the same priority order. */
function sameSort(a: MultiSortSpec, b: MultiSortSpec): boolean {
  return a.length === b.length && a.every((s, i) => s.field === b[i].field && s.direction === b[i].direction);
}

function toLegacySortSpec(sort: MultiSortSpec) {
  return sort.length === 0
    ? null
    : { vertical: sort.map((s) => ({ field: s.field, dir: s.direction.toUpperCase() })) };
}

const VIRTUAL_SCROLL_ALIGN: Record<ScrollAlign, Parameters<RowScroller>[1]> = {
  top: 'start',
  center: 'center',
  bottom: 'end',
  nearest: 'auto',
};

const SCROLL_BLOCK: Record<ScrollAlign, ScrollLogicalPosition> = {
  top: 'start',
  center: 'center',
  bottom: 'end',
  nearest: 'nearest',
};

interface PerspectiveDialogHostProps {
  prefs: PrefsInstance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function PerspectiveDialogHost({ prefs, open, onOpenChange }: PerspectiveDialogHostProps) {
  const {
    perspectives,
    currentPerspectiveId,
    selectPerspective,
    addPerspective,
    renamePerspective,
    deletePerspective,
    resetToDefault,
  } = usePrefs(prefs);

  const currentPerspective = useMemo(
    () => perspectives.find((p) => p.id === currentPerspectiveId),
    [perspectives, currentPerspectiveId],
  );

  return (
    <PerspectiveManagerDialog
      open={open}
      onOpenChange={onOpenChange}
      currentPerspective={currentPerspective}
      perspectives={perspectives}
      onSwitch={selectPerspective}
      onCreate={addPerspective}
      onRename={renamePerspective}
      onDelete={deletePerspective}
      onResetToDefault={resetToDefault}
    />
  );
}

// ───────────────────────────────────────────────────────────
// Component
// ───────────────────────────────────────────────────────────

/**
 * DataGrid — the grid shell. Pass a `ref` to drive it from page code
 * ({@link DataGridHandle}: selection, sort, column state, scrolling, refresh).
 */
export const DataGrid = forwardRef<DataGridHandle, DataGridProps>(function DataGrid({
  view,
  autoFetch = true,
  prefs,
  persistPinnedPerspectives = true,
  tableDef,
  title = '',
  helpText,
  showToolbar = true,
  showControls: initialShowControls = false,
  mode = 'default',
  minimalMode = false,
  height,
  operations = EMPTY_ARRAY,
  onToggle,
  className = '',
  children,
  renderDetailRow,
  detailRowsExpanded,
  titleActions,
  locale,
  debug: _debug = false,
  preserveChildViewData = false,
  filterColumns = EMPTY_ARRAY,
  allColumns = EMPTY_ARRAY,
  controlFields = EMPTY_ARRAY,
  aggregateFields = EMPTY_ARRAY,
  aggregateFunctions = EMPTY_ARRAY,
  columnConfigs: columnConfigsProp,
  onColumnConfigSave,
  templates: _templates = {},
  onTemplateSave: _onTemplateSave,
  displayFormat,
  onDisplayFormatSave,
  groupFunctionDefs = EMPTY_ARRAY,
  onGroupFunctionSelect,
  defaultSort,
  onSortChange,
  onSelectedRowsChange,
  onColumnStateChange,
}: DataGridProps, ref) {
  // ── i18n via react-i18next ─
  const { t } = useTranslation();
  // `minimalMode` is a deprecated alias for `mode="minimal"`.
  const gridMode: GridMode = minimalMode ? 'minimal' : mode;
  const [internalTableDef] = useState<GridTableDef>(() => ({
    rowMode: 'wrapped',
    limit: { autoShowMore: true, limit: DEFAULT_ROW_BATCH_SIZE },
    groupMode: 'detail',
    whenGroup: { showTotalRow: true, showExpandedGroups: true, pinRowvals: false },
    whenPivot: { showTotalCol: true, hideBottomValueAggResults: false },
  }));
  const effectiveTableDef = tableDef ?? internalTableDef;

  // ── Adapter hooks ──────────────────────────────
  const viewState = useView(view, autoFetch);
  const sourceState = useSource(view.source);

  // ── Local UI state ─────────────────────────────
  // Default mode is the compact/clean view: controls start hidden regardless
  // of the `showControls` prop (the user opens them from the hamburger menu).
  const controlsInitiallyVisible = gridMode === 'default' ? false : initialShowControls;
  const [collapsed, setCollapsed] = useState(false);
  const controlsVisibleRef = useRef(controlsInitiallyVisible);
  const [controlsOpen, setControlsOpen] = useState(controlsInitiallyVisible);
  const controlsWrapperRef = useRef<HTMLDivElement>(null);
  const controlsOpenedForColumnDragRef = useRef(false);
  const gridTableRef = useRef<HTMLDivElement>(null);
  const setControlsVisible = useCallback((
    value: boolean | ((prev: boolean) => boolean),
    syncTitleBar = true,
  ) => {
    const next = typeof value === 'function' ? value(controlsVisibleRef.current) : value;
    if (next === controlsVisibleRef.current) return;
    controlsVisibleRef.current = next;
    controlsWrapperRef.current?.classList.toggle('hidden', !next);
    if (syncTitleBar) setControlsOpen(next);
  }, []);

  // ── Dynamic filter columns ─────────────────────
  const [dynamicFilterColumns, setDynamicFilterColumns] = useState<ColumnFilterConfig[]>([]);
  const [initialFilterSpec, setInitialFilterSpec] = useState<FilterSpec>({});
  /** Latest combined filter spec (drives header filter dropdowns) */
  const [currentFilterSpec, setCurrentFilterSpec] = useState<FilterSpec>({});
  /** Static filter fields the user has hidden via the header icon */
  const [hiddenStaticFilters, setHiddenStaticFilters] = useState<Set<string>>(new Set());

  /** Merged filter columns: static (minus hidden) + dynamic (added via header icons) */
  const mergedFilterColumns = useMemo(() => {
    const visibleStatic = filterColumns.filter((c) => !hiddenStaticFilters.has(c.field));
    const staticFields = new Set(visibleStatic.map((c) => c.field));
    const newDynamic = dynamicFilterColumns.filter((c) => !staticFields.has(c.field));
    return [...visibleStatic, ...newDynamic];
  }, [filterColumns, dynamicFilterColumns, hiddenStaticFilters]);

  /** Set of field names that currently have a filter widget */
  const activeFilterFields = useMemo(
    () => new Set(mergedFilterColumns.map((c) => c.field)),
    [mergedFilterColumns],
  );

  const addFilterColumn = useCallback(
    (field: string) => {
      // If it's a hidden static filter, just un-hide it
      if (hiddenStaticFilters.has(field)) {
        setHiddenStaticFilters((prev) => {
          const next = new Set(prev);
          next.delete(field);
          return next;
        });
        return;
      }

      // Already in the filter bar — nothing to do
      if (activeFilterFields.has(field)) return;

      // Derive config from allColumns metadata, or fall back to string filter
      const col = allColumns.find((c) => c.field === field);
      const config: ColumnFilterConfig = col
        ? columnToFilterConfig(col)
        : { field, displayName: field, filterType: 'string', widget: 'textbox', visible: true };

      setDynamicFilterColumns((prev) => [...prev, config]);
    },
    [activeFilterFields, hiddenStaticFilters, allColumns],
  );

  const removeFilterColumn = useCallback(
    (field: string) => {
      // Check if it's a static filter
      if (filterColumns.some((c) => c.field === field)) {
        setHiddenStaticFilters((prev) => new Set(prev).add(field));
      }
      // Also remove from dynamic list (in case it was added dynamically)
      setDynamicFilterColumns((prev) => prev.filter((c) => c.field !== field));
    },
    [filterColumns],
  );

  /** Set one field's filter spec in place (header funnel dropdown) */
  const setFieldFilter = useCallback(
    (field: string, fieldSpec: FieldFilterSpec | null) => {
      const next = { ...currentFilterSpec };
      if (fieldSpec) next[field] = fieldSpec;
      else delete next[field];
      setCurrentFilterSpec(next);
      // Sync the filter bar widgets with the new spec
      setInitialFilterSpec(next);
      if (Object.keys(next).length === 0) {
        viewState.clearFilter();
      } else {
        viewState.setFilter(next);
      }
      // Ensure the field has a widget in the filter bar (without opening controls)
      addFilterColumn(field);
    },
    [currentFilterSpec, viewState, addFilterColumn],
  );

  /** Unique values for a field's header value-checklist dropdown.
      Accumulated grow-only (like FilterBar) so filtering the data down
      doesn't remove previously-seen values from the checklist. */
  const accumulatedFilterOptionsRef = useRef<Record<string, Set<string>>>({});
  const getFilterOptions = useCallback(
    (field: string): string[] => {
      const col = mergedFilterColumns.find((c) => c.field === field);
      if (col?.options?.length) return col.options;
      const accumulated = accumulatedFilterOptionsRef.current;
      if (!accumulated[field]) accumulated[field] = new Set();
      const seen = accumulated[field];
      for (const row of (viewState.data?.data ?? []) as Record<string, unknown>[]) {
        const val = row?.[field];
        // Blank values surface as an "(empty)" checklist entry ('' matches via $in)
        seen.add(val == null || val === '' ? '' : String(val));
      }
      return Array.from(seen).sort();
    },
    [mergedFilterColumns, viewState.data],
  );

  /** Filter config for a field — existing bar config or derived from column metadata */
  const getFilterConfig = useCallback(
    (field: string): ColumnFilterConfig => {
      const existing = mergedFilterColumns.find((c) => c.field === field);
      if (existing) return existing;
      const col = allColumns.find((c) => c.field === field);
      return col
        ? columnToFilterConfig(col)
        : { field, displayName: field, filterType: 'string', widget: 'dropdown', visible: true };
    },
    [mergedFilterColumns, allColumns],
  );

  /** Open the full filter configuration (controls panel) for a field */
  const openFilterControls = useCallback(
    (field: string) => {
      addFilterColumn(field);
      setControlsVisible(true);
    },
    [addFilterColumn, setControlsVisible],
  );

  /** Context value for table header filter icons */
  const filterContextValue = useMemo<FilterContextValue>(
    () => ({
      addFilterColumn,
      removeFilterColumn,
      activeFilterFields,
      filterSpec: currentFilterSpec,
      setFieldFilter,
      getFilterOptions,
      getFilterConfig,
      openFilterControls,
    }),
    [addFilterColumn, removeFilterColumn, activeFilterFields, currentFilterSpec, setFieldFilter, getFilterOptions, getFilterConfig, openFilterControls],
  );
  const [sliderOpen, setSliderOpen] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [sliderHeader, _setSliderHeader] = useState('');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [sliderContent, _setSliderContent] = useState<React.ReactNode>(null);
  const [rowMode, setRowMode] = useState<'wrapped' | 'clipped'>(
    effectiveTableDef.rowMode ?? 'wrapped',
  );
  const rowBatchSize = effectiveTableDef.limit?.limit ?? DEFAULT_ROW_BATCH_SIZE;
  const [autoShowMore, setAutoShowMore] = useState(
    effectiveTableDef.limit?.autoShowMore ?? true,
  );
  const [visibleRowCount, setVisibleRowCount] = useState(rowBatchSize);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [dateFormats, setDateFormats] = useState<Record<string, DateFormatPreset>>({});
  const clearGlobalSearch = useCallback(() => {
    setGlobalSearchQuery('');
  }, []);

  // ── Control panel state ────────────────────────
  const [groupFields, setGroupFields] = useState<ControlFieldItem[]>([]);
  const [pivotFields, setPivotFields] = useState<ControlFieldItem[]>([]);
  const [aggregateEntries, setAggregateEntries] = useState<AggregateEntry[]>([]);
  /** When true, pivot fields were set without group — group was set implicitly */
  const [syntheticPivot, setSyntheticPivot] = useState(false);

  // ── Sort state ─────────────────────────────────
  const [sorts, setSortsState] = useState<MultiSortSpec>([]);
  /** Update the sort indicators, keeping the same array when nothing changed. */
  const setSorts = useCallback((next: MultiSortSpec) => {
    setSortsState((prev) => (sameSort(prev, next) ? prev : next));
  }, []);

  // ── Column config state (auto-derived from allColumns when prop is empty) ──
  const [hiddenFields, setHiddenFields] = useState<Set<string>>(new Set());
  /** Persisted column configs after user saves via the dialog (preserves reorder, renames, etc.) */
  const [savedColumnConfigs, setSavedColumnConfigs] = useState<ColumnConfig[] | null>(null);

  // Derive effective column configs: saved state > explicit prop > auto-derived from allColumns
  const columnConfigs = useMemo<ColumnConfig[]>(() => {
    const base = savedColumnConfigs
      ?? (columnConfigsProp && columnConfigsProp.length > 0
        ? columnConfigsProp
        : allColumns.map((c) => ({
            field: c.field,
            displayText: c.header ?? c.field,
            isPinned: c.pinned ?? false,
            isHidden: c.visible === false,
            allowHtml: c.allowHtml ?? false,
            allowFormatting: true,
            canHide: true,
          })));
    // Apply runtime hidden overrides
    return base.map((c) => ({
      ...c,
      isHidden: hiddenFields.has(c.field) ? true : c.isHidden,
    }));
  }, [savedColumnConfigs, columnConfigsProp, allColumns, hiddenFields]);

  const setColumnHidden = useCallback((field: string, hidden: boolean) => {
    setHiddenFields((prev) => {
      const next = new Set(prev);
      if (hidden) next.add(field); else next.delete(field);
      return next;
    });
  }, []);

  /** Ordered list of visible field names derived from column configs */
  const columnOrder = useMemo(
    () => columnConfigs.filter((c) => !c.isHidden).map((c) => c.field),
    [columnConfigs],
  );

  /** Update column order (e.g. from table drag-reorder) — reorders savedColumnConfigs to match */
  const setColumnOrder = useCallback((fields: string[]) => {
    // Build a priority map from the new order
    const orderIndex = new Map(fields.map((f, i) => [f, i]));
    setSavedColumnConfigs((prev) => {
      const base = prev ?? columnConfigs;
      // Separate visible (ordered) from hidden (appended at end)
      const visible = base.filter((c) => orderIndex.has(c.field));
      const rest = base.filter((c) => !orderIndex.has(c.field));
      visible.sort((a, b) => (orderIndex.get(a.field) ?? 0) - (orderIndex.get(b.field) ?? 0));
      return [...visible, ...rest];
    });
  }, [columnConfigs]);

  /** Set of pinned field names derived from column configs */
  const pinnedFields = useMemo(
    () => new Set(columnConfigs.filter((c) => c.isPinned).map((c) => c.field)),
    [columnConfigs],
  );

  /** Toggle a column's pinned state and reorder so pinned columns come first */
  const setColumnPinned = useCallback((field: string, pinned: boolean) => {
    setSavedColumnConfigs((prev) => {
      const base = (prev ?? columnConfigs).map((c) =>
        c.field === field ? { ...c, isPinned: pinned } : { ...c },
      );
      // Re-sort: pinned first, preserving relative order within each group
      const pinnedCols = base.filter((c) => c.isPinned);
      const unpinnedCols = base.filter((c) => !c.isPinned);
      return [...pinnedCols, ...unpinnedCols];
    });
  }, [columnConfigs]);

  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const setColumnWidth = useCallback((field: string, width: number) => {
    setColumnWidths((prev) => (prev[field] === width ? prev : { ...prev, [field]: width }));
  }, []);

  /** Effective hidden fields (config + runtime), authoritative for configured columns. */
  const effectiveHiddenFields = useMemo(
    () => new Set(columnConfigs.filter((c) => c.isHidden).map((c) => c.field)),
    [columnConfigs],
  );
  const configuredFields = useMemo(() => new Set(columnConfigs.map((c) => c.field)), [columnConfigs]);

  const columnConfigContextValue = useMemo<ColumnConfigContextValue>(
    () => ({
      hiddenFields: effectiveHiddenFields,
      setColumnHidden,
      columnOrder,
      setColumnOrder,
      pinnedFields,
      setColumnPinned,
      configuredFields,
      columnWidths,
      setColumnWidth,
    }),
    [effectiveHiddenFields, setColumnHidden, columnOrder, setColumnOrder, pinnedFields, setColumnPinned, configuredFields, columnWidths, setColumnWidth],
  );

  // ── Column state (host-facing) ─────────────────
  const columnState = useMemo<ColumnStateEntry[]>(
    () => columnConfigs.map((c) => ({
      field: c.field,
      hidden: c.isHidden,
      pinned: c.isPinned,
      ...(columnWidths[c.field] !== undefined ? { width: columnWidths[c.field] } : {}),
    })),
    [columnConfigs, columnWidths],
  );

  /** Make the column configs match `next` (order, hidden, pinned, widths). */
  const commitColumnState = useCallback((next: ColumnStateEntry[]) => {
    const byField = new Map(columnConfigs.map((c) => [c.field, c]));
    setSavedColumnConfigs(next.flatMap((entry) => {
      const config = byField.get(entry.field);
      return config ? [{ ...config, isHidden: entry.hidden, isPinned: entry.pinned }] : [];
    }));
    setHiddenFields(new Set(next.filter((e) => e.hidden).map((e) => e.field)));
    setColumnWidths((prev) => {
      const widths = { ...prev };
      for (const entry of next) if (entry.width !== undefined) widths[entry.field] = entry.width;
      return widths;
    });
  }, [columnConfigs]);

  const columnStateKey = JSON.stringify(columnState);
  const reportedColumnStateRef = useRef(columnStateKey);
  useEffect(() => {
    if (reportedColumnStateRef.current === columnStateKey) return;
    reportedColumnStateRef.current = columnStateKey;
    onColumnStateChange?.(JSON.parse(columnStateKey) as ColumnStateEntry[]);
  }, [columnStateKey, onColumnStateChange]);

  // ── Dialog state ───────────────────────────────
  const [colConfigOpen, setColConfigOpen] = useState(false);
  const [tableOptsOpen, setTableOptsOpen] = useState(false);

  // ── User multi-row selection preference ───────────
  // Only offered (via the table options dialog) when the embedding code
  // hasn't set features.rowSelection on the table renderer itself.
  const [userRowSelection, setUserRowSelection] = useState(false);
  const rowSelectionSetByCode = useMemo(() => {
    let set = false;
    Children.forEach(children, (child) => {
      if (
        isValidElement(child) &&
        (child.props as Partial<TableRendererProps>).features?.rowSelection !== undefined
      ) {
        set = true;
      }
    });
    return set;
  }, [children]);
  const virtualizeSetting = useMemo<boolean | 'auto'>(() => {
    let setting: boolean | 'auto' = 'auto';
    Children.forEach(children, (child) => {
      const value = isValidElement(child)
        ? (child.props as Partial<TableRendererProps>).features?.virtualize
        : undefined;
      if (value !== undefined) setting = value;
    });
    return setting;
  }, [children]);

  const [groupFnOpen, setGroupFnOpen] = useState(false);
  /** Which field the group function dialog is editing */
  const [groupFnField, setGroupFnField] = useState<string | undefined>();
  /** The current function name for the field being edited */
  const [groupFnCurrent, setGroupFnCurrent] = useState<string | undefined>();
  /** Whether we're editing a group vs pivot function */
  const [groupFnTarget, setGroupFnTarget] = useState<'group' | 'pivot'>('group');
  const [perspectiveOpen, setPerspectiveOpen] = useState(false);
  const [tableDefVersion, setTableDefVersion] = useState(0);

  /** Per-field group function map: field → function name */
  const [groupFunMap, setGroupFunMap] = useState<Record<string, string>>({});
  /** Per-field pivot function map: field → function name */
  const [pivotFunMap, setPivotFunMap] = useState<Record<string, string>>({});

  /**
   * Default and minimal modes start without an aggregate footer, so we strip
   * the default aggregate the view seeds — but only once. Re-stripping on every
   * sync would wipe user-added aggregates the moment they're applied. This ref
   * marks the seeded aggregate as already stripped; it resets on prefsReset so a
   * reset returns to the clean seeded-then-stripped starting state.
   */
  const seededAggregateStrippedRef = useRef(false);

  const syncControlStateFromView = useCallback(() => {
    setSorts(parseLegacySortSpec(view.getSort?.() ?? null));
    const groupSpecs = parseGroupSpec(view.getGroup?.() ?? null);
    const pivotSpecs = parseGroupSpec(view.getPivot?.() ?? null);

    setGroupFields(groupSpecs.map(({ field }) => ({
      field,
      displayName: controlFields.find((cf) => cf.field === field)?.displayName ?? field,
    })));
    setGroupFunMap(
      Object.fromEntries(
        groupSpecs
          .filter((spec): spec is { field: string; fun: string } => typeof spec.fun === 'string')
          .map((spec) => [spec.field, spec.fun]),
      ),
    );

    setPivotFields(pivotSpecs.map(({ field }) => ({
      field,
      displayName: controlFields.find((cf) => cf.field === field)?.displayName ?? field,
    })));
    setPivotFunMap(
      Object.fromEntries(
        pivotSpecs
          .filter((spec): spec is { field: string; fun: string } => typeof spec.fun === 'string')
          .map((spec) => [spec.field, spec.fun]),
      ),
    );

    // Default and minimal modes hide the aggregate footer (e.g. the count row)
    // that the view seeds by default. Strip that seeded aggregate exactly once
    // so the table starts without a footer; afterwards the aggregate control
    // stays in sync with the view in every mode so users can add and edit
    // aggregates (which would otherwise be wiped on the next sync). The strip is
    // guarded because clearing the aggregate can trigger a prefs save before the
    // prefs backend has been primed (e.g. on initial mount).
    const shouldStripSeededAggregate =
      gridMode !== 'full' &&
      !seededAggregateStrippedRef.current &&
      !!view.getAggregate?.();

    if (shouldStripSeededAggregate) {
      try {
        view.setAggregate?.(null);
        seededAggregateStrippedRef.current = true;
      } catch {
        // Prefs backend not ready yet. syncControlStateFromView re-runs on the
        // `primed`/`perspectiveChanged` events; leave the ref unset so the strip
        // retries once the save can succeed.
      }
      setAggregateEntries([]);
    } else {
      const committed = parseAggregateEntries(view.getAggregate?.() ?? null);
      // Merge the view's committed aggregates with any locally-added entries
      // that haven't been committed yet (an in-progress entry awaiting its
      // field, or a hidden one), so a re-sync never drops them.
      setAggregateEntries((prev) => [
        ...committed,
        ...prev.filter((e) => !isAggregateEntryCommitted(e)),
      ]);
    }

    setInitialFilterSpec(parseFilterSpec(view.getFilter?.() ?? null));
    setCurrentFilterSpec(parseFilterSpec(view.getFilter?.() ?? null));
    setSyntheticPivot(false);
  }, [view, controlFields, gridMode]);

  useEffect(() => {
    syncControlStateFromView();
  }, [syncControlStateFromView]);

  useDataVisEvent(prefs, 'perspectiveChanged', () => {
    syncControlStateFromView();
    view.getData();
  });

  // The source has new data (refresh) and the view dropped its cache; re-pull
  // it, as the legacy grid does.
  useDataVisEvent(view, 'dataUpdated', () => {
    view.getData();
  });

  useDataVisEvent(prefs, 'prefsReset', () => {
    seededAggregateStrippedRef.current = false;
    clearGlobalSearch();
    syncControlStateFromView();
    view.getData();
  });

  // Assistant-driven (external) spec changes: re-sync the control panel and
  // sort indicators from the view's committed specs. The custom events must be
  // added to the datavis-ace event allowlist before subscribing.
  registerAssistantEvents(view);
  useDataVisEvent(view, ASSISTANT_SPEC_CHANGE_EVENT, () => {
    syncControlStateFromView();
    setSorts(parseLegacySortSpec(view.getSort?.() ?? null));
  });

  // Assistant-driven global search ('' clears).
  useDataVisEvent(view, ASSISTANT_GLOBAL_SEARCH_EVENT, (query) => {
    setGlobalSearchQuery(typeof query === 'string' ? query : '');
  });

  // Enrich group fields with function subtitles
  const enrichedGroupFields = useMemo(
    () =>
      groupFields.map((f) => ({
        ...f,
        subtitle: getGroupFunctionLabel(groupFunctionDefs, groupFunMap[f.field]),
      })),
    [groupFields, groupFunMap, groupFunctionDefs],
  );

  const enrichedPivotFields = useMemo(
    () =>
      pivotFields.map((f) => ({
        ...f,
        subtitle: getGroupFunctionLabel(groupFunctionDefs, pivotFunMap[f.field]),
      })),
    [pivotFields, pivotFunMap, groupFunctionDefs],
  );

  // Derive data mode (plain/group/pivot) from view data
  const dataMode = useMemo(() => {
    if (!viewState.data) return 'plain';
    if (viewState.data.isPivot) return 'pivot';
    if (syntheticPivot && viewState.data.isGroup) return 'pivot';
    if (viewState.data.isGroup) return 'group';
    return 'plain';
  }, [viewState.data, syntheticPivot]);

  useEffect(() => {
    if (dataMode === 'plain') return;
    setGlobalSearchQuery('');
  }, [dataMode]);

  const visibleSearchColumns = useMemo(
    () => columnOrder
      .map((field) => allColumns.find((column) => column.field === field))
      .filter((column): column is TableColumn => column != null),
    [columnOrder, allColumns],
  );

  // Built only while searching: formatting every cell of every row is the
  // costliest step of a data update (each sort produces new rows).
  const searching = globalSearchQuery.trim() !== '';
  const searchTextIndex = useMemo(() => {
    if (!searching || !viewState.data?.isPlain || !Array.isArray(viewState.data.data)) return null;
    return createSearchTextIndex(
      viewState.data.data as Record<string, unknown>[],
      visibleSearchColumns,
      { locale, dateFormats },
    );
  }, [searching, viewState.data, visibleSearchColumns, locale, dateFormats]);

  const visuallyFilteredViewData = useMemo(() => {
    const searched = filterPlainViewData(
      viewState.data,
      globalSearchQuery,
      searchTextIndex,
      locale,
    );
    // Columns with a custom `compare` are sorted here: the engine only knows
    // type-based comparators.
    if (!searched?.isPlain || !Array.isArray(searched.data)) return searched;
    const resorted = sortRowsWithColumnCompare(searched.data as RowData[], sorts, allColumns);
    return resorted ? { ...searched, data: resorted } : searched;
  }, [viewState.data, globalSearchQuery, searchTextIndex, locale, sorts, allColumns]);

  const globalSearchResultCount = visuallyFilteredViewData?.isPlain && Array.isArray(visuallyFilteredViewData.data)
    ? visuallyFilteredViewData.data.length
    : 0;

  const handleDateFormatChange = useCallback((field: string, preset: DateFormatPreset) => {
    setDateFormats((current) => ({ ...current, [field]: preset }));
  }, []);

  // ── Handlers ───────────────────────────────────
  const handleToggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      onToggle?.(!next);
      return next;
    });
  }, [onToggle]);

  const handleToggleControls = useCallback(() => {
    setControlsVisible((prev) => !prev);
  }, []);

  const handleRefresh = useCallback(() => {
    viewState.refresh();
  }, [viewState]);

  /** Build CSV from full (un-limited) view data and visible columns */
  const getExportCsv = useCallback(() => {
    const data = viewState.data;
    if (!data?.isPlain || !Array.isArray(data.data)) return null;
    const visibleCols = columnConfigs
      .filter((c) => !c.isHidden)
      .map((c) => allColumns.find((col) => col.field === c.field))
      .filter((col): col is TableColumn => col != null);
    const rows = data.data.map((row, idx) => ({
      rowNum: idx,
      data: row as Record<string, unknown>,
    }));
    return { csv: rowsToCsv(rows, visibleCols, locale), visibleCols, rows };
  }, [viewState.data, columnConfigs, allColumns, locale]);

  const handleExportCsv = useCallback(() => {
    const result = getExportCsv();
    if (!result) return;
    downloadCsv(result.csv, buildCsvFilename(title));
  }, [getExportCsv, title]);

  const handleCopyClipboard = useCallback(async () => {
    const result = getExportCsv();
    if (!result) return;
    await copyToClipboard(result.csv);
  }, [getExportCsv]);

  const handleToolbarRedraw = useCallback(() => {
    setTableDefVersion((current) => current + 1);
    view.getData();
  }, [view]);

  const handleRowModeChange = useCallback((mode: 'wrapped' | 'clipped') => {
    setRowMode(mode);
  }, []);

  const handleAutoShowMoreChange = useCallback((checked: boolean) => {
    setAutoShowMore(checked);
  }, []);

  const handleShowMoreRows = useCallback(() => {
    const totalVisibleRows = Array.isArray(visuallyFilteredViewData?.data) ? visuallyFilteredViewData.data.length : 0;
    setVisibleRowCount((current) => Math.min(current + rowBatchSize, totalVisibleRows));
  }, [rowBatchSize, visuallyFilteredViewData]);

  const handleShowAllRows = useCallback(() => {
    const totalVisibleRows = Array.isArray(visuallyFilteredViewData?.data) ? visuallyFilteredViewData.data.length : 0;
    setVisibleRowCount(totalVisibleRows);
  }, [visuallyFilteredViewData]);

  const handleAggregateCellDoubleClick = useCallback(
    (filters: Record<string, unknown>) => {
      const exactFilters = Object.fromEntries(
        Object.entries(filters).map(([field, value]) => [field, { $eq: value }]),
      ) as FilterSpec;
      const nextFilterSpec = { ...currentFilterSpec, ...exactFilters };

      const drillDown = () => {
        setCurrentFilterSpec(nextFilterSpec);
        setInitialFilterSpec(nextFilterSpec);
        setGroupFields([]);
        setPivotFields([]);
        setGroupFunMap({});
        setPivotFunMap({});
        setSyntheticPivot(false);
        const options = { updateData: false, savePrefs: false };
        view.clearPivot(options);
        view.clearGroup(options);
        view.setFilter(nextFilterSpec, null, options);
        view.getData();
      };

      if (!prefs) {
        drillDown();
        return;
      }

      const addDrillDownPerspective = () => {
        const currentConfig = prefs.currentPerspective?.config;
        const sourceConfig = currentConfig
          && typeof currentConfig === 'object'
          && !Array.isArray(currentConfig)
          ? currentConfig as Record<string, unknown>
          : {};
        const sourceViewConfig = sourceConfig.view
          && typeof sourceConfig.view === 'object'
          && !Array.isArray(sourceConfig.view)
          ? sourceConfig.view as Record<string, unknown>
          : {};
        const plainViewConfig = { ...sourceViewConfig };
        delete plainViewConfig.group;
        delete plainViewConfig.pivot;

        prefs.addPerspective(
          null,
          t('PERSPECTIVE.DRILL_DOWN') || 'Drill Down',
          { ...sourceConfig, view: { ...plainViewConfig, filter: nextFilterSpec } },
          null,
          drillDown,
          { loadAfterSwitch: false, sendEvent: false },
        );
      };

      const snapshotAndAddPerspective = () => {
        const currentPerspective = prefs.currentPerspective;
        if (currentPerspective) {
          const existingConfig = currentPerspective.config
            && typeof currentPerspective.config === 'object'
            && !Array.isArray(currentPerspective.config)
            ? currentPerspective.config as Record<string, unknown>
            : {};
          const config = {
            ...existingConfig,
            view: {
              filter: view.getFilter(),
              group: view.getGroup(),
              pivot: view.getPivot(),
              aggregate: view.getAggregate(),
              sort: view.getSort(),
            },
          };
          currentPerspective.config = config;
          if (prefs.perspectives?.[currentPerspective.id]) {
            prefs.perspectives[currentPerspective.id].config = config;
          }
        }
        addDrillDownPerspective();
      };

      if (prefs.isPrimed || typeof prefs.prime !== 'function') {
        snapshotAndAddPerspective();
      } else {
        prefs.prime(snapshotAndAddPerspective);
      }
    },
    [currentFilterSpec, prefs, t, view, viewState],
  );

  useEffect(() => {
    setAutoShowMore(effectiveTableDef.limit?.autoShowMore ?? true);
  }, [effectiveTableDef.limit?.autoShowMore]);

  useEffect(() => {
    setVisibleRowCount(rowBatchSize);
  }, [rowBatchSize, visuallyFilteredViewData]);

  // Plain tables with more rows than one batch render only the rows on
  // screen (virtualized) instead of growing in "Show More" batches.
  const plainRowCount =
    visuallyFilteredViewData?.isPlain && Array.isArray(visuallyFilteredViewData.data)
      ? visuallyFilteredViewData.data.length
      : 0;
  const virtualizeRows =
    virtualizeSetting === true || (virtualizeSetting === 'auto' && plainRowCount > rowBatchSize);
  const limitedViewData = useMemo(
    () =>
      virtualizeRows
        ? visuallyFilteredViewData
        : limitPlainViewData(visuallyFilteredViewData, visibleRowCount),
    [virtualizeRows, visuallyFilteredViewData, visibleRowCount],
  );
  const rowScrollerRef = useRef<RowScroller | null>(null);
  const allColumnsRef = useRef<((measure: () => void) => void) | null>(null);

  /** Row numbers selected in the child table — lifted so the operations
   * palette can act on the selected rows' data. */
  const [selectedRowNums, setSelectedRowNums] = useState<Set<number>>(
    () => new Set(),
  );

  /** Update the lifted selection, keeping the same Set when nothing changed. */
  const updateSelectedRowNums = useCallback((next: ReadonlySet<number>) => {
    setSelectedRowNums((prev) => (sameRowSet(prev, next) ? prev : new Set(next)));
  }, []);

  /** Stable row id → row for every row the plain view currently has (beyond the show-more limit too). */
  const rowsById = useMemo(() => {
    const map = new Map<number, RowData>();
    if (visuallyFilteredViewData?.isPlain && Array.isArray(visuallyFilteredViewData.data)) {
      (visuallyFilteredViewData.data as RowData[]).forEach((row, idx) => map.set(getStableRowId(row, idx), row));
    }
    return map;
  }, [visuallyFilteredViewData]);

  /** Selected rows in display order (filtered and searched rows, all of them, not just those rendered). */
  const resolveSelectedRows = useCallback(
    (ids: ReadonlySet<number>): TableRow[] => {
      const result: TableRow[] = [];
      rowsById.forEach((data, rowNum) => {
        if (ids.has(rowNum)) result.push({ rowNum, data });
      });
      return result;
    },
    [rowsById],
  );

  // Remember selected rows' data so it stays available while those rows are
  // filtered out, grouped away or not loaded.
  const knownSelectedRowsRef = useRef(new Map<number, RowData>());
  const selectedRowData = useMemo(() => {
    const rows: RowData[] = [];
    for (const id of selectedRowNums) {
      const row = rowsById.get(id) ?? knownSelectedRowsRef.current.get(id);
      if (row) rows.push(row);
    }
    return rows;
  }, [selectedRowNums, rowsById]);
  useEffect(() => {
    const known = new Map<number, RowData>();
    for (const id of selectedRowNums) {
      const row = rowsById.get(id) ?? knownSelectedRowsRef.current.get(id);
      if (row) known.set(id, row);
    }
    knownSelectedRowsRef.current = known;
  }, [selectedRowNums, rowsById]);

  const selectedRowDataRef = useRef(selectedRowData);
  selectedRowDataRef.current = selectedRowData;
  const reportedSelectionRef = useRef(selectedRowNums);
  useEffect(() => {
    if (reportedSelectionRef.current === selectedRowNums) return;
    reportedSelectionRef.current = selectedRowNums;
    onSelectedRowsChange?.(selectedRowDataRef.current);
  }, [selectedRowNums, onSelectedRowsChange]);

  // ── Filter status ──────────────────────────────
  const hasActiveFilter = useMemo(() => {
    // Check if view has an active filter
    try {
      const filterSpec = (view as unknown as Record<string, unknown>).filterSpec;
      return filterSpec != null || Boolean(globalSearchQuery.trim());
    } catch {
      return false;
    }
  }, [viewState.data, globalSearchQuery]);

  const renderedChildren = useMemo(
    () => Children.map(children, (child) => {
      if (!isValidElement(child) || typeof child.type === 'string') {
        return child;
      }

      const childProps = child.props as Partial<TableRendererProps>;
      const childViewData = (child.type as { rendersAllRows?: boolean }).rendersAllRows
        ? visuallyFilteredViewData
        : limitedViewData;

      return cloneElement(child as React.ReactElement<TableRendererProps>, {
        viewData: preserveChildViewData && childProps.viewData !== undefined ? childProps.viewData : childViewData,
        dateFormats,
        onDateFormatChange: handleDateFormatChange,
        globalSearchQuery,
        filtered: childProps.filtered ?? hasActiveFilter,
        resolveSelectedRows: childProps.resolveSelectedRows ?? resolveSelectedRows,
        ...(limitedViewData?.isPlain && globalSearchQuery
          ? { totalRows: globalSearchResultCount }
          : {}),
        features: {
          ...childProps.features,
          // User-enabled multi-row selection (table options dialog) — only
          // applied when the embedding code didn't set rowSelection itself
          ...(childProps.features?.rowSelection === undefined && userRowSelection
            ? { rowSelection: 'checkbox' as const }
            : {}),
          // Wrapped/clipped rows, from tableDef and the toolbar switch
          rowMode,
          virtualize: virtualizeRows,
        },
        // Track selection so the operations palette receives the selected row
        // data — chained with any handler the consumer supplied. Only plain
        // mode updates the lifted selection, so group/pivot round trips (and
        // clicks within them) don't clobber it.
        onSelectionChange: (sel: SelectionState) => {
          if (limitedViewData?.isPlain) {
            updateSelectedRowNums(sel.selectedRows);
          }
          childProps.onSelectionChange?.(sel);
        },
        // Reseed the plain table's selection when it remounts after a
        // group/pivot round trip
        initialSelectedRows: childProps.initialSelectedRows ?? selectedRowNums,
        selectedRows: childProps.selectedRows ?? selectedRowNums,
        renderDetailRow: childProps.renderDetailRow ?? renderDetailRow,
        detailRowsExpanded: childProps.detailRowsExpanded ?? detailRowsExpanded,
        limit: childProps.limit ?? { limit: rowBatchSize, autoShowMore },
        loadedRows: childProps.loadedRows ?? (limitedViewData?.isPlain && Array.isArray(limitedViewData.data)
          ? limitedViewData.data.length
          : undefined),
        groupMode: childProps.groupMode ?? effectiveTableDef.groupMode,
        showTotalRow: childProps.showTotalRow ?? effectiveTableDef.whenGroup?.showTotalRow,
        showTotalCol: childProps.showTotalCol ?? effectiveTableDef.whenPivot?.showTotalCol,
        hideBottomValueAggResults: childProps.hideBottomValueAggResults ?? effectiveTableDef.whenPivot?.hideBottomValueAggResults,
        groupsExpanded: childProps.groupsExpanded ?? effectiveTableDef.whenGroup?.showExpandedGroups,
        syntheticPivot,
        onShowMore: childProps.onShowMore ?? handleShowMoreRows,
        onShowAll: childProps.onShowAll ?? handleShowAllRows,
        rowScrollerRef: childProps.rowScrollerRef ?? rowScrollerRef,
        allColumnsRef: childProps.allColumnsRef ?? allColumnsRef,
        onAggregateCellDoubleClick: (filters, event) => {
          handleAggregateCellDoubleClick(filters);
          childProps.onAggregateCellDoubleClick?.(filters, event);
        },
        // Default mode shows the row count next to the title, so suppress the
        // "Showing N rows" footer count in the table.
        showRowCount: childProps.showRowCount ?? gridMode !== 'default',
      });
    }),
    [
      children,
      limitedViewData,
      visuallyFilteredViewData,
      rowMode,
      rowBatchSize,
      autoShowMore,
      virtualizeRows,
      preserveChildViewData,
      effectiveTableDef,
      tableDefVersion,
      syntheticPivot,
      handleShowMoreRows,
      handleShowAllRows,
      handleAggregateCellDoubleClick,
      gridMode,
      userRowSelection,
      selectedRowNums,
      updateSelectedRowNums,
      renderDetailRow,
      detailRowsExpanded,
      dateFormats,
      handleDateFormatChange,
      globalSearchQuery,
      globalSearchResultCount,
      hasActiveFilter,
      resolveSelectedRows,
    ],
  );

  // openSlider is available for table renderers and other child components
  // that need to show row detail. It's passed via context or callbacks.
  // const openSlider = useCallback(
  //   (header: string, content: React.ReactNode) => {
  //     setSliderHeader(header);
  //     setSliderContent(content);
  //     setSliderOpen(true);
  //   },
  //   [],
  // );

  const closeSlider = useCallback(() => {
    setSliderOpen(false);
  }, []);

  // ── Control panel handlers ─────────────────────
  const handleFilterChange = useCallback(
    (spec: FilterSpec) => {
      setCurrentFilterSpec(spec);
      if (Object.keys(spec).length === 0) {
        viewState.clearFilter();
      } else {
        viewState.setFilter(spec);
      }
    },
    [viewState],
  );

  const handleGroupChange = useCallback(
    (fields: string[]) => {
      // Preserve existing function assignments for fields that remain
      const newGroupFields = fields.map((f) => ({
        field: f,
        displayName: controlFields.find((cf) => cf.field === f)?.displayName ?? f,
      }));
      setGroupFields(newGroupFields);

      // Clean up function map: remove entries for removed fields
      setGroupFunMap((prev) => {
        const next: Record<string, string> = {};
        for (const f of fields) {
          if (prev[f]) next[f] = prev[f];
        }
        return next;
      });

      if (fields.length === 0) {
        // If pivot fields exist, switch to synthetic pivot:
        // clear the real pivot, then group by the pivot fields behind the scenes
        if (pivotFields.length > 0) {
          viewState.clearPivot();
          const pivotSpec = pivotFields.map((f) => ({ field: f.field, fun: pivotFunMap[f.field] }));
          viewState.setGroup(buildGroupSpec(pivotSpec));
          setSyntheticPivot(true);
        } else {
          viewState.clearGroup();
          setSyntheticPivot(false);
        }
      } else {
        // User explicitly set group fields — exit synthetic mode
        setSyntheticPivot(false);
        // Build spec with function assignments
        const specFields = fields.map((f) => ({ field: f, fun: groupFunMap[f] }));
        viewState.setGroup(buildGroupSpec(specFields));
      }

      // Auto-open group function dialog for newly added date/datetime/time fields
      if (fields.length > groupFields.length) {
        const newField = fields[fields.length - 1];
        const cf = controlFields.find((c) => c.field === newField);
        const fieldType = cf?.type;
        if (fieldType && needsGroupFunction(fieldType)) {
          setGroupFnField(newField);
          setGroupFnCurrent(undefined);
          setGroupFnTarget('group');
          setGroupFnOpen(true);
        }
      }
    },
    [controlFields, viewState, groupFunMap, groupFields.length, pivotFields, pivotFunMap],
  );

  const handlePivotChange = useCallback(
    (fields: string[]) => {
      const newPivotFields = fields.map((f) => ({
        field: f,
        displayName: controlFields.find((cf) => cf.field === f)?.displayName ?? f,
      }));
      setPivotFields(newPivotFields);

      // Clean up function map
      setPivotFunMap((prev) => {
        const next: Record<string, string> = {};
        for (const f of fields) {
          if (prev[f]) next[f] = prev[f];
        }
        return next;
      });

      if (fields.length === 0) {
        // Pivot cleared — remove synthetic group if it was in place
        if (syntheticPivot) {
          viewState.clearGroup();
          setSyntheticPivot(false);
        }
        viewState.clearPivot();
      } else if (groupFields.length === 0) {
        // Pivot without group — use pivot fields as an implicit group
        const specFields = fields.map((f) => ({ field: f, fun: pivotFunMap[f] }));
        viewState.setGroup(buildGroupSpec(specFields));
        setSyntheticPivot(true);
      } else {
        // Real pivot with existing group
        setSyntheticPivot(false);
        const specFields = fields.map((f) => ({ field: f, fun: pivotFunMap[f] }));
        viewState.setPivot(buildGroupSpec(specFields));
      }

      // Auto-open for newly added date/datetime/time pivot fields
      if (fields.length > pivotFields.length) {
        const newField = fields[fields.length - 1];
        const cf = controlFields.find((c) => c.field === newField);
        const fieldType = cf?.type;
        if (fieldType && needsGroupFunction(fieldType)) {
          setGroupFnField(newField);
          setGroupFnCurrent(undefined);
          setGroupFnTarget('pivot');
          setGroupFnOpen(true);
        }
      }
    },
    [controlFields, viewState, pivotFunMap, pivotFields.length, groupFields.length, syntheticPivot],
  );

  const handleAggregateChange = useCallback(
    (entries: AggregateEntry[]) => {
      setAggregateEntries(entries);
      // Only commit aggregates whose required field arguments are all filled.
      // Incomplete entries (e.g. a freshly added sum awaiting its field) stay in
      // the control so the user can finish them, but are never sent to the view.
      const committable = entries.filter(isAggregateEntryCommitted);
      if (committable.length === 0) {
        viewState.setAggregate(null);
      } else {
        const spec = committable.map((e) => ({
          fn: e.functionName,
          fields: e.fields,
        }));
        viewState.setAggregate(toLegacyAggregateSpec(spec));
      }
    },
    [viewState],
  );

  // ── Sort handler ───────────────────────────────
  /** Set the sort indicators and the view's sort (legacy `{ vertical: [{ field, dir }] }`). */
  const applySort = useCallback(
    (next: MultiSortSpec) => {
      setSorts(next);
      viewState.setSort(toLegacySortSpec(next));
    },
    [setSorts, viewState.setSort],
  );

  // Default sort, once, when the view has none of its own (perspectives loaded
  // later still replace it).
  const defaultSortRef = useRef(defaultSort);
  useEffect(() => {
    const initial = defaultSortRef.current;
    if (!initial || initial.length === 0) return;
    if (parseLegacySortSpec(view.getSort?.() ?? null).length > 0) return;
    setSorts(initial);
    // Before the first fetch the sort rides along with it; afterwards re-run the view.
    view.setSort(toLegacySortSpec(initial), { updateData: viewState.data != null });
    // Mount-only by design: `defaultSort` is an initial value.
  }, []);

  const reportedSortRef = useRef(sorts);
  useEffect(() => {
    if (reportedSortRef.current === sorts) return;
    reportedSortRef.current = sorts;
    onSortChange?.(sorts);
  }, [sorts, onSortChange]);

  const handleSortChange = useCallback(
    (field: string, direction: SortDirection, additive = false) => {
      // Build the next priority-ordered sort list.
      let next: MultiSortSpec;
      if (additive) {
        const idx = sorts.findIndex((s) => s.field === field);
        if (idx >= 0) {
          // Toggle / update direction in place, preserving priority.
          next = sorts.slice();
          next[idx] = { field, direction };
        } else {
          // Append as the lowest-priority sort key.
          next = [...sorts, { field, direction }];
        }
      } else {
        // Non-additive click replaces the whole sort with just this column.
        next = [{ field, direction }];
      }
      applySort(next);
    },
    [sorts, applySort],
  );

  /** Sort context for table renderers */
  const sortContextValue = useMemo<SortContextValue>(
    () => ({ sorts, onSort: handleSortChange }),
    [sorts, handleSortChange],
  );

  // ── Dialog open helpers ────────────────────────
  const openColumnConfig = useCallback(() => setColConfigOpen(true), []);
  const openTableOpts = useCallback(() => setTableOptsOpen(true), []);
  const openPerspective = useCallback(() => setPerspectiveOpen(true), []);

  const handleColumnConfigSave = useCallback(
    (cols: ColumnConfig[], clearCache: string[]) => {
      // Persist the full column config state (order, renames, flags)
      setSavedColumnConfigs(cols.map((c) => ({ ...c })));
      // Sync hiddenFields from dialog result
      setHiddenFields(new Set(cols.filter((c) => c.isHidden).map((c) => c.field)));

      // Push column config to the legacy view for rendering compatibility
      try {
        const serialized = {
          _keys: cols.map((c) => c.field),
          _values: cols.map((c) => ({
            displayText: c.displayText,
            isPinned: c.isPinned,
            isHidden: c.isHidden,
            allowHtml: c.allowHtml,
            allowFormatting: c.allowFormatting,
            canHide: c.canHide,
          })),
        };
        view.setColConfig(serialized);
      } catch {
        // Legacy view may not have setColConfig; ignore
      }
      onColumnConfigSave?.(cols, clearCache);
    },
    [view, onColumnConfigSave],
  );

  const handleDisplayFormatSave = useCallback(
    (df: DisplayFormatConfig) => {
      onDisplayFormatSave?.(df);
    },
    [onDisplayFormatSave],
  );

  const handleGroupFnSelect = useCallback(
    (fnName: string | null) => {
      if (!groupFnField) return;

      const effectiveFn = fnName === 'none' ? undefined : (fnName ?? undefined);

      if (groupFnTarget === 'group') {
        // Update group function map
        setGroupFunMap((prev) => {
          const next = { ...prev };
          if (effectiveFn) {
            next[groupFnField] = effectiveFn;
          } else {
            delete next[groupFnField];
          }
          return next;
        });

        // Re-send group spec to view with updated function
        const fields = groupFields.map((f) => f.field);
        const specFields = fields.map((f) => ({
          field: f,
          fun: f === groupFnField ? effectiveFn : groupFunMap[f],
        }));
        viewState.setGroup(buildGroupSpec(specFields));
      } else {
        // Update pivot function map
        setPivotFunMap((prev) => {
          const next = { ...prev };
          if (effectiveFn) {
            next[groupFnField] = effectiveFn;
          } else {
            delete next[groupFnField];
          }
          return next;
        });

        const fields = pivotFields.map((f) => f.field);
        const specFields = fields.map((f) => ({
          field: f,
          fun: f === groupFnField ? effectiveFn : pivotFunMap[f],
        }));
        viewState.setPivot(buildGroupSpec(specFields));
      }

      // Also notify external handler if provided
      onGroupFunctionSelect?.(groupFnField, fnName);
    },
    [groupFnField, groupFnTarget, groupFields, pivotFields, groupFunMap, pivotFunMap, viewState, onGroupFunctionSelect],
  );

  // ── Group function click handlers ──────────────
  const handleGroupFunctionClick = useCallback(
    (field: string) => {
      setGroupFnField(field);
      setGroupFnCurrent(groupFunMap[field]);
      setGroupFnTarget('group');
      setGroupFnOpen(true);
    },
    [groupFunMap],
  );

  const handlePivotFunctionClick = useCallback(
    (field: string) => {
      setGroupFnField(field);
      setGroupFnCurrent(pivotFunMap[field]);
      setGroupFnTarget('pivot');
      setGroupFnOpen(true);
    },
    [pivotFunMap],
  );

  /** Filter group function defs to those applicable for the selected field's type */
  const filteredGroupFnDefs = useMemo(() => {
    if (!groupFnField) return groupFunctionDefs;
    const cf = controlFields.find((c) => c.field === groupFnField);
    const fieldType = cf?.type;
    if (!fieldType) return groupFunctionDefs;
    return filterGroupFunctionsForType(groupFunctionDefs, fieldType);
  }, [groupFnField, controlFields, groupFunctionDefs]);

  const clearFilter = useCallback(() => {
    viewState.clearFilter();
    clearGlobalSearch();
    // Keep the filter bar widgets and header funnel popups in sync
    setCurrentFilterSpec({});
    setInitialFilterSpec({});
  }, [viewState, clearGlobalSearch]);

  /** Auto-open controls without moving the table beneath an active native drag. */
  const showControlsForColumnDrag = useCallback(() => {
    if (controlsVisibleRef.current) return;
    controlsOpenedForColumnDragRef.current = true;
    controlsWrapperRef.current?.classList.add('absolute', 'inset-x-0', 'top-0', 'z-20');
    setControlsVisible(true, false);
  }, [setControlsVisible]);

  const restoreControlsAfterColumnDrag = useCallback(() => {
    if (!controlsOpenedForColumnDragRef.current) return;
    controlsOpenedForColumnDragRef.current = false;
    controlsWrapperRef.current?.classList.remove('absolute', 'inset-x-0', 'top-0', 'z-20');
    setControlsOpen(true);
  }, []);

  const handleGridDragOver = useCallback(
    (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(COLUMN_DRAG_MIME)) return;
      if (!(e.target as HTMLElement).closest('.wcdv-title-bar')) return;
      showControlsForColumnDrag();
    },
    [showControlsForColumnDrag],
  );

  /** Memoised provider-wrapped table content — isolates the table subtree from
   *  unrelated state changes (e.g. controlsVisible toggling). */
  const tableContent = useMemo(
    () => (
      <SortContext.Provider value={sortContextValue}>
      <FilterContext.Provider value={filterContextValue}>
      <ColumnConfigContext.Provider value={columnConfigContextValue}>
        {renderedChildren}
      </ColumnConfigContext.Provider>
      </FilterContext.Provider>
      </SortContext.Provider>
    ),
    [sortContextValue, filterContextValue, columnConfigContextValue, renderedChildren],
  );

  // ── Render ─────────────────────────────────────
  // ── Imperative handle (control from page code) ─
  const rootRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<{ index: number; align: ScrollAlign } | null>(null);

  /** Scroll the plain table's `index`-th data row into view; false when it isn't rendered. */
  const scrollRenderedRow = useCallback((index: number, align: ScrollAlign) => {
    const table = rootRef.current?.querySelector<HTMLTableElement>('.wcdv-plain-table table');
    const body = table?.tBodies[0];
    if (!table || !body) return false;
    const rows = Array.from(body.rows).filter((row) => row.hasAttribute('data-row-num'));
    const cell = rows[index]?.cells[0];
    if (!cell) return false;
    updateScrollMargins(table);
    cell.scrollIntoView({ block: SCROLL_BLOCK[align], inline: 'nearest' });
    return true;
  }, []);

  // Finish a scroll that had to wait for more rows to render.
  useEffect(() => {
    const pending = pendingScrollRef.current;
    if (pending && scrollRenderedRow(pending.index, pending.align)) pendingScrollRef.current = null;
  });

  // The handle is created once and reads this ref, so hosts that keep it (as
  // AG Grid's gridApi is kept) never call stale closures. Writes update the ref
  // too, so several calls in one tick build on each other.
  const handleStateRef = useRef({ selectedRowData, rowsById, sorts, columnState, allColumns, visibleRowCount, rowBatchSize, view, applySort, commitColumnState, scrollRenderedRow });
  handleStateRef.current = { selectedRowData, rowsById, sorts, columnState, allColumns, visibleRowCount, rowBatchSize, view, applySort, commitColumnState, scrollRenderedRow };

  useImperativeHandle(ref, () => {
    const latest = () => handleStateRef.current;
    const commit = (next: ColumnStateEntry[]) => {
      latest().columnState = next;
      latest().commitColumnState(next);
    };
    return {
      getSelectedRows: () => [...latest().selectedRowData],
      selectRows: (predicate) => {
        const next = new Set<number>();
        latest().rowsById.forEach((row, id) => {
          if (predicate(row)) next.add(id);
        });
        updateSelectedRowNums(next);
      },
      clearSelection: () => updateSelectedRowNums(new Set()),
      getSort: () => latest().sorts.map((s) => ({ ...s })),
      setSort: (next) => {
        const spec = next.map((s) => ({ field: s.field, direction: s.direction }));
        latest().sorts = spec;
        latest().applySort(spec);
      },
      getColumnState: () => latest().columnState.map((entry) => ({ ...entry })),
      applyColumnState: (state, options) => commit(mergeColumnState(latest().columnState, state, options)),
      setColumnsVisible: (fields, visible) => {
        const targets = new Set(fields);
        commit(latest().columnState.map((entry) => (targets.has(entry.field) ? { ...entry, hidden: !visible } : entry)));
      },
      autoSizeColumns: (fields) => {
        const table = rootRef.current?.querySelector<HTMLTableElement>('.wcdv-plain-table table');
        if (!table) return;
        const { columnState: current, allColumns: columns } = latest();
        const targets = fields ? new Set(fields) : null;
        let changed = false;
        let next = current;
        // Columns scrolled out of view render only while measuring.
        const renderAll = allColumnsRef.current ?? ((measure: () => void) => measure());
        renderAll(() => {
          next = current.map((entry) => {
            if (entry.hidden || (targets && !targets.has(entry.field))) return entry;
            const measured = measureColumnWidth(table, entry.field);
            if (measured === null) return entry;
            changed = true;
            const column = columns?.find((c) => c.field === entry.field) ?? {};
            return { ...entry, width: clampColumnWidth(measured, column) };
          });
        });
        if (changed) commit(next);
      },
      scrollToRow: (index, align = 'nearest') => {
        const { rowsById: rows, visibleRowCount: shown, rowBatchSize: batch } = latest();
        const total = rows.size;
        if (index < 0 || (total > 0 && index >= total)) return;
        if (rowScrollerRef.current) {
          rowScrollerRef.current(index, VIRTUAL_SCROLL_ALIGN[align]);
          return;
        }
        if (index >= shown) {
          pendingScrollRef.current = { index, align };
          setVisibleRowCount(Math.min(total, Math.ceil((index + 1) / batch) * batch));
          return;
        }
        if (!latest().scrollRenderedRow(index, align)) pendingScrollRef.current = { index, align };
      },
      refresh: () => {
        const current = latest().view;
        if (typeof current.refresh === 'function') current.refresh();
        else current.getData();
      },
    };
  }, [updateSelectedRowNums]);

  const gridTableId = `wcdv-grid-table-${title?.replace(/\s+/g, '-') || 'main'}`;

  return (
    <PinnedPerspectivePersistenceProvider value={persistPinnedPerspectives}>
    <LocaleProvider value={locale}>
    <div
      ref={rootRef}
      className={`wcdv-grid flex flex-col border border-border rounded-lg bg-card shadow-sm dark:shadow-none ${className}`}
      role="region"
      aria-label={title || t('GRID.TITLEBAR.TITLE')}
      onDragOver={handleGridDragOver}
      onDragEnd={restoreControlsAfterColumnDrag}
      onDrop={restoreControlsAfterColumnDrag}
    >
      {/* Skip to data table */}
      <a
        href={`#${gridTableId}`}
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:px-4 focus:py-2 focus:text-primary-700 dark:focus:text-primary-400 focus:shadow-lg focus:rounded"
      >
        {t('GRID.SKIP_TO_TABLE') || 'Skip to data table'}
      </a>

      {/* Title Bar — hidden in minimal mode (replaced by a floating ellipsis
          menu rendered over the data table below). In default mode the title
          bar renders a compact title and the hamburger menu; in full mode it
          shows the row count and inline perspective/action buttons. */}
      {gridMode !== 'minimal' && (
        <TitleBar
          variant={gridMode === 'default' ? 'default' : 'full'}
          title={title}
          helpText={helpText}
          loading={viewState.loading || sourceState.fetching}
          rowCount={viewState.workInfo?.numRows ?? 0}
          totalRowCount={viewState.workInfo?.totalRows ?? 0}
          hasActiveFilter={hasActiveFilter}
          cancellable={sourceState.source.isCancellable()}
          collapsed={collapsed}
          controlsVisible={controlsOpen}
          prefs={prefs}
          titleActions={titleActions}
          onToggle={handleToggle}
          onToggleControls={handleToggleControls}
          onRefresh={handleRefresh}
          onCancel={sourceState.cancel}
          onClearFilter={clearFilter}
          onOpenPerspective={openPerspective}
          onExportCsv={handleExportCsv}
          onCopyClipboard={handleCopyClipboard}
        />
      )}

      {/* Collapsible Content */}
      {!collapsed && (
        <div className="wcdv-grid-content relative flex flex-col flex-1 min-h-0">
          {/* Controls area — toggled via CSS class, not React state */}
          <div ref={controlsWrapperRef} className={controlsInitiallyVisible ? undefined : 'hidden'}>
            {/* Toolbar */}
            {showToolbar && (
              <GridToolbar
                autoShowMore={autoShowMore}
                dataMode={dataMode}
                tableDef={effectiveTableDef}
                rowMode={rowMode}
                view={view}
                onAutoShowMoreChange={handleAutoShowMoreChange}
                onRowModeChange={handleRowModeChange}
                onRedraw={handleToolbarRedraw}
                onShowAllRows={virtualizeRows ? undefined : handleShowAllRows}
                onOpenColumnConfig={openColumnConfig}
                onOpenTableOptions={openTableOpts}
                globalSearchQuery={globalSearchQuery}
                globalSearchResultCount={globalSearchResultCount}
                onGlobalSearchChange={setGlobalSearchQuery}
                onGlobalSearchClear={clearGlobalSearch}
              />
            )}

            {/* Control Panel */}
            <ControlPanel
              filterColumns={mergedFilterColumns}
                allFilterableFields={allColumns.map((c) => ({ field: c.field, displayName: c.header ?? c.field }))}
              rowData={viewState.data?.data}
              initialFilterSpec={initialFilterSpec}
              availableFields={controlFields}
              aggregateFields={aggregateFields}
              groupFields={enrichedGroupFields}
              pivotFields={enrichedPivotFields}
              aggregateEntries={aggregateEntries}
              aggregateFunctions={aggregateFunctions}
              onFilterChange={handleFilterChange}
              onRemoveFilterColumn={removeFilterColumn}
              onAddFilterColumn={addFilterColumn}
              onGroupChange={handleGroupChange}
              onPivotChange={handlePivotChange}
              onAggregateChange={handleAggregateChange}
              onGroupFunctionClick={handleGroupFunctionClick}
              onPivotFunctionClick={handlePivotFunctionClick}
            />

            {/* Operations Palette */}
            {operations.length > 0 && (
              <OperationsPalette operations={operations} selectedRows={selectedRowData} />
            )}
          </div>

          {/* Loading overlay */}
          <LoadingOverlay
            loading={viewState.loading}
            fetching={sourceState.fetching}
          />

          {/* Data content area — when a fixed `height` is supplied it applies
              to the table (scroll area) itself, not the whole grid, so the
              toolbar/controls stack above and add to the overall height. */}
          <div
            ref={gridTableRef}
            id={gridTableId}
            className="wcdv-grid-table flex flex-col flex-1 min-h-0 relative"
            style={height ? { height, flex: 'none' } : undefined}
            aria-busy={viewState.loading}
          >
            {/* Floating ellipsis menu (minimal mode) — sits over the table,
                clear of the controls toolbar above */}
            {gridMode === 'minimal' && (
              <MinimalMenu
                prefs={prefs}
                onToggleControls={handleToggleControls}
                onRefresh={handleRefresh}
                onOpenPerspective={openPerspective}
                onExportCsv={handleExportCsv}
                onCopyClipboard={handleCopyClipboard}
              />
            )}
            {tableContent}
          </div>
        </div>
      )}

      {/* Detail Slider */}
      <DetailSlider
        open={sliderOpen}
        header={sliderHeader}
        onClose={closeSlider}
      >
        {sliderContent}
      </DetailSlider>

      {/* ── Dialogs (Phase 3) ── */}
      <ColumnConfigDialog
        open={colConfigOpen}
        onOpenChange={setColConfigOpen}
        columns={columnConfigs}
        onSave={handleColumnConfigSave}
      />

      <GridTableOptionsDialog
        open={tableOptsOpen}
        onOpenChange={setTableOptsOpen}
        displayFormat={displayFormat}
        onSave={handleDisplayFormatSave}
        rowSelection={userRowSelection}
        showRowSelectionOption={!rowSelectionSetByCode}
        onRowSelectionChange={setUserRowSelection}
      />

      <GroupFunctionDialog
        open={groupFnOpen}
        onOpenChange={setGroupFnOpen}
        groupFunctions={filteredGroupFnDefs}
        currentFunction={groupFnCurrent}
        fieldName={groupFnField}
        onSelect={handleGroupFnSelect}
      />

      {prefs && (
        <PerspectiveDialogHost
          prefs={prefs}
          open={perspectiveOpen}
          onOpenChange={setPerspectiveOpen}
        />
      )}
    </div>
    </LocaleProvider>
    </PinnedPerspectivePersistenceProvider>
  );
});

DataGrid.displayName = 'DataGrid';
