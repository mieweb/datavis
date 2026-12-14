/**
 * @mieweb/datavis — React UI library entry point.
 *
 * Phase 0: Adapter layer (EventBridge, hooks)
 * Phase 1: Grid shell (DataGrid, Toolbar, Slider, OperationsPalette, LoadingOverlay)
 */

import { ensureI18nInit } from './i18n/config';

// Ensure locale resources are registered when consumers import from package root.
ensureI18nInit();

export { setDataVisLanguage } from './i18n/config';

// Adapter layer
export {
  EventBridge,
  useDataVisEvent,
  useDataVisEvents,
  useEventBridge,
  useSource,
  useView,
  usePrefs,
  formatCellValue,
  compareValues,
  buildLocalSourceTypeInfo,
  buildAggregateFunctions,
  getBuiltinGroupFunctions,
  determineColumns,
  toLegacyAggregateSpec,
  type EventEmitter,
  type SourceInstance,
  type ViewInstance,
  type ViewData,
  type WorkEndInfo,
  type SourceSpec,
  type UseSourceReturn,
  type UseViewReturn,
  type PrefsInstance,
  type PerspectiveInfo,
  type UsePrefsReturn,
  type TypeDef,
  type TypeRegistry,
  type FieldTypeInfo,
  type AggregateSpecMap,
  type AggregateSpecItem,
} from './adapters';

// Components
export {
  DataGrid,
  GraphView,
  DataVisNitroContext,
  DataVisNitroGrid,
  DataVisNitroSource,
  DataVisNitroGraph,
  LanguageSelector,
  TitleBar,
  GridToolbar,
  DetailSlider,
  OperationsPalette,
  LoadingOverlay,
  PlainToolbar,
  GroupToolbar,
  PivotToolbar,
  PrefsToolbar,
  TableRenderer,
  buildGraphModel,
  getSupportedChartTypes,
  type DataGridProps,
  type GridTableDef,
  type GraphViewProps,
  type DataVisNitroAggregate,
  type DataVisNitroColumn,
  type DataVisNitroGroupField,
  type DataVisNitroGridProps,
  type DataVisNitroSourceProps,
  type DataVisNitroGraphProps,
  type LanguageSelectorProps,
  type TableRendererProps,
  type TableColumn,
  type TableFeatures,
  type ColumnFilterConfig,
  type AggregateFunction,
  type GraphAxisOption,
  type GraphBuildResult,
  type GraphChartType,
  type GraphConfig,
  type GraphModel,
  type GraphPoint,
  type GraphSeriesOption,
  type GroupFunctionDef,
  type TitleBarProps,
  type GridToolbarProps,
  type DetailSliderProps,
  type Operation,
  type OperationContext,
  type OperationsPaletteProps,
  type LoadingOverlayProps,
} from './components';

// Grid assistant ("Hey Ozwell") — natural-language grid control
export {
  GridAssistant,
  useGridAssistant,
  GRID_TOOLS,
  getGridTool,
  executeGridTool,
  buildGridSystemPrompt,
  parseAssistantReply,
  ASSISTANT_SPEC_CHANGE_EVENT,
  ASSISTANT_GLOBAL_SEARCH_EVENT,
  type GridAssistantProps,
  type GridAssistantColumn,
  type GridToolContext,
  type GridToolResult,
  type GridToolDefinition,
  type UseGridAssistantOptions,
  type UseGridAssistantReturn,
  type ParsedToolCall,
} from './assistant';
