import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanBuildOutputDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from "@cloudflare/build-output-utils";
import config from "../cloudflare.config.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const { worker, ...settings } = config;

await cleanBuildOutputDir(root);
await writeAssets({ root, sourceDirectory: join(root, "dist") });
await writeWorkerConfig({ root, config: worker });
await writeRootConfig({
  root,
  settings,
  buildContext: { isPreview: false, mode: undefined },
});
