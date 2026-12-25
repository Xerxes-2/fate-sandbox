import type { GameStatus, GameView, TurnView } from "../host/game-view.ts";
import type { LobbyView } from "../host/web-server.ts";

import { actionButton, element, node } from "./dom.ts";
import { renderMarkdown } from "./markdown.ts";
import { createOpeningChat } from "./opening-chat.ts";
import { createOpeningForm } from "./opening-form.ts";

type GameContent = Omit<GameView, "status" | "opening">;
type BranchView = GameContent["branches"][number];
type SaveSummary = LobbyView["games"][number];

const START_COMMAND = /^\/skill:start-game\s+/u;
const KEEPALIVE_MAX_BYTES = 60 * 1024;
const BRANCH_LABELS = { opening: "开局", rewind: "回退", reroll: "重写" } as const;
const BRANCH_TAB = "branches";
const CHAT_TAB = "chat";

const lobby = element("lobby", HTMLElement);
const saves = element("saves", HTMLUListElement);
const templatesSection = element("templates-section", HTMLElement);
const templateList = element("templates", HTMLUListElement);
const templateMenu = element("template", HTMLElement);
const templateForm = element("template-form", HTMLElement);
const createForm = element("create", HTMLFormElement);
const createTitle = element("create-title", HTMLInputElement);
const gamePage = element("game", HTMLElement);
const title = element("title", HTMLElement);
const modelSelect = element("model", HTMLSelectElement);
const renderModel = element("render-model", HTMLSelectElement);
const temperature = element("temperature", HTMLInputElement);
const openExport = element("open-export", HTMLButtonElement);
const exportPlayer = element("export-player", HTMLInputElement);
const exportMarkdown = element("export-md", HTMLAnchorElement);
const exportHtml = element("export-html", HTMLAnchorElement);
const panels = element("panels", HTMLElement);
const togglePanels = element("toggle-panels", HTMLButtonElement);
const tabs = element("tabs", HTMLElement);
const panel = element("panel", HTMLElement);
const chatPanel = element("chat", HTMLElement);
const chatModel = element("chat-model", HTMLSelectElement);
const chatModelField = element("chat-model-field", HTMLElement);
const opening = element("opening", HTMLFormElement);
const turnList = element("turns", HTMLElement);
const live = element("live", HTMLElement);
const composer = element("composer", HTMLFormElement);
const choices = element("choices", HTMLElement);
const input = element("input", HTMLTextAreaElement);
const send = element("send", HTMLButtonElement);
const abort = element("abort", HTMLButtonElement);
const notice = element("notice", HTMLElement);

let gameId: string | undefined;
let content: GameContent | undefined;
let status: GameStatus = { kind: "idle" };
let events: EventSource | undefined;
let models: readonly string[] = [];
let templates: readonly string[] = [];
let openingView: GameView["opening"] = null;
let selectedTab = "status";
let noticeTimer: number | undefined;
/** 新回合要等进行中的留白撑开后才能滚到顶部，而状态事件晚于正文事件。 */
let scrollPending = false;
/** 已渲染的回合，按序号缓存；没变的回合不重建，保住选区与展开状态。 */
let renderedTurns: string[] = [];

const openingForm = createOpeningForm((edits) => act("save-opening", edits));
const openingChat = createOpeningChat({
  // 助手要看到玩家刚写的字，所以先存表再发话。
  send: async (message) => (await openingForm.flush()) && act("chat", { ...message }),
  imageUrl: (id) => `/api/games/${gameId}/chat-images/${id}`,
  warn: show,
  retry: async () => (await openingForm.flush()) && act("chat-retry"),
  abort: () => act("chat-abort"),
  decide: async (target) => (await openingForm.flush()) && act("decide-change", { ...target }),
  reveal: (path) => {
    panels.classList.remove("open");
    togglePanels.setAttribute("aria-expanded", "false");
    openingForm.reveal(path);
  },
});

window.addEventListener("hashchange", () => void open());
window.addEventListener("pagehide", () => void openingForm.flush());
createForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void create({ title: createTitle.value });
});
opening.addEventListener("submit", (event) => {
  event.preventDefault();
  void start();
});
composer.addEventListener("submit", (event) => {
  event.preventDefault();
  void submit(input.value);
});
input.addEventListener("keydown", (event) => {
  // 输入法选字时的回车不是发送。
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
});
abort.addEventListener("click", () => void act("abort"));
modelSelect.addEventListener(
  "change",
  () => void changeSetting("model", { model: modelSelect.value }),
);
renderModel.addEventListener(
  "change",
  () => void changeRender({ model: renderModel.value === "" ? null : renderModel.value }),
);
chatModel.addEventListener(
  "change",
  () =>
    void changeSetting("chat-model", { model: chatModel.value === "" ? null : chatModel.value }),
);
temperature.addEventListener("change", () => {
  if (temperature.reportValidity()) {
    void changeRender({
      temperature: temperature.value === "" ? null : temperature.valueAsNumber,
    });
  }
});
exportPlayer.addEventListener("change", renderExportLinks);
templateMenu.addEventListener("toggle", (event) => {
  if (event.newState === "open" && gameId !== undefined) {
    const close = (): void => templateMenu.hidePopover();
    replaceWithForm(templateForm, templateEdit(gameId, content?.title ?? "", close));
  }
});
togglePanels.addEventListener("click", () => {
  const isOpen = panels.classList.toggle("open");
  togglePanels.setAttribute("aria-expanded", String(isOpen));
});
window.setInterval(tickElapsed, 1000);
void open();

async function open(): Promise<void> {
  const id = location.hash.slice(1);
  if (gameId !== undefined) {
    void openingForm.flush();
  }
  openingForm.reset();
  openingChat.reset();
  openingView = null;
  events?.close();
  events = undefined;
  content = undefined;
  status = { kind: "idle" };
  renderedTurns = [];
  turnList.replaceChildren();
  panel.replaceChildren();
  gameId = id === "" ? undefined : id;
  lobby.hidden = gameId !== undefined;
  gamePage.hidden = gameId === undefined;
  renderExportLinks();

  const view = await request<LobbyView>("/api/lobby");
  // 等待期间可能又换了存档；只有最后一次打开的算数，否则两份存档会抢着刷新页面。
  if (view === undefined || location.hash.slice(1) !== id) {
    return;
  }
  models = view.models;
  renderLobby(view);
  openingForm.setOptions(view.opening);
  if (gameId === undefined) {
    document.title = "Fate Sandbox";
    createTitle.focus();
    return;
  }
  const source = new EventSource(`/api/games/${gameId}/events`);
  events = source;
  source.addEventListener("game", (event: MessageEvent<string>) => {
    content = parse<GameContent>(event.data);
    renderGame(content);
  });
  source.addEventListener("opening", (event: MessageEvent<string>) => {
    renderOpening(parse<GameView["opening"]>(event.data));
  });
  source.addEventListener("status", (event: MessageEvent<string>) => {
    status = parse<GameStatus>(event.data);
    renderStatus();
  });
  source.addEventListener("error", () => {
    if (source.readyState === EventSource.CLOSED) {
      location.hash = "";
      show("打不开这份存档，可能是旧版本留下的。可以删除它，或另开新局。");
    }
  });
  input.focus();
}

async function create(body: { title: string; template?: string }): Promise<void> {
  const created = await request<{ id: string }>("/api/games", body);
  if (created === undefined) {
    return;
  }
  createTitle.value = "";
  gameId = created.id;
  location.hash = created.id;
}

async function start(): Promise<void> {
  if (await openingForm.flush()) {
    await act("start");
  }
}

async function submit(text: string): Promise<void> {
  if (text.trim() === "" || isBusy()) {
    return;
  }
  if (await act("submit", { text })) {
    input.value = "";
  }
}

async function rewind(turn: TurnView): Promise<void> {
  const isOpening = content?.turns[0]?.inputId === turn.inputId;
  if ((await act("rewind", { inputId: turn.inputId })) && !isOpening) {
    input.value = turn.playerInput;
    input.focus();
  }
}

async function act(action: string, body: Record<string, unknown> = {}): Promise<boolean> {
  return (await request(`/api/games/${gameId}/${action}`, body)) !== undefined;
}

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T | undefined> {
  try {
    const payload = JSON.stringify(body);
    const response = await fetch(
      path,
      body === undefined
        ? {}
        : {
            method: "POST",
            // 关闭页面时最后一次保存也要送到；浏览器不许 keepalive 请求超过 64 KiB。
            keepalive: new Blob([payload]).size < KEEPALIVE_MAX_BYTES,
            headers: { "content-type": "application/json" },
            body: payload,
          },
    );
    const text = await response.text();
    if (!response.ok) {
      show(parse<{ error: string }>(text).error);
      return undefined;
    }
    return parse<T>(text);
  } catch {
    show("连不上本机服务，请确认它还在运行。");
    return undefined;
  }
}

function renderTemplates(names: readonly string[]): void {
  templates = names;
  templatesSection.hidden = names.length === 0;
  templateList.replaceChildren(...names.map((name) => listItem(templateRow(name))));
}

function renderLobby(view: LobbyView): void {
  renderTemplates(view.templates);
  if (view.games.length === 0) {
    const empty = node("li", "还没有存档。");
    empty.className = "empty";
    saves.replaceChildren(empty);
    return;
  }
  saves.replaceChildren(...view.games.map((game) => listItem(saveRow(game))));
}

/** 存档页的一行：主链接或按钮，后面跟着就地展开的操作。 */
interface Row {
  title: string;
  lead: HTMLElement;
  removal: string;
  rename: (title: string) => Promise<void>;
  remove: () => Promise<void>;
  /** 排在改名和删除前面的操作。 */
  more?: { label: string; edit: (close: () => void) => InlineEdit };
}

function saveRow(game: SaveSummary): Row {
  const lead = node("a", game.title);
  lead.href = `#${game.id}`;
  lead.append(timeElement(game.updatedAt));
  return {
    title: game.title,
    lead,
    removal: "所有分支都会一起删除，无法恢复。",
    rename: (next) =>
      changeLobby(`/api/games/${game.id}/rename`, { title: next }, `a[href="#${game.id}"]`),
    remove: () => changeLobby(`/api/games/${game.id}/delete`),
    more: { label: "存为预设", edit: (close) => templateEdit(game.id, game.title, close) },
  };
}

function templateRow(name: string): Row {
  const lead = actionButton(name, () => void create({ title: name, template: name }));
  lead.append(node("span", "用它开新局"));
  return {
    title: name,
    lead,
    removal: "已经开始的存档不受影响。",
    rename: (next) => changeLobby("/api/templates/rename", { name, title: next }),
    remove: () => changeLobby("/api/templates/delete", { name }),
  };
}

function listItem(row: Row): HTMLLIElement {
  const item = node("li");
  renderRow(item, row);
  return item;
}

function renderRow(item: HTMLLIElement, row: Row): void {
  const { title: name, lead, removal, more } = row;
  const action = (label: string, edit: (close: () => void) => InlineEdit): HTMLButtonElement => {
    const button = actionButton(label, () => {
      replaceWithForm(
        item,
        edit(() => {
          renderRow(item, row);
          [...item.querySelectorAll("button")]
            .find(({ textContent }) => textContent === label)
            ?.focus();
        }),
      );
    });
    button.className = "quiet";
    button.ariaLabel = `${label}「${name}」`;
    return button;
  };
  item.replaceChildren(
    lead,
    ...(more === undefined ? [] : [action(more.label, more.edit)]),
    action("重命名", (close) => {
      const field = nameField(name, `「${name}」的新名字`);
      return {
        content: field,
        confirm: "保存",
        focus: field,
        close,
        run: () => row.rename(field.value),
      };
    }),
    action("删除", (close) => ({
      content: node("p", `删除「${name}」？${removal}`),
      confirm: "删除",
      close,
      run: row.remove,
    })),
  );
}

function nameField(value: string, label: string): HTMLInputElement {
  const field = node("input");
  field.value = value;
  field.maxLength = createTitle.maxLength;
  field.ariaLabel = label;
  return field;
}

function templateEdit(id: string, name: string, close: () => void): InlineEdit {
  const field = nameField(name, "预设名");
  const hint = node("p", "已有同名预设，保存会覆盖它。");
  hint.className = "hint";
  const isTaken = (): boolean => templates.includes(field.value.trim());
  const update = (): void => {
    hint.hidden = !isTaken();
  };
  field.addEventListener("input", update);
  update();
  const box = node("div");
  box.className = "template-name";
  box.append(field, hint);
  return {
    content: box,
    confirm: "保存",
    focus: field,
    close,
    run: async () => {
      const body = { name: field.value, replace: isTaken() };
      // 表单上刚写的字也要存进去；在存档页时没有打开的表单。
      if (id === gameId && !(await openingForm.flush())) {
        return;
      }
      if ((await request(`/api/games/${id}/save-template`, body)) === undefined) {
        return;
      }
      close();
      show(`已存为预设「${field.value.trim()}」。`);
      const view = await request<LobbyView>("/api/lobby");
      if (view !== undefined) {
        renderTemplates(view.templates);
      }
    },
  };
}

interface InlineEdit {
  content: HTMLElement;
  confirm: string;
  /** 缺省落在「取消」上，免得误按回车就删掉。 */
  focus?: HTMLElement;
  run: () => Promise<void>;
  close: () => void;
}

function replaceWithForm(parent: HTMLElement, edit: InlineEdit): void {
  const form = node("form");
  form.className = "inline-form";
  const confirm = node("button", edit.confirm);
  confirm.type = "submit";
  const cancel = actionButton("取消", edit.close);
  form.append(edit.content, confirm, cancel);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    confirm.disabled = true;
    void edit.run().finally(() => {
      confirm.disabled = false;
    });
  });
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing) {
      edit.close();
    }
  });
  parent.replaceChildren(form);
  (edit.focus ?? cancel).focus();
  if (edit.focus instanceof HTMLInputElement) {
    edit.focus.select();
  }
}

async function changeLobby(
  path: string,
  body: Record<string, unknown> = {},
  focus?: string,
): Promise<void> {
  if ((await request(path, body)) === undefined) {
    return;
  }
  const view = await request<LobbyView>("/api/lobby");
  if (view !== undefined) {
    renderLobby(view);
    // 表单已经不在了；焦点落到改过的那一行，没有的话回到新建框。
    const row = focus === undefined ? null : saves.querySelector<HTMLElement>(focus);
    (row ?? createTitle).focus();
  }
}

function renderGame(view: GameContent): void {
  title.textContent = view.title;
  document.title = view.title;
  renderSettings(view);
  openExport.disabled = !view.turns.some((turn) => turn.delivery !== null);
  renderTurns(view.turns);
  // 正在给分支起名时不重建面板，否则打到一半的字会丢。
  if (panel.querySelector("form") === null) {
    renderPanels(view);
  }
  renderStatus();
}

function renderOpening(view: GameView["opening"]): void {
  const switched = (view === null) !== (openingView === null);
  openingView = view;
  gamePage.classList.toggle("with-chat", view !== null);
  chatModelField.hidden = view === null;
  togglePanels.textContent = view === null ? "档案" : "助手";
  if (view !== null) {
    openingForm.sync(view.values, view.assisted);
    openingChat.render(view.chat);
    renderChatModel(view.chat.model);
  }
  if (switched && content !== undefined) {
    renderPanels(content);
  }
}

function renderChatModel(model: string | null): void {
  fillModels(chatModel, model ?? "", [new Option("跟随结算模型", "")]);
}

function renderSettings(view: GameContent): void {
  fillModels(modelSelect, view.model, []);
  const { choice, defaults } = view.render;
  const fallback = defaults.model === null ? "跟随结算模型" : `默认（${defaults.model}）`;
  fillModels(renderModel, choice.model ?? "", [new Option(fallback, "")]);
  temperature.placeholder =
    defaults.temperature === null ? "模型默认" : `默认（${defaults.temperature}）`;
  // 正在输入时不覆盖。
  if (document.activeElement !== temperature) {
    temperature.value = choice.temperature === null ? "" : String(choice.temperature);
  }
}

function fillModels(select: HTMLSelectElement, current: string, extra: HTMLOptionElement[]): void {
  const listed = current === "" || models.includes(current) ? models : [current, ...models];
  select.replaceChildren(...extra, ...listed.map((model) => new Option(model, model)));
  select.value = current;
}

async function changeRender(change: Partial<GameContent["render"]["choice"]>): Promise<void> {
  if (content !== undefined) {
    await changeSetting("render-settings", { ...content.render.choice, ...change });
  }
}

/** 没改成时，控件要退回实际生效的值。 */
async function changeSetting(action: string, body: Record<string, unknown>): Promise<void> {
  if (!(await act(action, body)) && content !== undefined) {
    renderSettings(content);
    renderChatModel(openingView?.chat.model ?? null);
  }
}

function renderExportLinks(): void {
  const player = exportPlayer.checked ? "1" : "0";
  exportMarkdown.href = `/api/games/${gameId}/book?format=md&player=${player}`;
  exportHtml.href = `/api/games/${gameId}/book?format=html&player=${player}`;
}

function renderTurns(turns: readonly TurnView[]): void {
  const grew = turns.length > renderedTurns.length && renderedTurns.length > 0;
  const next = turns.map((turn, index) =>
    JSON.stringify({ turn, isLast: index === turns.length - 1 }),
  );
  turns.forEach((turn, index) => {
    if (renderedTurns[index] === next[index]) {
      return;
    }
    const article = turnElement(turn, index === turns.length - 1);
    const existing = turnList.children[index];
    if (existing === undefined) {
      turnList.append(article);
    } else {
      existing.replaceWith(article);
    }
  });
  while (turnList.children.length > turns.length) {
    turnList.lastElementChild?.remove();
  }
  const isFirstLoad = renderedTurns.length === 0;
  renderedTurns = next;
  // 新的一轮滚到顶部，从头读；流式输出期间不跟随滚动。
  if (grew || isFirstLoad) {
    scrollPending = grew;
    turnList.lastElementChild?.scrollIntoView({ block: "start" });
  }
}

function turnElement(turn: TurnView, isLast: boolean): HTMLElement {
  const article = node("article");
  const player = node("p", turn.playerInput.replace(START_COMMAND, ""));
  player.className = "player";
  article.append(player);
  if (turn.delivery === null) {
    return article;
  }
  const prose = node("div");
  prose.className = "prose";
  prose.append(renderMarkdown(turn.delivery.text));
  const exchanges = turn.delivery.exchanges.map((line) => {
    const verdict = node("p", line);
    verdict.className = "exchange";
    return verdict;
  });
  const footer = node("div");
  footer.className = "turn-footer";
  if (isLast && turn.delivery.kind !== "direct-reply") {
    footer.append(actionButton("重写这段", () => void act("reroll")));
  }
  footer.append(actionButton("回到这次行动之前", () => void rewind(turn)));
  if (turn.delivery.resolvedChanges.length > 0) {
    const details = node("details");
    const list = node("ul");
    list.append(...turn.delivery.resolvedChanges.map((change) => node("li", change)));
    details.append(node("summary", "本轮结算"), list);
    footer.append(details);
  }
  article.append(prose, ...exchanges, footer);
  return article;
}

function renderStatus(): void {
  const busy = isBusy();
  send.hidden = busy;
  abort.hidden = !busy;
  const last = content?.turns.at(-1);
  opening.hidden = busy || content === undefined || last !== undefined;
  composer.hidden = !opening.hidden;
  choices.replaceChildren(
    ...(status.kind === "idle" ? (last?.delivery?.suggestedActions ?? []) : []).map((text) =>
      actionButton(text, () => void submit(text)),
    ),
  );
  live.classList.toggle("busy", busy);
  live.replaceChildren(...liveContent());
  if (busy && scrollPending) {
    scrollPending = false;
    turnList.lastElementChild?.scrollIntoView({ block: "start" });
  }
}

function liveContent(): HTMLElement[] {
  switch (status.kind) {
    case "idle":
      return [];
    case "settling":
      return [settlingLine(status.label, status.startedAt)];
    case "rendering": {
      if (status.preview === "") {
        return [progress(status.label)];
      }
      const draft = node("div");
      draft.className = "prose draft";
      draft.append(renderMarkdown(status.preview));
      return [progress(status.label), draft];
    }
    case "failed":
      return [recovery(status.message, "重试这一轮", "retry")];
    case "undelivered":
      return [recovery("本轮已经结算，正文还没有写出来。", "写出正文", "render")];
    default:
      return status satisfies never;
  }
}

function settlingLine(label: string, startedAt: number): HTMLElement {
  const line = progress(label);
  const elapsed = node("span", elapsedText(startedAt));
  elapsed.className = "elapsed";
  elapsed.dataset["startedAt"] = String(startedAt);
  // 每秒都在变；读屏只需要听到步骤变化。
  elapsed.ariaHidden = "true";
  line.append(elapsed);
  return line;
}

function elapsedText(startedAt: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function tickElapsed(): void {
  const elapsed = live.querySelector<HTMLElement>(".elapsed");
  if (elapsed !== null) {
    elapsed.textContent = elapsedText(Number(elapsed.dataset["startedAt"]));
  }
}

function progress(label: string): HTMLElement {
  const line = node("p", `${label}…`);
  line.className = "progress";
  return line;
}

function recovery(message: string, label: string, action: string): HTMLElement {
  const box = node("div");
  box.className = "recover";
  box.append(
    node("span", message),
    actionButton(label, () => void act(action)),
  );
  const last = content?.turns.at(-1);
  if (last !== undefined) {
    box.append(actionButton("改写这次行动", () => void rewind(last)));
  }
  return box;
}

function renderPanels(view: GameContent): void {
  const entries = [
    ...(openingView === null ? [] : [{ id: CHAT_TAB, label: "助手" }]),
    ...view.panels.map(({ id, title: label }) => ({ id, label })),
    { id: BRANCH_TAB, label: "分支" },
  ];
  const current = entries.some((entry) => entry.id === selectedTab)
    ? selectedTab
    : (entries[0]?.id ?? BRANCH_TAB);
  tabs.replaceChildren(
    ...entries.map(({ id, label }) => {
      const tab = actionButton(label, () => {
        selectedTab = id;
        renderPanels(view);
      });
      tab.role = "tab";
      tab.ariaSelected = String(id === current);
      return tab;
    }),
  );
  chatPanel.hidden = current !== CHAT_TAB;
  panel.hidden = !chatPanel.hidden;
  const selected = view.panels.find((entry) => entry.id === current);
  panel.replaceChildren(
    selected === undefined ? branchList(view.branches) : renderMarkdown(selected.markdown),
  );
}

function branchList(branches: GameContent["branches"]): HTMLElement {
  const list = node("ul");
  list.className = "branches";
  list.append(
    ...branches.map((branch) => {
      const item = node("li");
      renderBranch(item, branch);
      return item;
    }),
  );
  return list;
}

function renderBranch(item: HTMLLIElement, branch: BranchView): void {
  const name = branchName(branch);
  const select = actionButton("", () => void act("branch", { branchId: branch.id }));
  select.className = "branch";
  select.ariaCurrent = String(branch.active);
  const heading = node("span", name);
  heading.className = "branch-name";
  const origin = node("small", `${BRANCH_LABELS[branch.origin]} · `);
  origin.append(timeElement(branch.createdAt));
  select.append(heading, origin);
  const rename = actionButton("改名", () => {
    const field = node("input");
    field.value = branch.label ?? "";
    field.placeholder = "留空则显示进度";
    field.maxLength = createTitle.maxLength;
    field.ariaLabel = `「${name}」的新名字`;
    replaceWithForm(item, {
      content: field,
      confirm: "保存",
      focus: field,
      run: async () => {
        if (await act("rename-branch", { branchId: branch.id, label: field.value })) {
          closeBranchForm();
        }
      },
      close: closeBranchForm,
    });
  });
  rename.className = "quiet";
  rename.ariaLabel = `给「${name}」改名`;
  item.replaceChildren(select, rename);
}

function branchName(branch: BranchView): string {
  if (branch.label !== null) {
    return branch.label;
  }
  if (branch.turnCount === 0) {
    return "还没有行动";
  }
  return `第 ${branch.turnCount} 轮：${branch.lastInput.replace(START_COMMAND, "")}`;
}

function closeBranchForm(): void {
  if (content !== undefined) {
    renderPanels(content);
  }
  tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
}

function isBusy(): boolean {
  return status.kind === "settling" || status.kind === "rendering";
}

function show(message: string): void {
  notice.textContent = message;
  notice.hidden = false;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    notice.hidden = true;
  }, 6000);
}

function timeElement(timestamp: number): HTMLTimeElement {
  const date = new Date(timestamp);
  const time = node(
    "time",
    date.toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" }),
  );
  time.dateTime = date.toISOString();
  return time;
}

/** 数据只来自同源的本机服务，形状由共享的类型约束。 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- 见上。
function parse<T>(text: string): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 见上。
  return JSON.parse(text) as T;
}
