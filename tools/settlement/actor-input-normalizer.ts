import type { ActorRole } from "../../engine/core/state/state.ts";

import { isRecord } from "../../engine/core/utils/typebox-validation.ts";

export type MasterRole = Extract<ActorRole, { kind: "master" }>;

/** 没写的令咒与契约沿用当前登记；新御主从 3 划令咒、无契约开始。 */
export function normalizeMasterRoles(value: unknown, current?: MasterRole): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((role) => {
    const stripped = stripUndefined(role);
    if (!isRecord(stripped) || stripped["kind"] !== "master") {
      return stripped;
    }
    return {
      ...stripped,
      commandSpells: stripped["commandSpells"] ??
        current?.commandSpells ?? { total: 3, remaining: 3 },
      contractedServantIds: stripped["contractedServantIds"] ?? current?.contractedServantIds ?? [],
    };
  });
}

const CIRCUIT_KEYS = ["count", "quality", "od", "status", "traits"] as const;

/** 只写了一部分的回路补成完整记录；什么都没写就是没有魔术能力。 */
export function normalizeMagecraft(value: unknown): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  const magecraft = stripUndefined(value);
  if (!isRecord(magecraft)) {
    return magecraft;
  }

  // 模型常把回路字段直接写在 magecraft 上；丢掉它们等于把魔术师登记成普通人。
  const isFlat =
    magecraft["circuits"] === undefined && CIRCUIT_KEYS.some((key) => key in magecraft);
  const circuits = normalizeCircuits(isFlat ? magecraft : magecraft["circuits"]);
  const disciplines = magecraft["disciplines"];
  const affiliation = magecraft["affiliation"];
  const hasDisciplines = Array.isArray(disciplines) && disciplines.length > 0;
  const hasAffiliation = typeof affiliation === "string" && affiliation.trim().length > 0;
  if (circuits === undefined && !hasDisciplines && !hasAffiliation) {
    return null;
  }

  return {
    circuits: circuits ?? defaultUnknownCircuits(),
    disciplines: disciplines ?? [],
    affiliation: hasAffiliation ? affiliation.trim() : null,
  };
}

function normalizeCircuits(value: unknown): unknown {
  if (value === undefined) {
    return undefined;
  }
  const circuits = stripUndefined(value);
  if (!isRecord(circuits)) {
    return circuits;
  }
  return {
    count: circuits["count"] ?? "未确认",
    quality: circuits["quality"] ?? "none",
    od: circuits["od"] ?? 100,
    status: circuits["status"] ?? "normal",
    traits: circuits["traits"] ?? [],
  };
}

function defaultUnknownCircuits(): Record<string, unknown> {
  return { count: "未确认", quality: "none", od: 100, status: "normal", traits: [] };
}

export function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripUndefined);
  }
  if (!isRecord(value)) {
    return value;
  }
  return stripUndefinedRecord(value);
}

export function stripUndefinedRecord(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      result[key] = stripUndefined(value);
    }
  }
  return result;
}
