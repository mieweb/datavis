/**
 * Perspective persistence — public exports.
 */

export type {
  DefaultPerspective,
  PerspectiveAccess,
  PerspectiveConfig,
  PerspectiveRecord,
  PerspectiveStore,
  PerspectiveStoreOptions,
  PerspectiveVisibility,
} from './perspective-store';
export {
  PerspectiveStoreBackend,
  getPerspectiveStoreBackend,
  registerPerspectiveStore,
} from './perspective-store-backend';
export { createLocalPerspectiveStore, type LocalPerspectiveStoreOptions } from './local-perspective-store';
