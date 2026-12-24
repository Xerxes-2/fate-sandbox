import type { ChatMessageView, OpeningView } from "../host/opening-desk.ts";

import { actionButton, element, node } from "./dom.ts";
import { createImageTray } from "./image-tray.ts";
import { renderMarkdown } from "./markdown.ts";

type ChatView = OpeningView["chat"];
type AssistantMessage = Extract<ChatMessageView, { role: "assistant" }>;
type Change = AssistantMessage["changes"][number];

export interface OpeningChatActions {
  /** 返回 false 时没有发出去，输入框里的字留着。 */
  send(message: { text: string; images: string[] }): Promise<boolean>;
  imageUrl(id: string): string;
  warn(message: string): void;
  retry(): Promise<boolean>;
  abort(): Promise<boolean>;
  decide(target: { message: number; change: number; accept: boolean }): Promise<boolean>;
  reveal(path: string): void;
}

export interface OpeningChat {
  render(view: ChatView): void;
  reset(): void;
}

const GREETING =
  "告诉我你想玩什么样的角色、什么样的故事，我来填左边的表。只有一个模糊的念头也行，一起慢慢想。你自己写过的内容，我要改会先问你。";
/** 离底部这么近就算在看最新的话，新内容来时跟着滚。 */
const FOLLOW_PX = 80;

export function createOpeningChat(actions: OpeningChatActions): OpeningChat {
  const log = element("chat-log", HTMLElement);
  const form = element("chat-form", HTMLFormElement);
  const input = element("chat-input", HTMLTextAreaElement);
  const send = element("chat-send", HTMLButtonElement);
  const abort = element("chat-abort", HTMLButtonElement);
  const tray = createImageTray(element("chat", HTMLElement), (message) => actions.warn(message));
  let running = false;
  let sending = false;
  /** 已画出的消息；没变的不重画，流式输出时才不会丢掉选区和焦点。 */
  let rendered: string[] = [];

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value;
    const images = tray.images();
    if (running || sending || tray.busy() || (text.trim() === "" && images.length === 0)) {
      return;
    }
    sending = true;
    void actions
      .send({ text, images })
      .then((sent) => {
        if (!sent) {
          return;
        }
        // 等待时又打了字、加了图就留着。
        if (input.value === text) {
          input.value = "";
        }
        tray.remove(images);
      })
      .finally(() => {
        sending = false;
      });
  });
  input.addEventListener("keydown", (event) => {
    // 输入法选字时的回车不是发送。
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  abort.addEventListener("click", () => void actions.abort());

  return {
    reset: () => {
      rendered = [];
      log.replaceChildren();
      input.value = "";
      tray.reset();
    },
    render: (view) => {
      ({ running } = view);
      send.hidden = running;
      abort.hidden = !running;
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_PX;
      if (view.messages.length === 0) {
        log.replaceChildren(node("p", GREETING));
        rendered = [];
        return;
      }
      if (rendered.length === 0) {
        log.replaceChildren();
      }
      const next = view.messages.map((message, index) =>
        JSON.stringify({ message, live: running && index === view.messages.length - 1 }),
      );
      view.messages.forEach((message, index) => {
        if (rendered[index] === next[index]) {
          return;
        }
        const drawn = messageElement(message, index, {
          actions,
          live: running && index === view.messages.length - 1,
          last: index === view.messages.length - 1,
        });
        const existing = log.children[index];
        if (existing === undefined) {
          log.append(drawn);
        } else {
          existing.replaceWith(drawn);
        }
      });
      rendered = next;
      if (follow) {
        log.scrollTop = log.scrollHeight;
      }
    },
  };
}

function messageElement(
  message: ChatMessageView,
  index: number,
  options: { actions: OpeningChatActions; live: boolean; last: boolean },
): HTMLElement {
  const { actions, live, last } = options;
  if (message.role === "player") {
    const said = node("div");
    said.className = "player";
    if (message.text !== "") {
      said.append(node("p", message.text));
    }
    said.append(...message.images.map((id) => sentImage(actions.imageUrl(id))));
    return said;
  }
  const answer = node("div");
  answer.className = "answer";
  answer.append(renderMarkdown(message.text));
  if (message.changes.length > 0) {
    const list = node("ul");
    list.className = "changes";
    list.append(
      ...message.changes.map((change, position) =>
        changeElement(change, actions, (accept) =>
          actions.decide({ message: index, change: position, accept }),
        ),
      ),
    );
    answer.append(list);
  }
  if (live) {
    const waiting = node("p", message.text === "" ? "在想…" : "还在写…");
    waiting.className = "progress";
    waiting.role = "status";
    answer.append(waiting);
  }
  if (message.failure !== null) {
    const failure = node("div");
    failure.className = "recover";
    failure.append(node("span", message.failure));
    if (last) {
      failure.append(actionButton("重试", () => void actions.retry()));
    }
    answer.append(failure);
  }
  return answer;
}

function sentImage(url: string): HTMLElement {
  const link = node("a");
  link.href = url;
  link.target = "_blank";
  const image = node("img");
  image.src = url;
  image.alt = "发给助手的图片";
  link.append(image);
  return link;
}

function changeElement(
  change: Change,
  actions: OpeningChatActions,
  decide: (accept: boolean) => Promise<boolean>,
): HTMLElement {
  const item = node("li");
  item.className = change.status;
  const path = actionButton(
    change.status === "proposed" ? `想改「${change.label}」` : change.label,
    () => actions.reveal(change.path),
  );
  path.className = "quiet path";
  const buttons = node("span");
  buttons.className = "actions";
  const add = (label: string, accept: boolean): void => {
    const button = actionButton(label, () => {
      button.disabled = true;
      void decide(accept).finally(() => {
        button.disabled = false;
      });
    });
    button.className = "quiet";
    button.ariaLabel = `${label}「${change.label}」的改动`;
    buttons.append(button);
  };
  if (change.status === "proposed") {
    add("采用", true);
    add("不用", false);
  } else if (change.status === "applied") {
    add("撤销", false);
  } else {
    buttons.append(node("span", "没有采用"));
  }
  item.append(path, buttons);
  if (change.beforeText !== "" && change.status !== "undone") {
    const old = node("p", `原来：${change.beforeText}`);
    old.className = "old";
    item.append(old);
  }
  item.append(node("p", change.afterText === "" ? "清空" : change.afterText));
  return item;
}
