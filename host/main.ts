import { once } from "node:events";
import { join } from "node:path";

import { GameLibrary } from "./game-library.ts";
import { DEFAULT_THINKING } from "./game.ts";
import { loadModelSelection } from "./model-selection.ts";
import { createWebServer } from "./web-server.ts";
import { createWikiClient } from "./wiki-client.ts";

const DEFAULT_PORT = 4317;
const PROJECT_ROOT = join(import.meta.dirname, "..");

const warn = (message: string): void => {
  process.stderr.write(`⚠ ${message}\n`);
};

const debugTools = process.env["FATE_DEBUG_TOOLS"]?.trim() === "1";
const selection = await loadModelSelection(PROJECT_ROOT);
const library = new GameLibrary({
  directory: process.env["FATE_GAMES_DIR"] ?? join(PROJECT_ROOT, "games"),
  models: selection.models,
  wiki: createWikiClient(fetch),
  model: selection.model,
  thinking: DEFAULT_THINKING,
  debugTools,
  warn,
});
const server = createWebServer({
  library,
  listModels: async () =>
    (await selection.models.getAvailable()).map((model) => `${model.provider}/${model.id}`),
  warn,
});

// 端口同时充当单实例锁：第二个进程在打开任何存档之前就会失败。
server.listen(readPort(), "127.0.0.1");
await once(server, "listening");
const address = server.address();
const port = typeof address === "object" && address !== null ? address.port : DEFAULT_PORT;
process.stdout.write(
  `Fate Sandbox：http://127.0.0.1:${port}\n结算模型：${selection.model.provider}/${selection.model.modelId}\n`,
);
if (debugTools) {
  warn("修档工具已启用：模型可以绕过领域规则改动状态。");
}

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) {
      process.exit(1);
    }
    stopping = true;
    server.close();
    server.closeAllConnections();
    library
      .close()
      .then(() => selection.dispose())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          warn(error instanceof Error ? error.message : String(error));
          process.exit(1);
        },
      );
  });
}

function readPort(): number {
  const raw = process.env["FATE_PORT"]?.trim();
  if (raw === undefined || raw === "") {
    return DEFAULT_PORT;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65_535) {
    throw new Error(`FATE_PORT 必须是 0~65535 的整数，得到：${raw}`);
  }
  return value;
}
