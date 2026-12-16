import React, {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { ComputedView, Source } from 'datavis-ace';

import {
  buildAggregateFunctions,
  getBuiltinGroupFunctions,
  toLegacyAggregateSpec,
  useView,
  type ViewInstance,
} from '../adapters';
import { DataGrid, type DataGridProps, type GridTableDef } from './DataGrid';
import {
  buildFallbackFieldOrder,
  buildResolvedColumns,
  mergeColumnWithTypeInfo,
  normalizeTypeInfo,
  type DataVisNitroColumn,
} from './nitro-columns';
import { TableRenderer, type TableRendererProps } from './table/TableRenderer';
import type { DataGridHandle } from './grid-api';
import type { TableColumn, TableFeatures } from './table/types';

type TranslateFn = (key: string, ...args: unknown[]) => string;

type DataVisNitroSourceType = 'http' | 'local' | 'file';

export interface DataVisNitroGroupField {
  field: string;
  functionName?: string;
}

export interface DataVisNitroAggregate {
  functionName: string;
  fields: string[];
}

interface DataVisNitroSourceConfigurationProps {
  children?: React.ReactNode;
  /**
   * Names the engine's source and view in DataVis log messages (the view is
   * `"<name> view"`). Without one the engine warns on every mount.
   */
  name?: string;
  groupBy?: Array<string | DataVisNitroGroupField>;
  aggregates?: DataVisNitroAggregate[];
}

interface HttpDataVisNitroSourceProps
  extends DataVisNitroSourceConfigurationProps {
  type: 'http';
  url: string;
}

interface LocalDataVisNitroSourceProps
  extends DataVisNitroSourceConfigurationProps {
  type: 'local';
  varName?: string;
}

interface FileDataVisNitroSourceProps
  extends DataVisNitroSourceConfigurationProps {
  type: 'file';
}

export type DataVisNitroSourceProps =
  | HttpDataVisNitroSourceProps
  | LocalDataVisNitroSourceProps
  | FileDataVisNitroSourceProps;

type TrackedViewInstance = ViewInstance & {
  _dvType: DataVisNitroSourceType;
  _dvUrl: string | undefined;
  _dvVarName?: string;
  _dvConfigurationSignature?: string;
};

export type { DataVisNitroColumn } from './nitro-columns';

export interface DataVisNitroGridProps
  extends
    Omit<DataGridProps, 'view' | 'children' | 'allColumns'>,
    Pick<
      TableRendererProps,
      | 'formatCell'
      | 'getRowClassName'
      | 'getRowStyle'
      | 'emptyState'
      | 'getRowContextMenuItems'
      | 'onCellEdit'
      | 'onColumnReorder'
      | 'onColumnResize'
      | 'onHeaderContextMenu'
      | 'onRowClick'
      | 'onRowDoubleClick'
      | 'onSelectionChange'
    > {
  columns?: DataVisNitroColumn[];
  allColumns?: TableColumn[];
  features?: TableFeatures;
  style?: React.CSSProperties;
  trans?: TranslateFn;
}

export const DataVisNitroContext = createContext<ViewInstance | null>(null);

function buildControlFields(
  columns: TableColumn[],
): NonNullable<DataGridProps['controlFields']> {
  return columns.map((column) => ({
    field: column.field,
    displayName: column.header,
    type: column.typeInfo?.type,
  }));
}

function buildAggregateFields(
  columns: TableColumn[],
): NonNullable<DataGridProps['aggregateFields']> {
  return columns.map((column) => ({
    field: column.field,
    displayName: column.header,
  }));
}

function mergeTableDef(
  tableDef: GridTableDef | undefined,
  features: TableFeatures | undefined,
): GridTableDef | undefined {
  if (!tableDef && !features) {
    return undefined;
  }

  const { rowMode, ...featureFlags } = features ?? {};
  const mergedFeatures =
    Object.keys(featureFlags).length > 0
      ? ({
          ...(tableDef?.features ?? {}),
          ...featureFlags,
        } as GridTableDef['features'])
      : undefined;

  return {
    ...tableDef,
    ...(rowMode !== undefined ? { rowMode } : {}),
    ...(mergedFeatures ? { features: mergedFeatures } : {}),
  };
}

function DataVisNitroSource(props: DataVisNitroSourceProps) {
  const { type, children, groupBy, aggregates, name } = props;
  const url = props.type === 'http' ? props.url : undefined;
  const varName = props.type === 'local' ? props.varName : undefined;
  const viewRef = useRef<TrackedViewInstance | null>(null);

  if (
    viewRef.current === null ||
    viewRef.current._dvType !== type ||
    viewRef.current._dvUrl !== url ||
    viewRef.current._dvVarName !== varName
  ) {
    const sourceOpts = name ? { name } : {};
    const source =
      props.type === 'http'
        ? new Source({ type, url: props.url }, undefined, undefined, sourceOpts)
        : new Source(
            props.type === 'local' && props.varName
              ? { type, varName: props.varName }
              : { type },
            undefined,
            undefined,
            sourceOpts,
          );

    viewRef.current = Object.assign(
      new ComputedView(source, name ? { name: `${name} view` } : {}) as unknown as ViewInstance,
      { _dvType: type, _dvUrl: url, _dvVarName: varName },
    );
  }

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const configurationSignature = JSON.stringify({ groupBy, aggregates });
    if (view._dvConfigurationSignature === configurationSignature) return;
    view._dvConfigurationSignature = configurationSignature;

    if (groupBy !== undefined) {
      if (groupBy.length > 0) {
        view.setGroup({
          fieldNames: groupBy.map((entry) =>
            typeof entry === 'string'
              ? { field: entry }
              : {
                  field: entry.field,
                  ...(entry.functionName ? { fun: entry.functionName } : {}),
                },
          ),
        });
      } else {
        view.clearGroup();
      }
    }

    if (aggregates !== undefined) {
      const aggregateSpec = toLegacyAggregateSpec(
        aggregates.map((aggregate) => ({
          fn: aggregate.functionName,
          fields: aggregate.fields,
        })),
      );
      if (aggregateSpec) {
        view.setAggregate(aggregateSpec);
      } else {
        view.clearAggregate();
      }
    }

    view.getData();
  }, [aggregates, groupBy]);

  return (
    <DataVisNitroContext.Provider value={viewRef.current}>
      {children}
    </DataVisNitroContext.Provider>
  );
}

const DataVisNitroGridInner = forwardRef<
  DataGridHandle,
  DataVisNitroGridProps & { computedView: ViewInstance }
>(function DataVisNitroGridInner({
  computedView,
  columns,
  allColumns,
  features,
  controlFields,
  aggregateFields,
  aggregateFunctions,
  groupFunctionDefs,
  tableDef,
  formatCell,
  getRowClassName,
  getRowStyle,
  emptyState,
  getRowContextMenuItems,
  onCellEdit,
  onColumnReorder,
  onColumnResize,
  onHeaderContextMenu,
  onRowClick,
  onRowDoubleClick,
  onSelectionChange,
  style,
  trans,
  ...dataGridProps
}, ref) {
  const viewState = useView(computedView, false);

  const normalizedTypeInfo = useMemo(
    () => normalizeTypeInfo(viewState.typeInfo ?? computedView.typeInfo ?? null),
    [computedView, viewState.typeInfo],
  );

  const fallbackFields = useMemo(
    () =>
      buildFallbackFieldOrder(normalizedTypeInfo, viewState.data?.data ?? null),
    [normalizedTypeInfo, viewState.data?.data],
  );

  const resolvedAllColumns = useMemo(() => {
    if (allColumns && allColumns.length > 0) {
      return allColumns.map((column) =>
        mergeColumnWithTypeInfo(column, normalizedTypeInfo),
      );
    }

    return buildResolvedColumns(columns, fallbackFields, normalizedTypeInfo);
  }, [allColumns, columns, fallbackFields, normalizedTypeInfo]);

  // Columns with `visible: false` start hidden but stay available, so the
  // column dialog and the `ref` handle (setColumnsVisible) can show them.
  const resolvedColumns = useMemo(() => {
    if (columns && columns.length > 0) {
      return buildResolvedColumns(columns, fallbackFields, normalizedTypeInfo);
    }

    return resolvedAllColumns;
  }, [columns, fallbackFields, normalizedTypeInfo, resolvedAllColumns]);

  const effectiveAggregateFunctions = useMemo(
    () => aggregateFunctions ?? buildAggregateFunctions(),
    [aggregateFunctions],
  );

  const effectiveGroupFunctionDefs = useMemo(
    () =>
      groupFunctionDefs ??
      getBuiltinGroupFunctions(trans as TranslateFn | undefined),
    [groupFunctionDefs, trans],
  );

  const effectiveTableDef = useMemo(
    () => mergeTableDef(tableDef, features),
    [tableDef, features],
  );

  const aggFnLabels = useMemo(
    () =>
      Object.fromEntries(
        effectiveAggregateFunctions.map((aggregateFunction) => [
          aggregateFunction.name,
          aggregateFunction.label,
        ]),
      ),
    [effectiveAggregateFunctions],
  );

  return (
    <div style={style}>
      <DataGrid
        {...dataGridProps}
        ref={ref}
        autoFetch={false}
        view={computedView}
        tableDef={effectiveTableDef}
        allColumns={resolvedAllColumns}
        controlFields={controlFields ?? buildControlFields(resolvedAllColumns)}
        aggregateFields={
          aggregateFields ?? buildAggregateFields(resolvedAllColumns)
        }
        aggregateFunctions={effectiveAggregateFunctions}
        groupFunctionDefs={effectiveGroupFunctionDefs}
      >
        <TableRenderer
          viewData={viewState.data}
          columns={resolvedColumns}
          features={
            (effectiveTableDef?.features as TableFeatures | undefined) ??
            features
          }
          totalRows={viewState.totalRowCount ?? viewState.rowCount}
          loading={viewState.loading || !viewState.ready}
          formatCell={formatCell}
          getRowClassName={getRowClassName}
          getRowStyle={getRowStyle}
          emptyState={emptyState}
          getRowContextMenuItems={getRowContextMenuItems}
          onCellEdit={onCellEdit}
          aggFnLabels={aggFnLabels}
          onColumnReorder={onColumnReorder}
          onColumnResize={onColumnResize}
          onHeaderContextMenu={onHeaderContextMenu}
          onRowClick={onRowClick}
          onRowDoubleClick={onRowDoubleClick}
          onSelectionChange={onSelectionChange}
        />
      </DataGrid>
    </div>
  );
});

/**
 * Grid over the view from the surrounding `DataVisNitroSource`. Pass a `ref`
 * to drive it from page code ({@link DataGridHandle}).
 */
const DataVisNitroGrid = forwardRef<DataGridHandle, DataVisNitroGridProps>(
  function DataVisNitroGrid(props, ref) {
    const computedView = useContext(DataVisNitroContext);

    if (computedView === null) {
      return null;
    }

    return (
      <DataVisNitroGridInner {...props} ref={ref} computedView={computedView} />
    );
  },
);

DataVisNitroSource.displayName = 'DataVisNitroSource';
DataVisNitroGrid.displayName = 'DataVisNitroGrid';

export { DataVisNitroGrid, DataVisNitroSource };