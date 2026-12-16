/**
 * PlainToolbar — Toolbar section for plain (ungrouped) data mode.
 *
 * Controls: Show All, Columns, and Table Options.
 */

import { useCallback } from 'react';
import { Button } from '@mieweb/ui/components/Button';
import { Tooltip } from '@mieweb/ui/components/Tooltip';

import { useTranslation } from 'react-i18next';
import type { GridTableDef } from '../DataGrid';
import { DocumentIcon, SettingsIcon } from '../ui';

export interface PlainToolbarProps {
  tableDef?: GridTableDef;
  onShowAllRows?: () => void;
  onOpenColumnConfig?: () => void;
  onOpenTableOptions?: () => void;
}

export function PlainToolbar({
  tableDef: _tableDef,
  onShowAllRows,
  onOpenColumnConfig,
  onOpenTableOptions,
}: PlainToolbarProps) {
  const { t } = useTranslation();

  const handleShowAllRows = useCallback(() => {
    onShowAllRows?.();
  }, [onShowAllRows]);

  return (
    <>
      {/* Show All Rows (not offered when the table virtualizes its rows) */}
      {onShowAllRows && (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={handleShowAllRows}
            aria-label={t('GRID_TOOLBAR.PLAIN.SHOW_ALL_ROWS')}
          >
            {t('GRID_TOOLBAR.PLAIN.SHOW_ALL_ROWS') || 'Show All Rows'}
          </Button>

          {/* Separator */}
          <div className="w-px h-5 bg-muted mx-1" role="separator" />
        </>
      )}

      {/* Columns */}
      <Tooltip content={t('GRID_TOOLBAR.PLAIN.COLUMNS') || 'Columns'}>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<DocumentIcon className="h-4 w-4" />}
          onClick={onOpenColumnConfig}
          aria-label={t('GRID_TOOLBAR.PLAIN.COLUMNS')}
        >
          {t('GRID_TOOLBAR.PLAIN.COLUMNS') || 'Columns'}
        </Button>
      </Tooltip>

      {/* Table Options */}
      {onOpenTableOptions && (
        <Tooltip content={t('TABLE_OPTS.TITLE') || 'Table Options'}>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<SettingsIcon className="h-4 w-4" />}
            onClick={onOpenTableOptions}
            aria-label={t('TABLE_OPTS.TITLE')}
          >
            {t('TABLE_OPTS.TITLE') || 'Table Options'}
          </Button>
        </Tooltip>
      )}
    </>
  );
}
