import type { GameStatus, GameView, TurnView } from "../host/game-view.ts";
import type { LobbyView } from "../host/web-server.ts";

import { renderMarkdown } from "./markdown.ts";

type GameContent = Omit<GameView, "status">;
type BranchView = GameContent["branches"][number];
type SaveSummary = LobbyView["games"][number];

const START_COMMAND = /^\/skill:start-game\s+/u;
const CANON_RELATION_HINTS: Partial<Record<string, string>> = {
  play: "身世和人际关系都照原作。",
  replace: "这个世界没有原来那个人。别人来找你的理由照旧，具体经历按你的角色重写。",
  seat: "原来那个人还在，只是没能参战；你不继承身世和恩怨。",
};
const BRANCH_LABELS = { opening: "开局", rewind: "回退", reroll: "重写" } as const;
const BRANCH_TAB = "branches";

const lobby = element("lobby", HTMLElement);
const saves = element("saves", HTMLUListElement);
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
const opening = element("opening", HTMLFormElement);
const presetSelect = element("preset", HTMLSelectElement);
const stances = element("stances", HTMLElement);
const canonRoleField = element("canon-role-field", HTMLElement);
const canonRole = element("canon-role", HTMLSelectElement);
const canonRelation = element("canon-relation", HTMLSelectElement);
const canonRoleHint = element("canon-role-hint", HTMLElement);
const gender = element("gender", HTMLSelectElement);
const trueNameField = element("true-name-field", HTMLElement);
const trueName = element("true-name", HTMLInputElement);
const description = element("description", HTMLTextAreaElement);
const newcomer = element("newcomer", HTMLInputElement);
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
let canonRoles: LobbyView["opening"]["canonRoles"] = [];
let selectedTab = "status";
let noticeTimer: number | undefined;
/** 新回合要等进行中的留白撑开后才能滚到顶部，而状态事件晚于正文事件。 */
let scrollPending = false;
/** 已渲染的回合，按序号缓存；没变的回合不重建，保住选区与展开状态。 */
let renderedTurns: string[] = [];

window.addEventListener("hashchange", () => void open());
createForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void create();
});
opening.addEventListener("submit", (event) => {
  event.preventDefault();
  void start();
});
stances.addEventListener("change", renderCanonRoles);
presetSelect.addEventListener("change", renderCanonRoles);
canonRole.addEventListener("change", renderCanonRelation);
canonRelation.addEventListener("change", renderCanonRelation);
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
temperature.addEventListener("change", () => {
  if (temperature.reportValidity()) {
    void changeRender({
      temperature: temperature.value === "" ? null : temperature.valueAsNumber,
    });
  }
});
exportPlayer.addEventListener("change", renderExportLinks);
togglePanels.addEventListener("click", () => {
  const isOpen = panels.classList.toggle("open");
  togglePanels.setAttribute("aria-expanded", String(isOpen));
});
window.setInterval(tickElapsed, 1000);
void open();

async function open(): Promise<void> {
  events?.close();
  events = undefined;
  content = undefined;
  status = { kind: "idle" };
  renderedTurns = [];
  turnList.replaceChildren();
  panel.replaceChildren();
  const id = location.hash.slice(1);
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
  renderSaves(view);
  renderOpeningOptions(view.opening);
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
  source.addEventListener("status", (event: MessageEvent<string>) => {
    status = parse<GameStatus>(event.data);
    renderStatus();
  });
  source.addEventListener("error", () => {
    if (source.readyState === EventSource.CLOSED) {
      show("打不开这份存档。");
    }
  });
  input.focus();
}

async function create(): Promise<void> {
  const created = await request<{ id: string }>("/api/games", { title: createTitle.value });
  if (created === undefined) {
    return;
  }
  createTitle.value = "";
  gameId = created.id;
  location.hash = created.id;
}

async function start(): Promise<void> {
  const stance = selectedStance();
  await act("start", {
    presetId: presetSelect.value,
    stance,
    ...(canonRole.value === ""
      ? {}
      : { canonRole: { id: canonRole.value, relation: canonRelation.value } }),
    gender: gender.value,
    newcomer: newcomer.checked,
    trueName: trueNameField.hidden ? "" : trueName.value,
    description: description.value,
  });
}

function selectedStance(): string {
  const checked = stances.querySelector("input:checked");
  return checked instanceof HTMLInputElement ? checked.value : "";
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
    const response = await fetch(
      path,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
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

function renderSaves(view: LobbyView): void {
  if (view.games.length === 0) {
    const empty = node("li", "还没有存档。");
    empty.className = "empty";
    saves.replaceChildren(empty);
    return;
  }
  saves.replaceChildren(
    ...view.games.map((game) => {
      const item = node("li");
      renderSave(item, game);
      return item;
    }),
  );
}

function renderSave(item: HTMLLIElement, game: SaveSummary): void {
  const link = node("a", game.title);
  link.href = `#${game.id}`;
  link.append(timeElement(game.updatedAt));
  const rename = actionButton("重命名", () => {
    const field = node("input");
    field.value = game.title;
    field.maxLength = createTitle.maxLength;
    field.ariaLabel = `「${game.title}」的新名字`;
    editSave(item, game, {
      content: field,
      confirm: "保存",
      focus: field,
      run: () => changeSave(game.id, "rename", { title: field.value }),
      restore: 0,
    });
    field.select();
  });
  rename.className = "quiet";
  rename.ariaLabel = `重命名「${game.title}」`;
  const remove = actionButton("删除", () => {
    editSave(item, game, {
      content: node("p", `删除「${game.title}」？所有分支都会一起删除，无法恢复。`),
      confirm: "删除",
      run: () => changeSave(game.id, "delete"),
      restore: 1,
    });
  });
  remove.className = "quiet";
  remove.ariaLabel = `删除「${game.title}」`;
  item.replaceChildren(link, rename, remove);
}

interface InlineEdit {
  content: HTMLElement;
  confirm: string;
  /** 缺省落在「取消」上，免得误按回车就删掉。 */
  focus?: HTMLElement;
  run: () => Promise<void>;
  close: () => void;
}

/** 就地把一行存档换成表单；取消或按 Esc 恢复原样。 */
function editSave(
  item: HTMLLIElement,
  game: SaveSummary,
  { restore, ...edit }: Omit<InlineEdit, "close"> & { restore: number },
): void {
  replaceWithForm(item, {
    ...edit,
    close: () => {
      renderSave(item, game);
      item.querySelectorAll("button")[restore]?.focus();
    },
  });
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
}

async function changeSave(
  id: string,
  action: "rename" | "delete",
  body: Record<string, unknown> = {},
): Promise<void> {
  if ((await request(`/api/games/${id}/${action}`, body)) === undefined) {
    return;
  }
  const view = await request<LobbyView>("/api/lobby");
  if (view !== undefined) {
    renderSaves(view);
    // 表单已经不在了；焦点落到改过的那一行，删掉的话回到新建框。
    (saves.querySelector<HTMLElement>(`a[href="#${id}"]`) ?? createTitle).focus();
  }
}

/** 可选的原作人物随世界线和立场变化。 */
function renderCanonRoles(): void {
  const roles = canonRoles.filter(
    (role) => role.presetId === presetSelect.value && role.stance === selectedStance(),
  );
  canonRoleField.hidden = roles.length === 0;
  canonRole.replaceChildren(
    new Option("不指定", ""),
    ...roles.map(({ id, label }) => new Option(label, id)),
  );
  renderCanonRelation();
}

function renderCanonRelation(): void {
  const chosen = canonRole.value !== "";
  canonRelation.hidden = !chosen;
  canonRoleHint.textContent = chosen
    ? (CANON_RELATION_HINTS[canonRelation.value] ?? "")
    : "由 GM 安排一个牵动最小的参战位置，原作里的那个人还在。";
  trueNameField.hidden =
    selectedStance() !== "servant" || (chosen && canonRelation.value === "play");
}

/** 选项只建一次：回退到开局时，表单还留着上次的选择。 */
function renderOpeningOptions(options: LobbyView["opening"]): void {
  if (presetSelect.options.length > 0) {
    return;
  }
  presetSelect.replaceChildren(...options.presets.map(({ id, label }) => new Option(label, id)));
  canonRoles = options.canonRoles;
  canonRelation.replaceChildren(
    ...options.canonRelations.map(({ id, label }) => new Option(label, id)),
  );
  stances.replaceChildren(
    ...options.stances.map(({ id, label }, index) => {
      const radio = node("input");
      radio.type = "radio";
      radio.name = "stance";
      radio.value = id;
      radio.defaultChecked = index === 0;
      const choice = node("label");
      choice.append(radio, label);
      return choice;
    }),
  );
  renderCanonRoles();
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
  article.append(prose, footer);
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

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = node("button", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.textContent = text;
  return created;
}

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) {
    throw new Error(`页面缺少 #${id}`);
  }
  return found;
}

/** 数据只来自同源的本机服务，形状由共享的类型约束。 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- 见上。
function parse<T>(text: string): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 见上。
  return JSON.parse(text) as T;
}
