import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Building2, Download, Pencil, Trash2 } from 'lucide-react';
import {
  DataVisNitroContext,
  DataVisNitroGrid,
  DataVisNitroSource,
  GridAssistant,
  LanguageSelector as DataVisNitroLanguageSelector,
  registerPerspectiveStore,
  type DataGridHandle,
  type DataVisNitroColumn,
  type DataVisNitroGridProps,
  type CellEditChange,
  type ContextMenuItem,
  type EmptyStateContext,
  type RowContextMenuContext,
  type GridAssistantColumn,
  type PerspectiveRecord,
  type PerspectiveStore,
  type PrefsInstance,
  type RowData,
  type TableColumn,
  type TableRow,
} from '@mieweb/datavis';
import { Prefs } from 'datavis-ace';

// datavis-ace is untyped JS (`Prefs` is built with a runtime `makeSubclass`
// helper), so give it an explicit constructor signature for use below.
const PrefsConstructor = Prefs as unknown as new (
  name: string,
  moduleBindings: unknown,
  opts: Record<string, unknown>
) => PrefsInstance;

const PREFS_STORAGE_KEY = 'mieweb-ui-storybook:datavis-prefs';
// Pinned-perspective names are stored by DataVis under a key derived from the
// Prefs instance name (see PinnedPerspectivePills getStorageKey).
const PINNED_STORAGE_KEY =
  'mieweb-datavis:pinned-perspectives:mieweb-ui-storybook:employees';

// Clears saved perspectives in automated runs (test runner, visual
// regression) so stories render deterministically, while keeping
// localStorage persistence for normal browsing. localStorage access
// can throw in restricted contexts, so fall back to defaults quietly.
const clearSavedPerspectives = () => {
  try {
    if (typeof navigator !== 'undefined' && navigator.webdriver) {
      window.localStorage.removeItem(PREFS_STORAGE_KEY);
      window.localStorage.removeItem(PINNED_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable — the story just renders its defaults.
  }
  return {};
};

const EMPLOYEE_COLUMNS = [
  'id',
  'name',
  'email',
  'department',
  'status',
  'start_date',
  'manager',
];

const meta: Meta<typeof DataVisNitroGrid> = {
  id: 'grids-datavis-nitro',
  title: 'Components/Grids/DataVis NITRO',
  component: DataVisNitroGrid,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: `> **Tables and data grids start with DataVis NITRO.** Use \`Table\` only for a few static rows the user will not sort, filter, page or export. Never hand-roll grid features on a plain table; \`AGGrid\` is deprecated.

Source: [mieweb/datavis](https://github.com/mieweb/datavis) (\`@mieweb/datavis\`), built on the [mieweb/wcdatavis](https://github.com/mieweb/wcdatavis) DataVis ACE engine (\`datavis-ace\`).

### What it's for

Browsing, sorting, filtering, grouping and exporting record sets without writing grid logic. \`<DataVisNitroSource>\` creates a datavis source/view pair (HTTP, local array or file) and \`<DataVisNitroGrid>\` renders that view through DataVis NITRO's React \`DataGrid\`. Column menus, pinned columns, aggregates and saved perspectives come from the engine, so a product gets the same grid behaviour everywhere.

### Use it when

- Users need to browse or work with records: any list that may grow, be sorted, filtered or exported.
- You would otherwise hand-roll sorting, filtering or column menus on top of a plain \`<table>\`.
- Row actions are needed: render a \`RowActionToolbar\` with \`group="grid"\` from \`formatCell\`.

### Don't use it when

- The data is a handful of static rows shown for reading (a summary block, a definition list) — use \`Table\`.
- You need a chart rather than rows — use \`DataVisNitroGraph\` on the same source, or \`Sparkline\` for an inline strip.
- The rows are a conversation (care-team messages, a support log) that users read in order — render the same plain view with [DataVisNitroChat](?path=/docs/grids-datavis-chat--docs), optionally as a toggle beside the grid.
- You're on a size-critical surface that must never load the grid engine — NITRO is a heavy opt-in chunk behind the \`@mieweb/ui/datavis\` entry (\`@mieweb/datavis\` and \`recharts\` are bundled in; \`datavis-ace\` is a dependency), so import it only where a grid is actually rendered.

### Example

\`\`\`tsx
import { DataVisNitroGrid, DataVisNitroSource } from '@mieweb/ui/datavis';

<DataVisNitroSource type="http" url="/api/employees">
  <DataVisNitroGrid
    columns={['name', 'department', 'status']}
    onRowClick={(row) => openEmployee(row.id)}
  />
</DataVisNitroSource>
\`\`\`

The source owns the data lifecycle; the grid is presentational. Keep application state (selected id, route) in the host and react to \`onRowClick\` / \`onSelectionChange\`.

### Limitations

- **Keyboard:** each table (plain, grouped and pivot) follows the WAI-ARIA grid pattern and is a single Tab stop. Arrow keys (or \`j\`/\`k\`) move between cells; Home/End and Ctrl+Home/End jump to row or grid ends; PageUp/PageDown move a page of rows. On a header, Enter sorts (Shift+Enter adds to the sort), Alt+ArrowDown opens the column filter and Shift+F10 the column menu. On a body cell, Shift+F10 opens the row menu when one is enabled, and Ctrl/Cmd+C copies the cell (or the selected rows). On a row, Enter drills down, activates the row or enters the cell's control, and Space toggles the row checkbox or group. F2 moves into a cell's controls; Escape returns to the cell. Controls you render with \`formatCell\` stay in the Tab order, so keep each row's actions in one cell.
- **Theming:** the grid follows the active brand and dark mode through the DataVis colour scheme; per-cell styling goes through a column's \`renderCell\` or \`formatCell\`, per-row styling through \`getRowClassName\` / \`getRowStyle\`.
- **\`formatCell\` and \`renderCell\` return \`undefined\` for cells they don't handle** — those cells keep the default formatting and search highlighting.
- **Cell tooltips, custom headers, column descriptions, \`emptyState\` and inline editing** apply to the plain table, not grouped or pivoted output.
- Saved perspectives persist in \`localStorage\` only on trusted workstations; public kiosks keep them in memory until refresh.
- **Large plain tables** render only the rows near the viewport (see Large Dataset), and with clipped rows only the columns near it too; the browser's find (Ctrl+F) and printing only see rendered rows and columns, while the grid's search filters every row. \`features.virtualize: false\` keeps "Show More"; \`features.virtualizeColumns: false\` renders every column.
- Renders inline (no portal); the host controls height and scrolling.`,
      },
    },
    catalog: {
      entry: '@mieweb/ui/datavis',
      peers: [],
      relationships: [
        {
          type: 'alternative to',
          target: 'views-listview',
          why: 'ListView is a read-down layout of the same records; NITRO whenever they must be sorted, filtered, paged or exported.',
        },
        {
          type: 'alternative to',
          target: 'grids-table',
          why: 'Table is for a few static rows; NITRO whenever users browse, sort, filter or export records.',
        },
        {
          type: 'alternative to',
          target: 'encounter-orders-webchartreportviewer',
          why: 'NITRO is the interactive grid for sorting, grouping and pivoting a dataset; WebChartReportViewer picks a backend-run report and shows its rows in a static Table.',
        },
        {
          type: 'alternative to',
          target: 'grids-datavis-chat',
          why: 'DataVisNitroChat reads the same plain view as a read-only, time-ordered conversation; NITRO when users sort, filter or export.',
        },
        {
          type: 'composes with',
          target: 'grids-datavis-nitro-graph',
          why: 'Both render the same DataVisNitroSource; switch between rows and a chart without refetching.',
        },
        {
          type: 'composes with',
          target: 'actions-rowactiontoolbar',
          why: 'Render per-row actions inside a grid cell with group="grid" so they reveal on row hover.',
        },
        {
          type: 'composes with',
          target: 'data-display-filtersummarybar',
          why: 'FilterSummaryBar above the grid shows filtered-of-total counts for host-side filters and search, with one Clear all.',
        },
        {
          type: 'supersedes',
          target: 'deprecated-aggrid',
          why: 'AGGrid is deprecated; NITRO ships brand theming and perspectives without the ag-grid peers.',
        },
        {
          type: 'supersedes',
          target: 'deprecated-aggrid-enhanced',
          why: 'The enhanced cell renderers are covered by formatCell and the engine column types.',
        },
      ],
    },
  },
  tags: ['autodocs', 'scope:general-purpose', 'maturity:stable'],
  decorators: [
    (Story) => (
      <div style={{ padding: '1rem' }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;

type Story = StoryObj<typeof DataVisNitroGrid>;

type DefaultArgs = DataVisNitroGridProps & {
  perspectives?: boolean;
};

export const Default: StoryObj<DefaultArgs> = {
  args: {
    perspectives: true,
  },
  argTypes: {
    perspectives: {
      control: 'boolean',
      description:
        'Enable the perspective variant: binds a `Prefs` module so the "Main Perspective" toolbar renders. Persistence follows the public kiosk / trusted workstation toolbar setting. See the With Perspectives story for details.',
    },
  },
  loaders: [clearSavedPerspectives],
  render: ({ perspectives }, { globals }) => {
    const grid = {
      title: 'Employees',
      columns: EMPLOYEE_COLUMNS,
      height: '420px',
    };
    return (
      <DataVisNitroSource type="http" url="/sample-data.json">
        {perspectives ? (
          <PerspectivesGrid
            {...grid}
            trustedDevice={globals.device === 'trusted'}
          />
        ) : (
          <DataVisNitroGrid {...grid} />
        )}
      </DataVisNitroSource>
    );
  },
};

export const WithControls: Story = {
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Employee Management"
        columns={[
          'id',
          'name',
          'email',
          'department',
          'status',
          'start_date',
          'manager',
        ]}
        mode="full"
        showControls
        debug
        height="480px"
        features={{
          columnResize: true,
          columnReorder: true,
          stickyHeaders: true,
          zebraStripe: true,
          keyboardNav: true,
          headerContextMenu: true,
        }}
      />
    </DataVisNitroSource>
  ),
};

export const LocalizedGrid: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'The public `DataVisNitroLanguageSelector` exposes the same locale picker as the standalone demo. Its selected locale updates translated DataVis labels, while the grid `locale` prop localizes date, number, and currency formatting.',
      },
    },
  },
  render: () => {
    const LocalizedGridDemo = () => {
      const [locale, setLocale] = useState('es-MX');

      return (
        <div className="space-y-3">
          <div className="flex justify-end">
            <DataVisNitroLanguageSelector
              value={locale}
              onLanguageChange={setLocale}
              className="w-56"
            />
          </div>
          <DataVisNitroSource type="http" url="/sample-data.json">
            <DataVisNitroGrid
              title="Directorio de empleados"
              columns={EMPLOYEE_COLUMNS}
              locale={locale}
              mode="full"
              showControls
              height="480px"
            />
          </DataVisNitroSource>
        </div>
      );
    };

    return <LocalizedGridDemo />;
  },
};

export const Operations: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Passing an `operations` array surfaces the operations palette in the controls region. Each entry has a `label`, optional `icon` and `category`, and a `callback` that receives the current selection context (`ctx.rows`). Use it to wire row actions such as edit, delete, or export.',
      },
    },
  },
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Employees"
        columns={EMPLOYEE_COLUMNS}
        height="420px"
        mode="full"
        showControls
        operations={[
          {
            label: 'Edit',
            category: 'Actions',
            icon: <Pencil className="h-4 w-4" />,
            callback: (ctx) => window.alert(`Edit ${ctx.rows.length} row(s)`),
          },
          {
            label: 'Delete',
            category: 'Actions',
            icon: <Trash2 className="h-4 w-4" />,
            callback: (ctx) => window.alert(`Delete ${ctx.rows.length} row(s)`),
          },
          {
            label: 'Export',
            category: 'Export',
            icon: <Download className="h-4 w-4" />,
            callback: () => window.alert('Exporting…'),
          },
        ]}
      />
    </DataVisNitroSource>
  ),
};

export const DerivedColumns: Story = {
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Auto Derived Columns"
        showControls
        height="480px"
      />
    </DataVisNitroSource>
  ),
};

export const MinimalMode: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Minimal mode hides the title bar and instead overlays a floating hamburger button on the grid (partially transparent, fully opaque on hover). Opening it reveals a menu with the title bar actions (download, copy, refresh, show controls) plus the perspective dropdown and its buttons. Ideal for compact or embedded layouts where the full header would take up too much space. Use the "show controls" action in the menu to reveal the filter/group/pivot/aggregate panels.',
      },
    },
  },
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Employees"
        columns={[
          'id',
          'name',
          'email',
          'department',
          'status',
          'start_date',
          'manager',
        ]}
        minimalMode
        height="420px"
      />
    </DataVisNitroSource>
  ),
};

export const DetailRows: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'New in `@mieweb/datavis` 1.3.0. Passing `renderDetailRow` adds a leading disclosure-toggle column to the plain table. Expanding a row inserts a full-width detail row rendered by the callback — ideal for drill-in content such as notes, documents, or summaries. The callback receives the row and can render any React content.',
      },
    },
  },
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Employees"
        columns={EMPLOYEE_COLUMNS}
        height="480px"
        renderDetailRow={(row) => (
          <div className="text-sm text-gray-600 dark:text-neutral-300">
            <div className="font-medium text-gray-900 dark:text-neutral-100">
              {String(row.data.name)}
            </div>
            <p>
              {String(row.data.name)} works in {String(row.data.department)} as{' '}
              {String(row.data.status)}, reporting to {String(row.data.manager)}
              . Started on {String(row.data.start_date)}. Contact:{' '}
              {String(row.data.email)}.
            </p>
          </div>
        )}
      />
    </DataVisNitroSource>
  ),
};

export const ExpandAllDetailRows: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'New in `@mieweb/datavis` 1.3.0. The `detailRowsExpanded` prop drives expand-all / collapse-all across every detail row. Changing the value overrides individual toggles; leave it `undefined` for per-row control only. Here a button toggles the value so all detail rows open or close at once.',
      },
    },
  },
  render: () => {
    const AllDetailRowsDemo = () => {
      const [expanded, setExpanded] = useState(false);

      return (
        <div>
          <button
            type="button"
            className="mb-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            aria-pressed={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Collapse all details' : 'Expand all details'}
          </button>
          <DataVisNitroSource type="http" url="/sample-data.json">
            <DataVisNitroGrid
              title="Employees"
              columns={EMPLOYEE_COLUMNS}
              height="480px"
              detailRowsExpanded={expanded}
              renderDetailRow={(row) => (
                <div className="text-sm text-gray-600 dark:text-neutral-300">
                  <div className="font-medium text-gray-900 dark:text-neutral-100">
                    {String(row.data.name)}
                  </div>
                  <p>
                    {String(row.data.department)} · {String(row.data.status)} ·
                    manager {String(row.data.manager)}
                  </p>
                </div>
              )}
            />
          </DataVisNitroSource>
        </div>
      );
    };

    return <AllDetailRowsDemo />;
  },
};

export const TitleActions: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'New in `@mieweb/datavis` 1.3.0. The `titleActions` slot renders custom consumer actions inline in the title bar, alongside the built-in controls. Pass any React node — buttons, menus, or badges — to extend the header without replacing the toolbar.',
      },
    },
  },
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <DataVisNitroGrid
        title="Employees"
        columns={EMPLOYEE_COLUMNS}
        height="440px"
        titleActions={
          <>
            <button
              type="button"
              className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              Add employee
            </button>
            <button
              type="button"
              className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              Export
            </button>
          </>
        }
      />
    </DataVisNitroSource>
  ),
};

const ASSISTANT_COLUMNS: GridAssistantColumn[] = EMPLOYEE_COLUMNS.map(
  (field) => ({
    field,
    header: field,
    type: field === 'id' ? 'number' : 'string',
  })
);

/** Reads the shared view from DataVisNitroContext and connects the assistant to it. */
const ConnectedGridAssistant = () => {
  const view = useContext(DataVisNitroContext);
  if (!view) return null;

  return (
    <GridAssistant
      view={view}
      columns={ASSISTANT_COLUMNS}
      height="480px"
      className="self-start"
    />
  );
};

export const OzwellAssistant: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'New in `@mieweb/datavis` 1.6.0. `<GridAssistant>` is a "Hey Ozwell" chat panel that controls the grid in natural language — sorting, filtering, grouping, pivoting, aggregates, global search, and perspectives — and answers questions about the data ("how many rows are there?", "what is the average of X for department Y?") with exact results computed from the visible rows. It shares the view from `<DataVisNitroSource>` via `DataVisNitroContext`. Requires an Ozwell backend: set `window.__ozwell = { apiKey: "…", baseURL: "…" }` (or `localStorage["ozwellConfig"]`) in the browser console before chatting.',
      },
    },
  },
  render: () => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 24rem',
          gap: '1rem',
        }}
      >
        <DataVisNitroGrid
          title="Employees"
          columns={EMPLOYEE_COLUMNS}
          showControls
          height="480px"
        />
        <ConnectedGridAssistant />
      </div>
    </DataVisNitroSource>
  ),
};

/**
 * Reads the shared view from DataVisNitroContext, binds a Prefs module to it,
 * and passes the module to the grid so the perspective toolbar ("Main
 * Perspective" dropdown, save/reset/history buttons) renders.
 */
const PerspectivesGrid = ({
  trustedDevice,
  ...props
}: DataVisNitroGridProps & { trustedDevice: boolean }) => {
  const view = useContext(DataVisNitroContext);

  const prefs = useMemo(() => {
    if (!view) return null;

    return new PrefsConstructor('mieweb-ui-storybook:employees', null, {
      autoSave: true,
      backend: trustedDevice
        ? {
            type: 'localStorage',
            localStorage: {
              key: PREFS_STORAGE_KEY,
            },
          }
        : { type: 'temporary' },
    });
  }, [view, trustedDevice]);

  useEffect(() => {
    if (!view || !prefs) return;
    view.setPrefs(prefs);
    prefs.prime?.();
  }, [view, prefs]);

  if (!prefs) return null;

  // Pins follow the same device-trust decision as the Prefs backend: public
  // kiosks keep them in memory only.
  return (
    <DataVisNitroGrid
      {...props}
      prefs={prefs}
      persistPinnedPerspectives={trustedDevice}
    />
  );
};

export const WithPerspectives: Story = {
  loaders: [clearSavedPerspectives],
  parameters: {
    docs: {
      description: {
        story:
          'Passing a `prefs` module (a `PrefsInstance` from `datavis-ace`) enables the perspective toolbar: the "Main Perspective" dropdown, save / save-as / reset buttons, and undo/redo history. Perspectives capture the grid configuration (sort, filter, group, pivot, aggregate, column layout). The device toolbar controls persistence: trusted workstations save to `localStorage`, while public kiosks keep perspectives in memory only and discard them on refresh. Create the `Prefs` instance, bind it to the shared view with `view.setPrefs(prefs)`, and pass it to `<DataVisNitroGrid prefs={…}>`. In minimal mode the same toolbar appears inside the hamburger menu.',
      },
    },
  },
  render: (_args, { globals }) => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <PerspectivesGrid
        title="Employees"
        columns={EMPLOYEE_COLUMNS}
        showControls
        height="480px"
        trustedDevice={globals.device === 'trusted'}
      />
    </DataVisNitroSource>
  ),
};

// ── Shared perspectives ───────────────────────────────────────

type DemoRole = 'user' | 'admin';

// Stand-in for a server: perspectives shared with everyone or a team, plus
// each role's private ones. Module scope, so switching role keeps the data.
let demoServerRecords: PerspectiveRecord[] = [
  {
    id: 'newest-hires',
    name: 'Newest hires',
    visibility: 'everyone',
    ownerId: 'admin',
    config: {
      view: { sort: { vertical: [{ field: 'start_date', dir: 'DESC' }] } },
    },
  },
  {
    id: 'engineering-team',
    name: 'Engineering team',
    visibility: 'team',
    teamId: 'engineering',
    ownerId: 'admin',
    config: { view: { sort: { vertical: [{ field: 'name', dir: 'ASC' }] } } },
  },
];
const demoServerCurrent: Partial<Record<DemoRole, string>> = {};

/** A minimal PerspectiveStore; a real host calls its API instead. */
function createDemoPerspectiveStore(role: DemoRole): PerspectiveStore {
  return {
    list: async () =>
      demoServerRecords.filter(
        (r) => r.visibility !== 'private' || r.ownerId === role
      ),
    save: async (_gridKey, record) => {
      const existing = demoServerRecords.find((r) => r.id === record.id);
      const stored = {
        ...record,
        ownerId: existing?.ownerId ?? role,
        updatedAt: new Date().toISOString(),
      };
      demoServerRecords = existing
        ? demoServerRecords.map((r) => (r.id === stored.id ? stored : r))
        : [...demoServerRecords, stored];
      return stored;
    },
    remove: async (_gridKey, id) => {
      demoServerRecords = demoServerRecords.filter((r) => r.id !== id);
    },
    getCurrentId: async () => demoServerCurrent[role] ?? null,
    setCurrentId: async (_gridKey, id) => {
      demoServerCurrent[role] = id;
    },
    // Admins edit shared perspectives in place; users only their own.
    canWrite: (record) => role === 'admin' || record.ownerId === role,
    canShare: (visibility) => role === 'admin' || visibility === 'team',
  };
}

const SharedPerspectivesGrid = ({
  role,
  ...props
}: DataVisNitroGridProps & { role: DemoRole }) => {
  const view = useContext(DataVisNitroContext);

  const prefs = useMemo(() => {
    if (!view) return null;
    const backendType = registerPerspectiveStore({
      store: createDemoPerspectiveStore(role),
      defaults: [
        {
          id: 'all-employees',
          name: 'All employees',
          config: {},
          isDefault: true,
        },
      ],
      persistFilters: false,
    });
    return new PrefsConstructor('mieweb-ui-storybook:shared', null, {
      autoSave: true,
      backend: { type: backendType },
    });
  }, [view, role]);

  useEffect(() => {
    if (!view || !prefs) return;
    view.setPrefs(prefs);
    prefs.prime?.();
  }, [view, prefs]);

  if (!prefs) return null;
  return <DataVisNitroGrid key={role} {...props} prefs={prefs} />;
};

export const SharedPerspectives: StoryObj<
  DataVisNitroGridProps & { role: DemoRole }
> = {
  args: { role: 'user' },
  argTypes: {
    role: {
      control: 'inline-radio',
      options: ['user', 'admin'],
      description:
        'Signed-in role in the demo store. Admins edit shared perspectives in place and share with everyone; users customise shared perspectives privately and share their own with their team.',
    },
  },
  parameters: {
    docs: {
      description: {
        story:
          "Perspectives stored through a host-provided `PerspectiveStore` (`registerPerspectiveStore`), with shipped defaults, perspectives shared with everyone or a team, and each user's private ones. When a user changes a perspective they can't edit, the change is saved as their private copy (tagged *Customized*) and **Reset to default** restores the shared version; admins (`canWrite`) change it for everyone. The **Sharing** menu moves your own perspectives to your team or everyone (`canShare`). `defaults` seeds shipped perspectives, a store record with the same id customises one, and `persistFilters: false` keeps filter values (which may contain PHI) out of the store. `createLocalPerspectiveStore()` gives the same behaviour on top of `localStorage`.",
      },
    },
  },
  render: ({ role }) => (
    <DataVisNitroSource type="http" url="/sample-data.json">
      <SharedPerspectivesGrid
        title="Employees"
        columns={EMPLOYEE_COLUMNS}
        mode="full"
        showControls
        height="480px"
        role={role}
      />
    </DataVisNitroSource>
  ),
};

const STATUS_ORDER = ['Active', 'On Leave', 'Inactive'];

const CONTROLLED_COLUMNS: DataVisNitroColumn[] = [
  'id',
  'name',
  'email',
  'department',
  {
    field: 'status',
    header: 'Status',
    // Workflow order rather than alphabetical.
    compare: (a: RowData, b: RowData) =>
      STATUS_ORDER.indexOf(String(a.status)) -
      STATUS_ORDER.indexOf(String(b.status)),
  },
  'start_date',
  { field: 'manager', header: 'Manager', visible: false },
];

const controlButtonClass =
  'rounded-md border border-gray-300 bg-white px-2.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700';

const ControlledGridDemo = () => {
  const grid = useRef<DataGridHandle>(null);
  const [selectedCount, setSelectedCount] = useState(0);
  const [managerShown, setManagerShown] = useState(false);
  const [message, setMessage] = useState('');

  const archiveSelected = () => {
    const names = grid.current?.getSelectedRows().map((row) => row.name) ?? [];
    setMessage(names.length ? `Archived ${names.join(', ')}` : 'Nothing selected');
    grid.current?.clearSelection();
    grid.current?.refresh();
  };

  const applySavedView = () => {
    grid.current?.applyColumnState([
      { field: 'name', hidden: false, pinned: true, width: 200 },
      { field: 'status', hidden: false, pinned: false },
      { field: 'department', hidden: false, pinned: false },
      { field: 'email', hidden: true, pinned: false },
    ]);
    grid.current?.setSort([{ field: 'status', direction: 'asc' }]);
    grid.current?.scrollToRow(0, 'top');
    setMessage('Applied the “By status” view');
  };

  const toggleManager = () => {
    grid.current?.setColumnsVisible(['manager'], !managerShown);
    setManagerShown(!managerShown);
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={controlButtonClass}
          onClick={() =>
            grid.current?.selectRows((row) => row.status === 'On Leave')
          }
        >
          Select on leave
        </button>
        <button
          type="button"
          className={controlButtonClass}
          disabled={selectedCount === 0}
          onClick={archiveSelected}
        >
          Archive selected ({selectedCount})
        </button>
        <button
          type="button"
          className={controlButtonClass}
          onClick={applySavedView}
        >
          Apply saved view
        </button>
        <button
          type="button"
          className={controlButtonClass}
          aria-pressed={managerShown}
          onClick={toggleManager}
        >
          Show manager
        </button>
        <button
          type="button"
          className={controlButtonClass}
          onClick={() => grid.current?.scrollToRow(49, 'center')}
        >
          Scroll to last row
        </button>
      </div>
      <p
        className="mb-2 min-h-5 text-sm text-gray-600 dark:text-neutral-300"
        role="status"
      >
        {message}
      </p>
      <DataVisNitroSource type="http" url="/sample-data.json">
        <DataVisNitroGrid
          ref={grid}
          title="Employees"
          columns={CONTROLLED_COLUMNS}
          height="440px"
          features={{ rowSelection: 'checkbox' }}
          defaultSort={[{ field: 'name', direction: 'asc' }]}
          onSelectedRowsChange={(rows) => setSelectedCount(rows.length)}
          onColumnStateChange={(state) =>
            setManagerShown(
              state.some((entry) => entry.field === 'manager' && !entry.hidden)
            )
          }
        />
      </DataVisNitroSource>
    </div>
  );
};

export const ControlledFromPageCode: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Page code drives the grid through a `ref` (`DataGridHandle`) and change callbacks, as a toolbar or saved-view picker would. **Select on leave** calls `selectRows`; **Archive selected** reads `getSelectedRows()`, then calls `clearSelection()` and `refresh()`; **Apply saved view** calls `applyColumnState` (order, pinned, width, hidden), `setSort` and `scrollToRow(0, \'top\')`; **Show manager** calls `setColumnsVisible` on a column declared `visible: false`. `onSelectedRowsChange` keeps the count current, and `onColumnStateChange` reports column changes made in the grid too. The Status column sorts in workflow order through its `compare` function, and `defaultSort` sets the initial order.',
      },
    },
  },
  render: () => <ControlledGridDemo />,
};

const StatusCard = ({ row }: { row: RowData }) => (
  <div className="w-64 rounded-lg border border-gray-200 bg-white p-3 text-left text-sm text-gray-700 shadow-lg dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-neutral-400">
      {String(row.status)}
    </p>
    <p className="mt-1 font-medium text-gray-900 dark:text-white">
      {String(row.name)}
    </p>
    <p className="mt-1">
      Reports to {String(row.manager)}. Contact {String(row.email)} before
      assigning new work.
    </p>
  </div>
);

const TOOLTIP_COLUMNS: TableColumn[] = [
  { field: 'id', header: 'ID', width: 70 },
  {
    field: 'name',
    header: 'Name',
    tooltip: (_value, row) => String(row.email),
  },
  {
    field: 'department',
    header: 'Department',
    renderHeader: (column) => (
      <span className="flex min-w-0 items-center gap-1.5">
        <Building2 className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
        <span className="truncate">{column.header}</span>
      </span>
    ),
  },
  {
    field: 'status',
    header: 'Status',
    description: 'Employment status from HR. Hover an Inactive or On Leave status for details.',
    tooltip: (value, row) => (value === 'Active' ? null : <StatusCard row={row} />),
  },
  {
    field: 'start_date',
    header: 'Start date',
    description: 'First day on payroll',
  },
  { field: 'manager', header: 'Manager', width: 80 },
];

const TooltipsAndHeadersDemo = () => {
  const grid = useRef<DataGridHandle>(null);
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={controlButtonClass}
          onClick={() => grid.current?.autoSizeColumns()}
        >
          Fit all columns
        </button>
        <span className="text-sm text-gray-600 dark:text-neutral-300">
          or double-click a column&apos;s right edge
        </span>
      </div>
      <DataVisNitroSource type="http" url="/sample-data.json" name="Employees">
        <DataVisNitroGrid
          ref={grid}
          title="Employees"
          columns={TOOLTIP_COLUMNS}
          height="440px"
          // Only the ID column is formatted here; `undefined` keeps the
          // default rendering for every other column.
          formatCell={(value, _row, column) =>
            column.field === 'id' ? `E-${String(value).padStart(3, '0')}` : undefined
          }
        />
      </DataVisNitroSource>
    </div>
  );
};

export const CellTooltipsAndHeaders: Story = {
  name: 'Cell Tooltips and Headers',
  parameters: {
    docs: {
      description: {
        story:
          "Per-column options for the plain table. **Name** has a text `tooltip` (the employee's email). **Status** returns a card element from `tooltip` for Inactive and On Leave rows; elements render without the tooltip bubble so they draw their own card. Tooltips open after a short hover, or at once when a cell gets keyboard focus, and describe the focused cell to screen readers. **Department** uses `renderHeader` for an icon; sorting, filtering, resizing and the column menu still work. **Status** and **Start date** have a `description`, shown as a header tooltip and announced with the header. **Fit all columns** calls `autoSizeColumns()` on the grid `ref`; double-clicking a column's resize handle fits that column. `formatCell` formats only the ID column and returns `undefined` for the rest, which keeps their default rendering. `name` on the source labels the engine's log messages.",
      },
    },
  },
  render: () => <TooltipsAndHeadersDemo />,
};

const ROSTER_TYPE_INFO = [
  { field: 'name', type: 'string' },
  { field: 'department', type: 'string' },
  { field: 'status', type: 'string' },
];

const ROSTER = [
  { name: 'Alice Johnson', department: 'Engineering', status: 'Active' },
  { name: 'Bob Smith', department: 'Marketing', status: 'On Leave' },
  { name: 'Carol White', department: 'Engineering', status: 'Inactive' },
  { name: 'David Brown', department: 'Sales', status: 'Active' },
  { name: 'Eva Martinez', department: 'Engineering', status: 'On Leave' },
  { name: 'Frank Lee', department: 'Finance', status: 'Active' },
];

const rosterRowClassName = (row: TableRow) =>
  row.data.status === 'On Leave' ? 'border-l-4 border-l-amber-500' : undefined;

const rosterRowStyle = (row: TableRow) =>
  row.data.status === 'Inactive' ? { opacity: 0.6 } : undefined;

const rosterEmptyState = ({ filtered }: EmptyStateContext) => (
  <div className="px-4 py-10 text-center text-sm text-gray-600 dark:text-neutral-300">
    <p className="font-medium text-gray-900 dark:text-white">
      {filtered ? 'No employees match your search' : 'No employees yet'}
    </p>
    <p className="mt-1">
      {filtered
        ? 'Try a different name or clear the search.'
        : 'Add an employee to start the roster.'}
    </p>
  </div>
);

const ROSTER_COLUMNS: TableColumn[] = [
  { field: 'name', header: 'Name' },
  { field: 'department', header: 'Department' },
  { field: 'status', header: 'Status' },
];

let rosterSourceCount = 0;

const RowStylesDemo = () => {
  const grid = useRef<DataGridHandle>(null);
  const [varName] = useState(() => `__datavis_story_roster_${++rosterSourceCount}`);
  const [cleared, setCleared] = useState(false);
  const [published, setPublished] = useState(false);
  const publishedRef = useRef(false);

  // The local source reads the global on each fetch, so publish, then
  // refresh — only on later changes, not while the first fetch runs.
  useEffect(() => {
    (window as unknown as Record<string, unknown>)[varName] = {
      typeInfo: ROSTER_TYPE_INFO,
      data: cleared ? [] : ROSTER,
    };
    if (publishedRef.current) grid.current?.refresh();
    publishedRef.current = true;
    setPublished(true);
  }, [cleared, varName]);
  useEffect(
    () => () => {
      delete (window as unknown as Record<string, unknown>)[varName];
    },
    [varName]
  );

  if (!published) return null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={controlButtonClass}
          aria-pressed={cleared}
          onClick={() => setCleared(!cleared)}
        >
          {cleared ? 'Restore rows' : 'Remove all rows'}
        </button>
      </div>
      <DataVisNitroSource type="local" varName={varName} name="Roster">
        <DataVisNitroGrid
          ref={grid}
          title="Roster"
          columns={ROSTER_COLUMNS}
          height="360px"
          getRowClassName={rosterRowClassName}
          getRowStyle={rosterRowStyle}
          emptyState={rosterEmptyState}
        />
      </DataVisNitroSource>
    </div>
  );
};

export const RowStylesAndEmptyState: Story = {
  name: 'Row Styles and Empty State',
  parameters: {
    docs: {
      description: {
        story:
          '`getRowClassName` marks On Leave rows with an amber left border and `getRowStyle` dims Inactive rows. `emptyState` replaces the "No data to display" message. As a function it receives `{ filtered }`, so it can tell an empty data set (**Remove all rows**) from a search or filter that matches nothing (open **Grid actions → Controls** and type "zzz" in the search box).',
      },
    },
  },
  render: () => <RowStylesDemo />,
};

const RowMenuDemo = () => {
  const [message, setMessage] = useState('');
  const rowMenuItems = ({ row, defaultItems }: RowContextMenuContext): ContextMenuItem[] => [
    {
      label: 'Open profile',
      onClick: () => setMessage(`Opened ${String(row.data.name)}`),
    },
    {
      label: 'Copy email address',
      onClick: () => {
        void navigator.clipboard?.writeText(String(row.data.email));
        setMessage(`Copied ${String(row.data.email)}`);
      },
    },
    { label: '', separator: true },
    ...defaultItems,
  ];

  return (
    <div>
      <p
        className="mb-2 min-h-5 text-sm text-gray-600 dark:text-neutral-300"
        role="status"
      >
        {message}
      </p>
      <DataVisNitroSource type="http" url="/sample-data.json" name="Employees">
        <DataVisNitroGrid
          title="Employees"
          columns={EMPLOYEE_COLUMNS}
          height="440px"
          features={{ rowSelection: 'checkbox' }}
          getRowContextMenuItems={rowMenuItems}
        />
      </DataVisNitroSource>
    </div>
  );
};

export const RowContextMenuAndCopy: Story = {
  name: 'Row Context Menu and Copy',
  parameters: {
    docs: {
      description: {
        story:
          'Right-click a row, or press Shift+F10 on a focused cell, for the row menu. `getRowContextMenuItems` gets the row, the clicked column, the rows a copy would cover, and the built-in **Copy** / **Copy with headers** items to place among its own. Ctrl/Cmd+C on a focused cell copies it. When the cell\'s row is checked (or part of a multi-row selection), Copy copies every selected row as tab-separated text, ready to paste into a spreadsheet. Copies are announced to screen readers. Links and form fields keep the browser\'s menu.',
      },
    },
  },
  render: () => <RowMenuDemo />,
};

const EDIT_TYPE_INFO = [
  { field: 'id', type: 'number' },
  { field: 'name', type: 'string' },
  { field: 'department', type: 'string' },
  { field: 'status', type: 'string' },
  { field: 'start_date', type: 'date' },
];

const EDIT_ROWS = [
  { id: 1, name: 'Alice Johnson', department: 'Engineering', status: 'Active', start_date: '2023-01-15' },
  { id: 2, name: 'Bob Smith', department: 'Marketing', status: 'On Leave', start_date: '2022-06-01' },
  { id: 3, name: 'Carol White', department: 'Engineering', status: 'Active', start_date: '2021-03-20' },
  { id: 4, name: 'David Brown', department: 'Sales', status: 'Inactive', start_date: '2023-08-10' },
  { id: 5, name: 'Eva Martinez', department: 'Engineering', status: 'Active', start_date: '2020-11-05' },
];

const toOptions = (values: string[]) => values.map((value) => ({ value, label: value }));

const EDIT_COLUMNS: TableColumn[] = [
  { field: 'id', header: 'ID', width: 60 },
  {
    field: 'name',
    header: 'Name',
    editable: true,
    validate: (value) => (String(value ?? '').trim() ? null : 'Name is required'),
  },
  {
    field: 'department',
    header: 'Department',
    editable: true,
    editor: 'select',
    editorParams: { options: toOptions(['Engineering', 'Marketing', 'Sales', 'Finance']) },
  },
  {
    field: 'status',
    header: 'Status',
    // Inactive employees are read-only.
    editable: (row) => row.status !== 'Inactive',
    editor: 'select',
    editorParams: { options: toOptions(['Active', 'On Leave', 'Inactive']) },
  },
  { field: 'start_date', header: 'Start date', editable: true, editor: 'date' },
];

let editSourceCount = 0;

const InlineEditingDemo = () => {
  const grid = useRef<DataGridHandle>(null);
  const rowsRef = useRef(EDIT_ROWS.map((row) => ({ ...row })));
  // Published before the first render: the source reads it when it mounts.
  const [varName] = useState(() => {
    const name = `__datavis_story_edit_${++editSourceCount}`;
    (window as unknown as Record<string, unknown>)[name] = { typeInfo: EDIT_TYPE_INFO, data: rowsRef.current };
    return name;
  });
  const [message, setMessage] = useState('');

  useEffect(
    () => () => {
      delete (window as unknown as Record<string, unknown>)[varName];
    },
    [varName]
  );

  // A pretend server: saving takes a moment and rejects the name "FAIL".
  const saveEdit = async ({ row, field, newValue }: CellEditChange) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (newValue === 'FAIL') throw new Error('The server rejected this name');
    rowsRef.current = rowsRef.current.map((r) => (r.id === row.data.id ? { ...r, [field]: newValue } : r));
    (window as unknown as Record<string, unknown>)[varName] = { typeInfo: EDIT_TYPE_INFO, data: rowsRef.current };
    grid.current?.refresh();
    setMessage(`Saved ${field} for ${String(row.data.name)}`);
  };

  return (
    <div>
      <p className="mb-2 min-h-5 text-sm text-gray-600 dark:text-neutral-300" role="status">
        {message}
      </p>
      <DataVisNitroSource type="local" varName={varName} name="Editable roster">
        <DataVisNitroGrid
          ref={grid}
          title="Roster"
          columns={EDIT_COLUMNS}
          height="360px"
          onCellEdit={saveEdit}
        />
      </DataVisNitroSource>
    </div>
  );
};

export const InlineEditing: Story = {
  name: 'Inline Editing',
  parameters: {
    docs: {
      description: {
        story:
          'Columns marked `editable` (or a function of the row: Inactive statuses are read-only here) edit in place. Double-click a cell, or press Enter, F2 or start typing on a focused one. Enter saves, Tab saves and moves to the next editable cell, Escape cancels, and leaving the cell saves. `editor` picks a built-in (`text`, `number`, `textarea`, `select`, `checkbox`, `date`) or a component with AG Grid-style props; `editorPopup` shows it over the cell. `validate` keeps the editor open with a message (try clearing a name). `onCellEdit` saves: the cell shows the new value while its promise is pending, and if it rejects the cell reverts and shows the error (try the name "FAIL"). Saves are announced to screen readers.',
      },
    },
  },
  render: () => <InlineEditingDemo />,
};

const LARGE_ROW_COUNT = 20000;
const LARGE_TYPE_INFO = [
  { field: 'id', type: 'number' },
  { field: 'company', type: 'string' },
  { field: 'state', type: 'string' },
  { field: 'employees', type: 'number' },
  { field: 'created', type: 'date' },
];
const LARGE_STATES = ['IN', 'OH', 'MI', 'KY', 'IL', 'WI'];
const LARGE_COLUMNS: TableColumn[] = [
  { field: 'id', header: 'ID', width: 80 },
  { field: 'company', header: 'Company' },
  { field: 'state', header: 'State', width: 90 },
  { field: 'employees', header: 'Employees', width: 120 },
  { field: 'created', header: 'Created', width: 130 },
];

let largeSourceCount = 0;

const LargeDatasetDemo = () => {
  // Published before the first render: the source reads it when it mounts.
  const [varName] = useState(() => {
    const name = `__datavis_story_large_${++largeSourceCount}`;
    const data = Array.from({ length: LARGE_ROW_COUNT }, (_, i) => ({
      id: i + 1,
      company: `Company ${String((i * 7919) % LARGE_ROW_COUNT).padStart(5, '0')}`,
      state: LARGE_STATES[i % LARGE_STATES.length],
      employees: (i * 31) % 5000,
      created: new Date(Date.UTC(2020, 0, 1) + (i % 1500) * 86400000).toISOString().slice(0, 10),
    }));
    (window as unknown as Record<string, unknown>)[name] = { typeInfo: LARGE_TYPE_INFO, data };
    return name;
  });

  useEffect(
    () => () => {
      delete (window as unknown as Record<string, unknown>)[varName];
    },
    [varName]
  );

  return (
    <DataVisNitroSource type="local" varName={varName} name="Large dataset">
      <DataVisNitroGrid
        title="20,000 companies"
        columns={LARGE_COLUMNS}
        height="480px"
        features={{ rowSelection: 'checkbox' }}
      />
    </DataVisNitroSource>
  );
};

export const LargeDataset: Story = {
  name: 'Large Dataset',
  parameters: {
    docs: {
      description: {
        story:
          'Plain tables with more rows than one "Show More" batch (`limit.limit`, 100 by default) render only the rows in or near the viewport, so 20,000 rows scroll like 50. Spacer rows keep the scrollbar the full height, `aria-rowcount` and each row\'s `aria-rowindex` stay absolute, and rows are measured as they render, so wrapped rows and detail rows can be any height. Keyboard moves (arrows, PageUp/PageDown, Ctrl+Home/End) and `scrollToRow` reach rows that aren\'t rendered, and the focused or editing row stays rendered while scrolled away. Set `features.virtualize` to `false` to keep "Show More" instead. With clipped rows (`rowMode: \'clipped\'`), only the columns in or near the horizontal viewport render too: the header renders every column and sets their widths, spacer cells span the rest, pinned, focused and editing columns stay rendered, and arrow keys and Home/End reach any column (`features.virtualizeColumns: false` renders every column). The browser\'s own find (Ctrl+F) and printing only see rendered rows and columns; the grid\'s search filters every row.',
      },
    },
  },
  render: () => <LargeDatasetDemo />,
};
