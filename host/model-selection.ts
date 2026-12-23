import type { Models } from "@earendil-works/pi-ai";
import type { ModelRef } from "@earendil-works/pi-durable";

import { ModelRuntime, SettingsManager } from "@earendil-works/pi-coding-agent";

import { findModel } from "./render-settings.ts";

export interface ModelSelection {
  models: Models;
  model: ModelRef;
  dispose: () => Promise<void>;
}

/**
 * 沿用 pi 的登录与默认模型（`~/.pi/agent`），`FATE_MODEL=provider/model-id` 优先。
 * 这是 pi coding agent 在本项目里唯一的用途：凭据读取与 OAuth 刷新。
 */
export async function loadModelSelection(cwd: string): Promise<ModelSelection> {
  const models = await ModelRuntime.create({});
  const settings = SettingsManager.create(cwd);
  const requested = process.env["FATE_MODEL"]?.trim();
  if (requested !== undefined && requested !== "") {
    const model = findModel(models, requested);
    if (model === undefined) {
      throw new Error(`FATE_MODEL 未命中模型：${requested}`);
    }
    return selection(models, { provider: model.provider, modelId: model.id });
  }
  const provider = settings.getDefaultProvider();
  const modelId = settings.getDefaultModel();
  if (provider !== undefined && modelId !== undefined && models.getModel(provider, modelId)) {
    return selection(models, { provider, modelId });
  }
  const fallback = (await models.getAvailable())[0];
  if (fallback === undefined) {
    throw new Error(
      "没有可用模型。先运行 `pnpm exec pi` 并用 /login 登录，或设置 provider 的 API key。",
    );
  }
  return selection(models, { provider: fallback.provider, modelId: fallback.id });
}

function selection(runtime: ModelRuntime, model: ModelRef): ModelSelection {
  return {
    models: runtime,
    model,
    dispose: async () => {
      await runtime.dispose();
    },
  };
}
