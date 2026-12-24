import { actionButton, element, node } from "./dom.ts";

/** 与服务端的上限一致；服务端会再核对。 */
const MAX_IMAGES = 4;
/** 看清角色卡上的字够用；再大只会多花钱。 */
const MAX_EDGE_PX = 1568;
const JPEG_QUALITY = 0.88;
const DATA_URL_PREFIX = "data:image/jpeg;base64,";

export interface ImageTray {
  /** 等着发送的图片，base64 JPEG。 */
  images(): string[];
  /** 还有图片在读取。 */
  busy(): boolean;
  remove(images: readonly string[]): void;
  reset(): void;
}

/** 输入框上方待发送的图片；可以选择、粘贴，或拖进 `area`。 */
export function createImageTray(area: HTMLElement, warn: (message: string) => void): ImageTray {
  const list = element("chat-attachments", HTMLElement);
  const files = element("chat-files", HTMLInputElement);
  const attach = element("chat-attach", HTMLButtonElement);
  let images: string[] = [];
  let reading = 0;
  /** 换存档后，之前还没读完的图片作废。 */
  let generation = 0;

  const draw = (): void => {
    list.hidden = images.length === 0 && reading === 0;
    list.replaceChildren(
      ...images.map((image, index) => {
        const item = node("figure");
        const preview = node("img");
        preview.src = DATA_URL_PREFIX + image;
        preview.alt = `待发送的图片 ${index + 1}`;
        const remove = actionButton("移除", () => {
          images = images.filter((_, position) => position !== index);
          draw();
        });
        remove.className = "quiet";
        remove.ariaLabel = `移除图片 ${index + 1}`;
        item.append(preview, remove);
        return item;
      }),
      ...(reading === 0 ? [] : [node("span", "正在读取图片…")]),
    );
  };
  const read = async (file: File): Promise<string[]> => {
    try {
      return [await toJpeg(file)];
    } catch (error) {
      console.error("读取图片失败", error);
      warn(`读不了这张图：${file.name}`);
      return [];
    }
  };
  const add = async (chosen: Iterable<File>): Promise<void> => {
    const pictures = [...chosen].filter(({ type }) => type.startsWith("image/"));
    const room = Math.max(0, MAX_IMAGES - images.length - reading);
    if (pictures.length > room) {
      warn(`一次最多发 ${MAX_IMAGES} 张图。`);
    }
    const accepted = pictures.slice(0, room);
    const started = generation;
    reading += accepted.length;
    draw();
    // 一起放进去，次序才和选的时候一样。
    const added = await Promise.all(accepted.map(read));
    if (started === generation) {
      reading -= accepted.length;
      images = [...images, ...added.flat()];
      draw();
    }
  };

  attach.addEventListener("click", () => files.click());
  files.addEventListener("change", () => {
    void add(files.files ?? []);
    // 清空后，再选同一张图也会触发 change。
    files.value = "";
  });
  area.addEventListener("paste", (event) => {
    const pasted = event.clipboardData;
    // 从文档里复制的文字常附带一张截图，这时玩家要的是文字。
    if (pasted !== null && pasted.files.length > 0 && !pasted.types.includes("text/plain")) {
      event.preventDefault();
      void add(pasted.files);
    }
  });
  area.addEventListener("dragover", (event) => {
    if (event.dataTransfer?.types.includes("Files") === true) {
      event.preventDefault();
    }
  });
  area.addEventListener("drop", (event) => {
    if (event.dataTransfer !== null && event.dataTransfer.files.length > 0) {
      event.preventDefault();
      void add(event.dataTransfer.files);
    }
  });

  return {
    images: () => images,
    busy: () => reading > 0,
    remove: (sent) => {
      images = images.filter((image) => !sent.includes(image));
      draw();
    },
    reset: () => {
      generation += 1;
      images = [];
      reading = 0;
      draw();
    },
  };
}

/** 缩小并转成 JPEG；重新编码也去掉了照片里的拍摄地点等信息。 */
async function toJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = node("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const pen = canvas.getContext("2d");
  if (pen === null) {
    throw new Error("浏览器不能处理图片。");
  }
  // JPEG 没有透明色，不垫底色会变黑。
  pen.fillStyle = "white";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY).slice(DATA_URL_PREFIX.length);
}
