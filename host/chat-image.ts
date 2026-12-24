import type { ImageContent } from "@earendil-works/pi-ai";

import { GameActionError } from "./game-action-error.ts";

/** 网页发送前已统一缩小并转成 JPEG，这里只收这一种。 */
export const CHAT_IMAGE_TYPE = "image/jpeg";
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

/** 核对网页发来的图片，返回 base64 编码的 JPEG。 */
export function parseChatImages(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new GameActionError("images 必须是列表。");
  }
  if (value.length > MAX_IMAGES) {
    throw new GameActionError(`一次最多发 ${MAX_IMAGES} 张图。`);
  }
  return value.map((image: unknown) => {
    const bytes = Buffer.from(typeof image === "string" ? image : "", "base64");
    if (!bytes.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)) {
      throw new GameActionError("图片必须是 JPEG。");
    }
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new GameActionError("图片太大。");
    }
    // Buffer 会跳过非法字符，重新编码后存下的一定是合法 base64。
    return bytes.toString("base64");
  });
}

export function imageContent(data: string): ImageContent {
  return { type: "image", data, mimeType: CHAT_IMAGE_TYPE };
}
