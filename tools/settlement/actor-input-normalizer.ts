import type { MagecraftCapability } from "../../engine/core/state/state.ts";

import { isRecord } from "../../engine/core/utils/typebox-validation.ts";

const CIRCUIT_KEYS = ["count", "quality", "od", "status"] as const;

const UNKNOWN_MAGECRAFT: MagecraftCapability = {
  circuits: { count: "未确认", quality: "none", od: 100, status: "normal" },
  disciplines: [],
  affiliation: null,
};

/** 只写了一部分的回路用已登记的资料补全；什么都没写就是没有魔术能力。 */
export function normalizeMagecraft(
  value: unknown,
  registered: MagecraftCapability = UNKNOWN_MAGECRAFT,
): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return value;
  }
  // 模型常把回路字段直接写在 magecraft 上；丢掉它们等于把魔术师登记成普通人。
  const isFlat = value["circuits"] === undefined && CIRCUIT_KEYS.some((key) => key in value);
  const circuits = isFlat ? value : value["circuits"];
  const { disciplines, affiliation } = value;
  const hasDisciplines = Array.isArray(disciplines) && disciplines.length > 0;
  const hasAffiliation = typeof affiliation === "string" && affiliation.trim().length > 0;
  if (circuits === undefined && !hasDisciplines && !hasAffiliation) {
    return null;
  }
  return {
    circuits: normalizeCircuits(circuits, registered.circuits),
    disciplines: disciplines ?? registered.disciplines,
    affiliation: hasAffiliation ? affiliation.trim() : registered.affiliation,
  };
}

function normalizeCircuits(value: unknown, registered: MagecraftCapability["circuits"]): unknown {
  if (value === undefined) {
    return registered;
  }
  if (!isRecord(value)) {
    return value;
  }
  return {
    count: value["count"] ?? registered.count,
    quality: value["quality"] ?? registered.quality,
    od: value["od"] ?? registered.od,
    status: value["status"] ?? registered.status,
  };
}
