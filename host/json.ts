import type { JsonValue } from "@earendil-works/chord/json";
import type { JsonObject } from "@earendil-works/pi-durable";

/** 去掉 undefined 并脱离原对象；持久化前的唯一 JSON 化入口。 */
export function toJsonObject(value: object): JsonObject {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  if (!isJsonObject(parsed)) {
    throw new Error("持久化值必须是 JSON 对象。");
  }
  return parsed;
}

/**
 * 原地把 `target` 改成与 `next` 相等，只触碰变化的路径。文档按路径记录增量，
 * 整体替换会让每次提交都存一份完整 Game State。
 */
export function assignJson(target: JsonObject, next: JsonObject): void {
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(next, key)) {
      delete target[key];
    }
  }
  for (const [key, value] of Object.entries(next)) {
    const current = target[key];
    if (isJsonObject(current) && isJsonObject(value)) {
      assignJson(current, value);
    } else if (JSON.stringify(current) !== JSON.stringify(value)) {
      target[key] = value;
    }
  }
}

function isJsonObject(value: unknown): value is JsonObject & Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
