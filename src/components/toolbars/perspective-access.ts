/**
 * Labels for perspective sharing (scope, visibility, customised) shared by the
 * perspective toolbar and the Perspective Manager dialog.
 */

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { PerspectiveAccess, PerspectiveVisibility } from '../../prefs/perspective-store';

export function usePerspectiveAccessLabels() {
  const { t } = useTranslation();

  const visibilityLabel = useCallback((visibility: PerspectiveVisibility) => {
    switch (visibility) {
      case 'everyone':
        return t('PERSPECTIVE.VISIBILITY_EVERYONE') || 'Everyone';
      case 'team':
        return t('PERSPECTIVE.VISIBILITY_TEAM') || 'My team';
      default:
        return t('PERSPECTIVE.VISIBILITY_PRIVATE') || 'Only me';
    }
  }, [t]);

  /** Short tags describing who sees a perspective and whether the user customised it. */
  const accessTags = useCallback((access?: PerspectiveAccess): string[] => {
    if (!access) return [];
    const tags: string[] = [];
    if (access.isSystem) tags.push(t('PERSPECTIVE.SCOPE_SYSTEM') || 'Default');
    else if (access.visibility !== 'private') tags.push(visibilityLabel(access.visibility));
    if (access.isOverridden) tags.push(t('PERSPECTIVE.CUSTOMIZED') || 'Customized');
    return tags;
  }, [t, visibilityLabel]);

  /** Perspective name followed by its tags, e.g. "Pipeline (Everyone, Customized)". */
  const labelWithTags = useCallback((name: string, access?: PerspectiveAccess) => {
    const tags = accessTags(access);
    if (tags.length === 0) return name;
    return t('PERSPECTIVE.WITH_TAGS', { param0: name, param1: tags.join(', ') }) || `${name} (${tags.join(', ')})`;
  }, [t, accessTags]);

  return { visibilityLabel, accessTags, labelWithTags };
}
