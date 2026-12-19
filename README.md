# DataVis NITRO

A React + Tailwind + [`@mieweb/ui`](https://ui.mieweb.org) UI built on top of the [DataVis ACE](https://github.com/mieweb/wcdatavis) data acquisition and computation engine.

[**Live Demo**](https://mieweb.github.io/datavis/) · [**Storybook**](https://verbose-disco-y7k1zoq.pages.github.io/storybook/) · [**Rewrite Plan**](v0-rewrite-plan.md)


**DataVis** is a set of tools for exploring, manipulating, and visualizing data. It features, among other things:

- Extensible data acquisition methods; it has builtin support for HTTP (XML, JSON, CSV), local CSV, in-page HTML table & JS value.
- Intelligent automatic handling of numerous data types such as dates, currency, and embedded JSON. User-added type handling is available.
- Efficient and extensive type-associated filtering, grouping, pivotting, and aggregation operations.
- Flexible user interfaces for exploring and understanding data, including tables and graphs. This project is one such interface.

```mermaid
graph LR
    subgraph ACE["DataVis ACE (from wcdatavis project)"]
        Source
        View
        Aggregates
        Types
        Prefs
    end

    subgraph Adapter["Adapter Layer"]
        EventBridge["EventBridge"]
        Hooks["useSource · useView · usePrefs"]
        TypeAdapter["Type formatting"]
    end

    subgraph ReactUI["React UI"]
        DataGrid["DataGrid"]
        Filters["FilterBar"]
        Controls["ControlPanel"]
        Tables["Table Renderers"]
        Dialogs["Dialogs"]
    end

    ACE --> Adapter --> ReactUI

    classDef core fill:#e8f5e9,stroke:#2e7d32
    classDef adapter fill:#fff3e0,stroke:#e65100
    classDef ui fill:#e3f2fd,stroke:#1565c0
    class Source,View,Aggregates,Types,Prefs core
    class EventBridge,Hooks,TypeAdapter adapter
    class DataGrid,Filters,Controls,Tables,Dialogs ui
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | React 19 |
| UI Components | `@mieweb/ui` (^0.2.2) |
| Styling | Tailwind CSS 4 (`@tailwindcss/vite`) |
| Build | Vite 6 (library mode, ES module output) |
| Language | TypeScript 5.8 (strict) |
| Drag & Drop | `@dnd-kit/core` + `@dnd-kit/sortable` |
| Linting | ESLint 10 + typescript-eslint + jsx-a11y |
| Storybook | Storybook 8.6 (React + Vite) |
| i18n | TSV-based, 10 locales |

---

## Quick Start

```bash
# Install dependencies
npm install

# Start dev server (http://localhost:5173)
npm run dev

# Start Storybook (http://localhost:6006)
npm run storybook

# Build library
npm run build
```

---

## NPM Scripts

| Script | Description |
|--------|-------------|
| `dev` | Start Vite dev server |
| `build` | Build library (ES module output to `dist/`) |
| `preview` | Preview production build locally |
| `storybook` | Start Storybook on port 6006 |
| `build-storybook` | Build static Storybook site |
| `lint` | Run ESLint + i18n key check |
| `lint:eslint` | Run ESLint on `src/` |
| `lint:i18n` | Verify all `t()`/`trans()` keys exist in `en-US.tsv` |
| `lint:i18n:update` | Auto-append missing i18n keys to TSV |

---

## Project Structure

```
src/
├── index.ts              # Library entry point (exports adapters + components)
├── main.tsx              # Demo app (3-tab example with mock data)
├── adapters/             # Bridges wcdatavis core → React
│   ├── event-bridge.ts   # mixinEventHandling → React hooks
│   ├── use-data.ts       # useSource(), useView() hooks
│   ├── use-prefs.ts      # usePrefs() hook for perspectives
│   ├── type-adapter.ts   # Cell formatting + comparison
│   ├── group-adapter.ts  # Group function registry bridge
│   └── colconfig-adapter.ts  # Column config format bridge
├── components/
│   ├── DataGrid.tsx      # Top-level grid component
│   ├── TitleBar.tsx      # Header with title + action buttons
│   ├── GridToolbar.tsx   # Mode-aware composite toolbar
│   ├── DetailSlider.tsx  # Row detail slide-in panel
│   ├── OperationsPalette.tsx  # Row-level action buttons
│   ├── LoadingOverlay.tsx     # Spinner overlay
│   ├── LanguageSelector.tsx   # Locale picker (10 locales)
│   ├── controls/         # Group / Pivot / Aggregate control panel
│   ├── dialogs/          # Modal dialogs (6 total)
│   ├── filters/          # Per-column filter widgets
│   ├── table/            # Table renderers (plain, grouped, pivot)
│   └── toolbars/         # Plain, Group, Pivot, Prefs toolbars
├── prefs/                # Pluggable perspective stores (sharing, PHI-safe saves)
├── demo/                 # Demo data + filter engine
├── i18n/                 # TransContext, useTranslation(), locale TSVs
└── scripts/              # i18n lint checker
```

---

## Components

### Core

| Component | Description |
|-----------|-------------|
| `DataGrid` | Top-level component composing title bar, toolbar, control panel, filter bar, table, and dialogs |
| `TitleBar` | Grid header with title, row count badge, and action buttons (debug, export, refresh, controls toggle) |
| `GridToolbar` | Shows the right toolbar based on data mode — plain, grouped, or pivot |
| `GlobalSearchControl` | Plain-mode visual search across visible columns with highlighting and an accessible result count |
| `DetailSlider` | Slide-in panel from the right edge for row detail content |
| `OperationsPalette` | Inline toolbar of icon buttons for row-level operations |
| `LoadingOverlay` | Block-UI overlay with `@mieweb/ui` Spinner |
| `LanguageSelector` | Locale picker supporting 10 languages |

### Controls

| Component | Description |
|-----------|-------------|
| `ControlPanel` | Four-section panel: Filter, Group, Pivot, Aggregate. Uses `@dnd-kit` for drag-and-drop field reordering |
| `ControlSection` | Single section with dropdown to add fields and a sortable field list |
| `AggregateSection` | Aggregate function selector with multi-field argument support |
| `FieldPill` | Draggable field chip with optional group-function button |

### Filters

| Component | Description |
|-----------|-------------|
| `FilterBar` | Composite filter bar — one filter widget per visible column |
| `StringFilter` | Text/dropdown filter with contains, equals, in, blank operators |
| `NumberFilter` | Numeric filter with comparison operators |
| `DateFilter` | Date filter with on/before/after/between/every/current/last operators |
| `BooleanFilter` | Checkbox filter for boolean columns |
| `FilterContext` | React context for dynamic filter management (add/remove from column headers) |

### Plain-Mode Global Search

The plain grid toolbar includes a debounced global search that visually narrows the rows already returned by ACE. It searches formatted display text across visible columns before NITRO's row display limit, so matches beyond the first rendered batch are included. Existing per-column ACE filters run first, and global search narrows their result without changing the ACE filter specification or rerunning grouping, pivoting, aggregation, sorting, or data acquisition.

The feature is intentionally visual-only and plain-mode-only. It is hidden and cleared in grouped or pivoted output, and it does not change ACE counts, aggregates, CSV exports, clipboard exports, preferences, or other consumers of the underlying view. Custom cell renderers can provide exact searchable display text through `TableColumn.getSearchText`.

### Table Renderers

| Component | Description |
|-----------|-------------|
| `TableRenderer` | Selects sub-renderer based on data mode (plain / group-detail / group-summary / pivot) |
| `PlainTable` | Flat table with column resize, reorder, sticky headers, context menu, sort, keyboard nav, row selection, zebra striping, row virtualization |
| `GroupDetailTable` | Grouped view with collapsible headers, per-group aggregates, two-row sub-column headers |
| `GroupSummaryTable` | One-row-per-group summary with aggregate values |
| `PivotTable` | Pivot matrix of row-values × column-values with aggregate cells |
| `HeaderContextMenu` | Column header context menu (right-click or Shift+F10), keyboard-operable |

#### Keyboard navigation

Every table renderer implements the [WAI-ARIA grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) through `useGridNavigation` (`features.keyboardNav`, on by default). The table is a single Tab stop; the focused cell gets a visible focus ring.

| Key | Action |
|-----|--------|
| Arrow keys, `j` / `k` | Move one cell (left/right mirror in right-to-left layouts) |
| Home / End | First / last cell in the row |
| Ctrl+Home / Ctrl+End | First / last cell in the grid |
| PageUp / PageDown | Move by one visible page of rows |
| Enter | Header: sort (Shift adds to the sort). Body: drill down on aggregate cells, move into the cell's control, or activate the row |
| Space | Toggle the row checkbox (checkbox selection) or group; otherwise activate the row |
| F2 | Move focus into the cell's controls; Tab cycles them, Escape or F2 returns to the cell |
| Alt+ArrowDown | Open the column filter (header) |
| Shift+F10 / Menu key | Open the column context menu (header), or the row menu (body cell, when enabled) |
| Ctrl/Cmd+C | Copy the focused body cell, or the selected rows when its row is in a multi-row or checkbox selection |
| Enter / F2 / typing | Edit the focused cell, when its column is `editable` (see Inline editing) |
| Escape | Clear the row selection (plain table) |
| Tab / Shift+Tab | Leave the grid |

Moving to another row in the plain table makes it the active row and selects it (Shift extends the selection; checkbox mode only moves the active row).

#### Row virtualization

A plain table with more rows than one "Show More" batch (`limit.limit`, 100 by default) renders only the rows in or near the viewport, instead of adding rows in batches, so tens of thousands of rows scroll smoothly (`features.virtualize`: `'auto'` by default, `true` always, `false` keeps "Show More"). It uses [`@tanstack/react-virtual`](https://tanstack.com/virtual):

- Spacer rows (`tr[data-wcdv-spacer]`, hidden from assistive technology and skipped by keyboard navigation) stand in for the rows that aren't rendered, so the scrollbar covers every row. `aria-rowcount` and each row's `aria-rowindex` stay absolute.
- Rows are measured as they render, so wrapped rows and expanded detail rows can be any height. The table scrolls in its container when it has a fixed `height`, and with the page otherwise.
- Arrow keys, PageUp/PageDown and Ctrl+Home/End reach rows that aren't rendered, and `scrollToRow` scrolls to any row. The active, focused and editing rows stay rendered while scrolled away.
- The browser's own find (Ctrl+F) and printing only see the rendered rows; the grid's search filters every row.

When rows are clipped to one line (`rowMode: 'clipped'`), a virtualized table also renders only the columns in or near the horizontal viewport (`features.virtualizeColumns`, on by default; `false` renders every column), so wide tables scroll as smoothly as narrow ones:

- The header renders every column, so it alone sets the column widths; clipped cells don't size their column, so the widths don't change as columns render. Wrapped rows always render every column, because a row's height depends on all of its cells.
- Spacer cells (`td[data-wcdv-col-spacer]`, hidden from assistive technology) span the columns that aren't rendered. Body cells then carry `aria-colindex`, and the table's `aria-colcount` counts every column.
- Pinned columns always render. Arrow keys and Home/End reach columns that aren't rendered, and the focused and editing columns stay rendered while scrolled away.

### Dialogs

| Component | Description |
|-----------|-------------|
| `ColumnConfigDialog` | Column order, visibility, display names, per-column flags with drag-and-drop reordering |
| `TemplateEditorDialog` | Edit Handlebars/Squirrelly templates for plain, grouped, and pivot modes |
| `DebugDialog` | Live debug info in 4 tabs (Source, View, Grid, Prefs) with collapsible JSON sections |
| `GridTableOptionsDialog` | Cell display-format template customization |
| `GroupFunctionDialog` | Group function selector with categorized buttons |
| `PerspectiveManagerDialog` | Perspective CRUD — JSON inspector, create/rename/delete |

### Toolbars

| Component | Description |
|-----------|-------------|
| `PlainToolbar` | Auto show-more, show all, columns, templates, row mode, auto resize |
| `GroupToolbar` | Group mode toggle, total row, expand all, pin groups |
| `PivotToolbar` | Show totals, pin groups, hide zero values, templates |
| `PrefsToolbar` | Perspective reset, back/forward, dropdown, pinned shortcuts, save/rename/delete |

---

## Adapter Layer

The adapter layer bridges the legacy `wcdatavis` data-processing objects into React without modifying the original code.

| Module | Purpose |
|--------|---------|
| `EventBridge` | Converts `mixinEventHandling` pub/sub (`.on`/`.off`/`.fire`) to React hooks: `useDataVisEvent()`, `useDataVisEvents()` |
| `useSource()` | Wraps `Source` construction and data fetching with reactive state |
| `useView()` | Wraps `ComputedView` lifecycle — sorting, filtering, grouping, pivoting, aggregation |
| `usePrefs()` | Wraps `Prefs` for perspective management (reset, history, CRUD) |
| `formatCellValue()` | Bridges `types.js` formatters to React-safe output |
| `compareValues()` | Type-aware comparison for client-side sorting |
| `adaptGroupFunctionRegistry()` | Converts legacy group function registry to React `GroupFunction[]` |
| `ordMapToColumnConfigs()` | Converts `OrdMap<FieldColConfig>` to React `ColumnConfig[]` |

### Adapter Rules

1. **No jQuery in new UI code** — all DOM is React-owned
2. **Event bridge** — legacy event system maps to React callbacks and hooks
3. **Data hooks** — `useSource()` and `useView()` expose reactive state
4. **Type formatting** — reuses `types.js` formatters, converting HTML output to React elements where needed
5. **i18n** — reuses `trans()` directly via `TransContext`

---

## Data Sources

`DataVisNitroSource` loads the rows; `DataVisNitroGrid` inside it renders them.

| `type` | Rows come from |
|--------|----------------|
| `data` | The `data` prop (an array of row objects). A new array re-runs the view |
| `function` | `fetch()`, which returns the rows or a promise of them (e.g. a Meteor method). Called when the view first needs data and on each `refresh()` |
| `http` | A `url` returning JSON, XML or CSV |
| `local` | A `window` global named by `varName` |
| `file` | A file the user picks |

```tsx
<DataVisNitroSource type="data" data={companies} rowId="id" name="Companies">
  <DataVisNitroGrid columns={columns} features={{ rowSelection: 'checkbox' }} />
</DataVisNitroSource>

<DataVisNitroSource
  type="function"
  fetch={() => Meteor.callAsync('orders.list')}
  typeInfo={[{ field: 'total', type: 'currency' }]}
  rowId="_id"
>
  <DataVisNitroGrid ref={grid} columns={columns} />
</DataVisNitroSource>
// grid.current.refresh() calls fetch again.
```

- `data` and `function` keep the rows out of `window` (unlike `local`), which matters for pages showing PHI and for CSPs that block `blob:` URLs.
- New data (a new `data` array or `refresh()`) re-runs the view and keeps its filters, sort, grouping and scroll position.
- `rowId` (a field name, or a function of the row) gives each row its own id. Without it, rows are identified by position, so when new data reorders the rows the selection can land on different rows. Ids must be unique.
- `typeInfo` sets field types (`string`, `number`, `currency`, `date`, `datetime`, `time`); fields it doesn't list get a type inferred from their values.

## Perspective Persistence

Perspectives live in a datavis-ace `Prefs` instance, which saves through a backend. Without configuration that is `localStorage`. To store perspectives somewhere else — a server, with sharing — implement a `PerspectiveStore` and register it ([`src/prefs/`](src/prefs/README.md)):

```tsx
import { Prefs } from 'datavis-ace';
import { registerPerspectiveStore, type PerspectiveStore } from '@mieweb/datavis';

const store: PerspectiveStore = {
  list: (gridKey) => api.listViews(gridKey),          // the user's private + shared records
  save: (gridKey, record) => api.saveView(gridKey, record),
  remove: (gridKey, id) => api.deleteView(gridKey, id),
  getCurrentId: (gridKey) => api.getCurrentView(gridKey),
  setCurrentId: (gridKey, id) => api.setCurrentView(gridKey, id),
  canWrite: (record) => record.ownerId === me.id || me.isAdmin,
  canShare: (visibility) => visibility === 'team' || me.isAdmin,
};

const type = registerPerspectiveStore({
  store,
  defaults: [{ id: 'all', name: 'All companies', config: {}, isDefault: true }],
  persistFilters: false, // keep filter values (possible PHI) out of the store
});
const prefs = new Prefs('companies', null, { backend: { type } });
view.setPrefs(prefs);
// <DataVisNitroGrid prefs={prefs} />
```

- **Records** carry `visibility` (`private` / `team` / `everyone`), `ownerId`, `teamId`, `isDefault`, `isSystem` and `overridesId`.
- **Shipped defaults** (`defaults`) are system perspectives for everyone. A store record with the same id customises one; users who can't edit it get a private *Customized* copy with **Reset to default**.
- **Shared perspectives** are read-only unless `canWrite` allows it; edits become the user's private copy. Users share their own perspectives through the **Sharing** menu when `canShare` allows.
- **Opening perspective**: the user's last selection, else the most specific `isDefault`.
- `createLocalPerspectiveStore()` provides the same behaviour (minus sharing) on `localStorage`.

---

## Controlling the Grid from Page Code

`DataGrid` and `DataVisNitroGrid` accept a `ref` to a `DataGridHandle`, plus change callbacks, so page code can drive the grid — toolbar bulk actions, saved views, a column picker — the way AG Grid's `gridApi` is used:

```tsx
import { useRef } from 'react';
import { DataVisNitroGrid, type DataGridHandle } from '@mieweb/datavis';

const grid = useRef<DataGridHandle>(null);

<DataVisNitroGrid
  ref={grid}
  features={{ rowSelection: 'checkbox' }}
  defaultSort={[{ field: 'createdAt', direction: 'desc' }]}
  onSelectedRowsChange={(rows) => setSelectedIds(rows.map((r) => r.id))}
  onSortChange={(sort) => saveSort(sort)}
  onColumnStateChange={(state) => debouncedSaveColumns(state)}
/>;

// Bulk action, then reload and clear the selection.
await archive(grid.current!.getSelectedRows().map((r) => r.id));
grid.current!.clearSelection();
grid.current!.refresh();

// Apply a saved view.
grid.current!.applyColumnState(view.columnState);
grid.current!.setSort(view.sort);
grid.current!.scrollToRow(0, 'top');
```

| Handle method | Does |
|---|---|
| `getSelectedRows()` | Data of the selected rows, including rows currently filtered out |
| `selectRows(predicate)` / `clearSelection()` | Replace the selection |
| `getSort()` / `setSort(sort)` | Read or replace the sort (`[]` clears it) |
| `getColumnState()` / `applyColumnState(state, { applyOrder })` | Column order, `hidden`, `pinned`, `width`. Listed columns take the given state (and lead, in order, unless `applyOrder: false`); others keep theirs; unknown fields are ignored; pinned columns stay first |
| `setColumnsVisible(fields, visible)` | Show or hide columns, including columns declared `visible: false` |
| `scrollToRow(index, align)` | Scroll a row of the current order into view (`top` / `center` / `bottom` / `nearest`), revealing more rows if needed |
| `autoSizeColumns(fields?)` | Fit columns (all visible ones by default) to their rendered header and cells, within each column's `minWidth`/`maxWidth` |
| `refresh()` | Re-fetch from the source and re-run the view; the selection is kept for rows that keep their id |

- The handle is stable: it can be kept (in a ref or context) and always acts on the current state. Calls made in the same tick build on each other.
- The callbacks fire for changes made by the user and by the handle. `onColumnStateChange` covers move, resize, hide/show and pin.
- `defaultSort` is applied once, when the view (or its perspective) has no sort of its own.
- A column's `compare(a, b)` (given whole rows) sorts that column in plain mode, for orders that aren't alphabetical or numeric.
- Widths are preferred widths, as with a drag resize; the table still fills its container.

---

## Cell, Header and Row Options

Per-column options on `TableColumn`, and row and empty-state options on `DataVisNitroGrid` / `TableRenderer`, for what AG Grid does with cell renderers, tooltip components, header components, `getRowClass` and no-rows overlays:

```tsx
const columns: TableColumn[] = [
  {
    field: 'name',
    header: 'Name',
    renderCell: (value, row) => <CompanyLink id={row.id}>{String(value)}</CompanyLink>,
    tooltip: (_value, row) => (row.latestNote ? <LatestNoteCard note={row.latestNote} /> : null),
  },
  {
    field: 'lifecycleStage',
    header: 'Lifecycle stage',
    renderHeader: (column) => <BrandHeader brand="webchart">{column.header}</BrandHeader>,
    description: 'Stage from the WebChart CRM',
  },
];

<DataVisNitroGrid
  columns={columns}
  getRowClassName={(row) => (row.data.daysOpen >= 7 ? 'border-l-4 border-l-red-500' : undefined)}
  emptyState={({ filtered }) => (filtered ? <NoMatches /> : <NoCompaniesYet />)}
/>;
```

| Option | Where | Does |
|---|---|---|
| `renderCell(value, row, column)` | column | Renders the column's cells, ahead of the grid's `formatCell` |
| `formatCell(value, row, column)` | grid | Renders any cell. Returning `undefined` (from it or `renderCell`) keeps the default formatted, search-highlighted cell |
| `tooltip(value, row, column)` | column | Cell tooltip, after a short hover or at once on keyboard focus. Strings use the `@mieweb/ui` Tooltip bubble; elements render without the bubble so they can draw their own card. `null` / `''` for none |
| `renderHeader(column)` | column | Header content in place of the `header` text. Sort, filter, resize and the column menu keep working, and `header` still names the column |
| `description` | column | Header help text: a header tooltip, and the header's accessible description |
| `getRowClassName(row)` / `getRowStyle(row)` | grid | Class names / inline style for a data row (plain and grouped detail rows) |
| `emptyState` | grid | Replaces "No data to display". A function receives `{ filtered }` (filters or the global search are narrowing the rows) |
| `getRowContextMenuItems(context)` | grid | Row menu on right-click or Shift+F10. `context` has `row`, `column`, `copyRows` and `defaultItems` (Copy, Copy with headers). Return `null` or `[]` to keep the browser's menu |
| `features.rowContextMenu` | grid | Row menu with just Copy and Copy with headers (on by default when `getRowContextMenuItems` is given) |
| `features.clipboard` | grid | Ctrl/Cmd+C copy (default on) |

- Tooltips, `renderHeader`, `description`, `emptyState`, the row menu and copy apply to the plain table.
- Copy acts on the cell, or on every selected row (in display order, including rows not rendered yet) when the cell's row is checked or part of a multi-row selection. Rows are copied as tab-separated text of the visible columns, using each column's `getSearchText` or formatted value; copies are announced to screen readers. Right-clicks on links and form fields keep the browser's menu.
- The table shares one tooltip between its cells, so tooltip callbacks run only for the hovered or focused cell.
- Double-click a column's resize handle to fit it to its content (header included); `autoSizeColumns` does the same from page code. Only rendered rows are measured.
- `DataVisNitroSource` takes a `name`, used in the engine's log messages; without one the engine warns on every mount.
- The plain table's scroll container has the `wcdv-table-scroll` class for host styling, such as always-visible scrollbars.

### Inline editing

```tsx
const columns: TableColumn[] = [
  { field: 'name', header: 'Name', editable: true, validate: (v) => (String(v ?? '').trim() ? null : 'Name is required') },
  { field: 'industry', header: 'Industry', editable: true, editor: 'select', editorParams: { options, allowEmpty: true } },
  { field: 'notes', header: 'Notes', editable: (row) => !row.locked, editor: 'textarea', editorPopup: true },
  { field: 'tier', header: 'Tier', editable: true, editor: MyTierEditor }, // AG Grid-style React editor
];

<DataVisNitroGrid
  columns={columns}
  features={{ editTrigger: 'click' }}
  onCellEdit={async ({ row, field, newValue }) => {
    await api.update(row.data.id, { [field]: newValue }); // reject to revert the cell
    refreshRows();
  }}
/>;
```

| Option | Where | Does |
|---|---|---|
| `editable` | column | `true`, or a function of the row, makes cells editable |
| `editor` | column | `'text'` (default), `'number'`, `'textarea'`, `'select'` (`options`, `allowEmpty`, `emptyLabel`, `multiple` in `editorParams`), `'checkbox'`, `'date'`, or a component |
| `editorParams` / `editorPopup` | column | Props for the editor, and showing it in a popup over the cell (as AG Grid's `cellEditorParams` / `cellEditorPopup`) |
| `validate(value, row)` | column | Return a message to keep the editor open (Enter/Tab) or drop the change (leaving the cell) |
| `onCellEdit(change)` | grid | Save `{ row, column, field, oldValue, newValue }`. While a returned promise is pending the cell shows the new value; if it rejects the cell reverts and shows the error |
| `features.editTrigger` | grid | `'doubleClick'` (default) or `'click'` (as AG Grid's `singleClickEdit`) |

- Enter, F2 or typing a character starts editing a focused cell (typing replaces the value; Backspace/Delete starts empty). Enter saves, Tab / Shift+Tab save and move to the next / previous editable cell, Escape cancels, and leaving the cell saves.
- A component editor receives `value`, `row`, `column`, `onValueChange(value)`, `stopEditing(cancel?)`, `eventKey` and `editorParams` — the shape of AG Grid's React cell editors.
- A saved value shows until the row's data object is replaced, so update the source (and refresh) after saving. Save errors and validation messages are announced to screen readers.
- Inline editing applies to the plain table.

---

## Internationalization (i18n)

Translations are stored as tab-separated key/value pairs in TSV files. The English source of truth is `src/i18n/en-US.tsv`.

**Supported locales:** en-US, es-MX, fr-FR, id-ID, nl-NL, pt-BR, ru-RU, th-TH, vi-VN, zh-Hans-CN

Components use the `useTranslation()` hook which provides a `t(key, ...args)` function. The default returns `''` for unknown keys so the `t(KEY) || 'Fallback'` pattern works throughout.

```bash
# Check all i18n keys are defined
npm run lint:i18n

# Auto-append missing keys with fallback text
npm run lint:i18n:update
```

The i18n lint script (`scripts/check-i18n-keys.mjs`) uses the TypeScript compiler API to walk `src/` and extract all `t()`/`trans()` calls, then compares against keys defined in the TSV.

---

## Aggregation Functions

The grid supports 8 aggregate functions that compute per-group values in grouped table mode:

| Function | Label | Description |
|----------|-------|-------------|
| `sum` | Sum | Numeric sum |
| `avg` | Average | Arithmetic mean |
| `count` | Count | Row count (no field required) |
| `counta` | Count Values | Count of non-null/non-empty values |
| `countu` | Count Unique | Count of distinct non-null/non-empty values |
| `min` | Min | Minimum value |
| `max` | Max | Maximum value |
| `list` | Unique Values | Comma-separated unique non-empty values |

Aggregate values appear in group header rows, aligned under matching column headers with a two-row sub-column layout (e.g., `Salary → SUM | AVG`).

---

## Demo App

The demo (`src/main.tsx`) provides three tabbed example grids with mock data:

| Tab | Rows | Columns | Description |
|-----|------|---------|-------------|
| Simple | 8 | 8 | Employee directory |
| Wide (50 columns) | 20 | 50 | Contact + appointment + location data |
| Large (5K rows) | 5,000 | 33 | Financial ledger + inventory |

Start the demo with `npm run dev` and open http://localhost:5173.

---

## Storybook

Interactive component catalog with stories for all major components:

| Story | Components |
|-------|-----------|
| DataGrid | Full grid with mock data |
| ControlPanel | Group/Pivot/Aggregate controls |
| DetailSlider | Row detail slide-in panel |
| Dialogs | All 6 dialog components |
| FilterBar | Filter widgets for all column types |
| TableRenderer | Plain, grouped, and pivot table modes |

Start Storybook with `npm run storybook` and open http://localhost:6006.

---

## Rewrite Status

The rewrite follows a phased approach documented in [v0-rewrite-plan.md](v0-rewrite-plan.md).

| Phase | Description | Status |
|-------|-------------|--------|
| 0 | Scaffold & adapter layer | ✅ Complete |
| 1 | Grid shell (DataGrid, Toolbar, Slider, LoadingOverlay) | ✅ Complete |
| 2 | Filters & Control Panel | ✅ Complete |
| 3 | Dialog components (6 dialogs) | ✅ Complete |
| 4 | Table renderer (plain, grouped, pivot) | ✅ Complete |
| 5 | Graph shell (Chart.js wrapper) | Planned |
| 6 | Polish & integration | In progress |

Additional features landed post-Phase 4: sorting end-to-end, client-side filtering, i18n lint guard, accessibility audit (ARIA labels, keyboard nav, focus management), group-by with aggregates.

---

## License

[MIT](LICENSE) — Copyright (c) 2025 Medical Informatics Engineering, Inc.
