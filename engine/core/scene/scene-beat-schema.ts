import type { Static } from "typebox";

import { Type } from "typebox";

import { SCENE_THREAT_SEVERITY_SCHEMA } from "../state/state-enum-schemas.ts";

/** begin-beat 事件携带的威胁（scene-schema.ts 复用；类型由 scene.ts 原名 re-export）。 */
export const SCENE_BEAT_THREAT_INPUT_SCHEMA = Type.Object({
  summary: Type.String({ minLength: 1 }),
  severity: SCENE_THREAT_SEVERITY_SCHEMA,
});
export type SceneBeatThreatInput = Static<typeof SCENE_BEAT_THREAT_INPUT_SCHEMA>;
