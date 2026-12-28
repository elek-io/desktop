import { apiOptions } from './apiOptions';
import { assetOptions } from './assetOptions';
import { collectionOptions } from './collectionOptions';
import { componentOptions } from './componentOptions';
import { destinationOptions } from './destinationOptions';
import { entryOptions } from './entryOptions';
import { loggerOptions } from './loggerOptions';
import { projectOptions } from './projectOptions';
import { releaseOptions } from './releaseOptions';
import { reportOptions } from './reportOptions';
import { updateOptions } from './updateOptions';
import { userOptions } from './userOptions';

/**
 * Query and Mutation options for Tanstack Query that wrap IPC calls to the main process.
 */
export default {
  projects: projectOptions,
  releases: releaseOptions,
  collections: collectionOptions,
  components: componentOptions,
  destinations: destinationOptions,
  assets: assetOptions,
  entries: entryOptions,
  user: userOptions,
  logger: loggerOptions,
  api: apiOptions,
  report: reportOptions,
  update: updateOptions,
};
