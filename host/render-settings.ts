import type { Model, Models } from "@earendil-works/pi-ai";

const DEFAULT_LINT_RETRIES = 3;
const MAX_LINT_RETRIES = 6;

type CacheRetention = "none" | "short" | "long";

const MAX_TEMPERATURE = 2;

/** 每份存档可以单独选的部分；`model` 是 `provider/model-id`。 */
export interface RenderChoice {
  model: string | null;
  temperature: number | null;
}

export interface RenderSettings {
  lintRetries: number;
  temperature: number | undefined;
  cacheRetention: CacheRetention;
}

/** 没有在存档里选过时用的值，来自环境变量。 */
export function readRenderDefaults(warn: (message: string) => void): RenderChoice {
  return {
    model: readEnv("FATE_RENDER_MODEL") ?? null,
    temperature:
      readNumber("FATE_RENDER_TEMPERATURE", warn, {
        accepts: isTemperature,
        expected: `0~${MAX_TEMPERATURE} 的数字`,
      }) ?? null,
  };
}

export function isTemperature(value: number): boolean {
  return value >= 0 && value <= MAX_TEMPERATURE;
}

/** 存档的选择优先，其次环境变量；非法值告警并回退，绝不让配置错误吞掉正文。 */
export function readRenderSettings(
  choice: RenderChoice,
  warn: (message: string) => void,
): RenderSettings {
  return {
    lintRetries:
      readNumber("FATE_RENDER_LINT_RETRIES", warn, {
        accepts: (value) => Number.isInteger(value) && value >= 0 && value <= MAX_LINT_RETRIES,
        expected: `0~${MAX_LINT_RETRIES} 的整数`,
      }) ?? DEFAULT_LINT_RETRIES,
    // 部分 provider 拒绝 temperature，默认不传。
    temperature: choice.temperature ?? readRenderDefaults(warn).temperature ?? undefined,
    cacheRetention: readCacheRetention(warn),
  };
}

/** 文笔模型：存档的选择优先，其次 `FATE_RENDER_MODEL`；都没有或未命中时用结算模型。 */
export function resolveRenderModel(
  models: Models,
  settlementModel: Model<string>,
  choice: RenderChoice,
  warn: (message: string) => void,
): Model<string> {
  const requested = choice.model ?? readRenderDefaults(warn).model;
  if (requested === null) {
    return settlementModel;
  }
  const model = findModel(models, requested);
  if (model === undefined) {
    warn(`渲染模型不可用：${requested}，回退结算模型`);
  }
  return model ?? settlementModel;
}

/** 按 `provider/model-id` 查找；model-id 自身可以含斜杠。 */
export function findModel(models: Models, reference: string): Model<string> | undefined {
  const slash = reference.indexOf("/");
  return slash <= 0
    ? undefined
    : models.getModel(reference.slice(0, slash), reference.slice(slash + 1));
}

function readCacheRetention(warn: (message: string) => void): CacheRetention {
  const raw = readEnv("FATE_RENDER_CACHE");
  if (raw === undefined || raw === "none" || raw === "short" || raw === "long") {
    return raw ?? "short";
  }
  warn(`FATE_RENDER_CACHE 应为 none|short|long，得到：${raw}，已回退 short`);
  return "short";
}

function readNumber(
  name: string,
  warn: (message: string) => void,
  rule: { accepts: (value: number) => boolean; expected: string },
): number | undefined {
  const raw = readEnv(name);
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || !rule.accepts(value)) {
    warn(`${name} 应为${rule.expected}，得到：${raw}，已忽略`);
    return undefined;
  }
  return value;
}

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === undefined || value === "" ? undefined : value;
}
