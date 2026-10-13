/**
 * Backward-compatibility re-export for PublicationManager
 * Delegates to cohesive components under src/modules/publication/
 */

export {
  PublicationManager,
  PublicationScheduler,
  PublicationDispatcher,
  PublicationReconciler,
  mapWordPressStatus,
} from '../publication/index.js';


