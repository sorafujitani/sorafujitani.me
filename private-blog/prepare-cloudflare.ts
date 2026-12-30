import { join } from 'node:path';
import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from '@cloudflare/build-output-utils';
import config from './cloudflare.config';

const { worker } = config;
const root = import.meta.dir;
await cleanBuildOutputDir(root);
const bundle = await Bun.build({
  entrypoints: [join(root, worker.entrypoint)],
  outdir: getWorkerBundleDir(root),
  target: 'browser',
  format: 'esm',
  naming: 'worker.js',
});
if (!bundle.success) throw new AggregateError(bundle.logs, 'Failed to build Worker');

await writeAssets({ root, sourceDirectory: join(root, 'dist') });
await writeWorkerConfig({
  root,
  config: worker,
  manifest: {
    type: 'complete',
    mainModule: 'worker.js',
    modules: { 'worker.js': { type: 'esm' } },
  },
});
await writeRootConfig({ root, buildContext: { isPreview: false, mode: undefined } });
