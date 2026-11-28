import { assertRealStorageRunEnvironment } from './integration-run-guard';

// Runs before every spec of the `integration-gcs` project: those specs need the flag, and a run
// without it must say so before any spec starts (src/test/integration-run-guard.ts).
assertRealStorageRunEnvironment(process.env['NODE_OPTIONS']);
