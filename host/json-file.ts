import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";

/** 文件还不存在时返回 undefined。 */
export async function readJsonFile(path: string): Promise<unknown> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf-8"));
    return parsed;
  } catch (error) {
    if (isRecord(error) && error["code"] === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/** 先写临时文件再改名：中途退出也不会留下半份内容。 */
export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
  await rename(`${path}.tmp`, path);
}
