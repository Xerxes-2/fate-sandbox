import { bedrockProviderModule } from "@earendil-works/pi-ai/bedrock-provider";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { setBedrockProviderModule } from "@earendil-works/pi-ai/compat";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";

/** 是否在 `scripts/build-executable.ts` 编译出的单文件程序里运行。 */
export function isStandalone(): boolean {
  const bun: unknown = Reflect.get(globalThis, "Bun");
  return isRecord(bun) && bun["isStandaloneExecutable"] === true;
}

/** pi 在运行时按变量路径加载这些模块，编译器跟不到；静态引入后登记给它。 */
export function registerBundledProviders(): void {
  registerBunOAuthFlows();
  setBedrockProviderModule(bedrockProviderModule);
}
