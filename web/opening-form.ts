import type { OpeningValues } from "../engine/core/campaign/opening-edits.ts";
import type { FieldRow, FieldValue, OpeningField } from "../engine/core/campaign/opening-fields.ts";
import type { OpeningOptions, PresetOption } from "../engine/prompt-assembly/opening-request.ts";

import { actionButton, element, node } from "./dom.ts";

const SAVE_DELAY_MS = 600;
const RELATION_HINTS: Partial<Record<string, string>> = {
  play: "身世、人际关系和真名都照原作。",
  replace: "这个世界没有原来那个人。别人来找你的理由照旧，具体经历按你的角色重写。",
  seat: "原来那个人还在，只是没能参战；你不继承身世和恩怨。",
};

export interface OpeningForm {
  /** 控件按选项生成，只建一次。 */
  setOptions(options: OpeningOptions): void;
  /** 换了存档：丢掉页面上的内容，下一次 `sync` 重新填入。 */
  reset(): void;
  /** 填入服务端的最新内容；玩家正在改、还没保存的字段不动。 */
  sync(values: OpeningValues, assisted: readonly string[]): void;
  /** 立刻保存还没保存的改动；没存上时返回 false。 */
  flush(): Promise<boolean>;
  /** 滚到某个字段并选中。 */
  reveal(path: string): void;
}

/** 一个字段的控件；空值表示没写。 */
interface Control {
  root: HTMLElement;
  read(): FieldValue;
  load(value: FieldValue | undefined): void;
}
type Group = Map<string, Control>;

interface Fields {
  read(): OpeningValues;
  /** 填入 `paths` 列出的字段。 */
  load(values: OpeningValues, paths: ReadonlySet<string>): void;
  /** 字段在页面上的位置；当前世界线或身份用不上时没有。 */
  root(path: string): HTMLElement | undefined;
}

export function createOpeningForm(save: (edits: OpeningValues) => Promise<boolean>): OpeningForm {
  const form = element("opening", HTMLFormElement);
  let fields: Fields | undefined;
  let timer: number | undefined;
  /** 每个字段最近一次与服务端一致时，控件里的内容。 */
  let synced: OpeningValues = {};
  /** 已经处理过的服务端内容；没变的字段不重填，过时的推送也就不会盖掉刚保存的字。 */
  let seen: OpeningValues = {};
  let latest: { values: OpeningValues; assisted: readonly string[] } | undefined;
  let saving: Promise<boolean> = Promise.resolve(true);

  const unsaved = (): OpeningValues =>
    fields === undefined || latest === undefined
      ? {}
      : Object.fromEntries(
          Object.entries(fields.read()).filter(([path, value]) => !same(value, synced[path])),
        );
  const apply = (): void => {
    if (fields === undefined || latest === undefined) {
      return;
    }
    const { values, assisted } = latest;
    const mine = unsaved();
    const incoming = Object.keys(values).filter(
      (path) => !same(values[path], seen[path]) && !Object.hasOwn(mine, path),
    );
    if (incoming.length > 0) {
      fields.load({ ...values, ...mine }, new Set(incoming));
      const shown = fields.read();
      const pick = (source: OpeningValues): OpeningValues =>
        Object.fromEntries(
          incoming.flatMap((path) => {
            const value = source[path];
            return value === undefined ? [] : [[path, value]];
          }),
        );
      seen = { ...seen, ...pick(values) };
      // 记控件实际显示的内容：单行框会去掉换行，不能因此当成玩家改过。
      synced = { ...synced, ...pick(shown) };
    }
    const edited = unsaved();
    const marked = new Set(
      assisted.filter((path) => !Object.hasOwn(edited, path)).map((path) => fields?.root(path)),
    );
    for (const path of Object.keys(values)) {
      const root = fields.root(path);
      root?.classList.toggle("assisted", marked.has(root));
    }
  };
  const flush = (): Promise<boolean> => {
    window.clearTimeout(timer);
    const edits = unsaved();
    if (Object.keys(edits).length === 0) {
      return saving;
    }
    // 立刻算作已保存并发出去：换存档时页面随后就清空，等不到下一刻再读控件。
    const before = synced;
    synced = { ...synced, ...edits };
    saving = save(edits).then((saved) => {
      if (!saved) {
        for (const path of Object.keys(edits)) {
          const value = before[path];
          if (value !== undefined && same(synced[path], edits[path])) {
            synced = { ...synced, [path]: value };
          }
        }
      }
      return saved;
    });
    return saving;
  };
  const changed = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  form.addEventListener("input", changed);

  return {
    flush,
    setOptions: (options) => {
      fields ??= buildFields(element("opening-fields", HTMLElement), options, changed);
    },
    reset: () => {
      window.clearTimeout(timer);
      saving = Promise.resolve(true);
      synced = {};
      seen = {};
      latest = undefined;
    },
    sync: (values, assisted) => {
      if (latest === undefined) {
        // 第一次填入时，控件里还是上一份存档的内容，全部换掉。
        synced = fields?.read() ?? {};
      }
      latest = { values, assisted };
      apply();
    },
    reveal: (path) => {
      const root = fields?.root(path);
      if (root === undefined) {
        return;
      }
      const section = root.closest("details");
      if (section !== null) {
        section.open = true;
      }
      root.scrollIntoView({ block: "center" });
      root.querySelector<HTMLElement>("input, select, textarea, button")?.focus({
        preventScroll: true,
      });
    },
  };
}

function buildFields(container: HTMLElement, options: OpeningOptions, changed: () => void): Fields {
  const setup = createSetup(options, () => showSections());
  const sections = options.sections.map(({ title, open, sets }, index) => {
    const groups = sets.map(({ id, fields }) => {
      const group: Group = new Map(
        Object.entries(fields).map(([key, field]) => [key, createControl(field, changed)]),
      );
      const root = node("div");
      root.className = "group";
      root.append(...[...group.values()].map((control) => control.root));
      return { id, group, root };
    });
    const root = node("details");
    const summary = node("summary", title);
    // 剧本和身份决定后面有哪些分组，所以排在第一组最前面。
    root.append(
      summary,
      ...(index === 0 ? [setup.root] : []),
      ...groups.map((group) => group.root),
    );
    // 写明主角是什么身份，选从者时才不会以为在写另一个人。
    const isProtagonist = sets.some(({ id }) => id === "protagonist");
    const showTitle = (role: string): void => {
      summary.textContent = isProtagonist ? `${title}：${role}` : title;
    };
    return { root, open, groups, showTitle };
  });
  const common = new Set(options.sections.flatMap(({ sets }) => sets.map(({ id }) => id)));
  for (const ids of Object.values(options.roleSets)) {
    for (const id of ids) {
      common.delete(id);
    }
  }

  function showSections(): void {
    const { kind, label } = setup.role();
    const active = new Set([...common, ...options.roleSets[kind]]);
    for (const section of sections) {
      for (const { id, root } of section.groups) {
        root.hidden = !active.has(id);
      }
      section.showTitle(label);
      section.root.hidden = section.groups.every(({ root }) => root.hidden);
    }
  }

  const controls = new Map<string, { section: (typeof sections)[number]; control: Control }>(
    sections.flatMap((section) =>
      section.groups.flatMap(({ id, group }) =>
        [...group].map(([key, control]) => [`${id}.${key}`, { section, control }] as const),
      ),
    ),
  );
  container.replaceChildren(...sections.map(({ root }) => root));
  for (const { root, open } of sections) {
    root.open = open;
  }
  return {
    read: () => ({
      ...setup.read(),
      ...Object.fromEntries([...controls].map(([path, { control }]) => [path, control.read()])),
    }),
    load: (values, paths) => {
      if ([...paths].some((path) => !controls.has(path))) {
        setup.load(values);
        showSections();
      }
      for (const path of paths) {
        const target = controls.get(path);
        if (target !== undefined) {
          target.control.load(values[path]);
          target.section.root.open ||= isFilled(target.control.read());
        }
      }
    },
    root: (path) => {
      const root = controls.get(path)?.control.root ?? setup.field(path);
      return root === undefined || root.closest("[hidden]") !== null ? undefined : root;
    },
  };
}

interface Setup {
  root: HTMLElement;
  role(): PresetOption["roles"][number];
  field(path: string): HTMLElement | undefined;
  read(): OpeningValues;
  load(values: OpeningValues): void;
}

/** 剧本、身份、对应的原作人物，以及剧本自己的选项。 */
function createSetup(options: OpeningOptions, roleChanged: () => void): Setup {
  const [firstPreset] = options.presets;
  if (firstPreset === undefined) {
    throw new Error("没有可选的世界线。");
  }
  let preset: PresetOption = firstPreset;
  let role: PresetOption["roles"][number] = preset.roles[0];
  /** 各世界线自己的选项；换走再换回来，选过的还在。 */
  let scenarios: OpeningValues = Object.fromEntries(
    options.presets.flatMap(({ id, fields }) =>
      fields.map((field) => [scenarioPath(id, field.id), ""]),
    ),
  );
  let scenario = new Map<string, Control>();

  const presetSelect = selectOf(options.presets);
  const roles = node("div");
  roles.className = "choices";
  const roleField = node("fieldset");
  roleField.className = "field";
  roleField.append(node("legend", "身份"), roles);
  const canonSelect = node("select");
  const relationSelect = selectOf(options.canonRelations);
  relationSelect.ariaLabel = "主角与原作人物的关系";
  const canonHint = node("p");
  canonHint.className = "hint";
  const canonField = labelledField("对应的原作人物", canonSelect, relationSelect, canonHint);
  const scenarioFields = node("div");
  scenarioFields.className = "group";
  const startsAtHint = node("p");
  startsAtHint.className = "hint";
  const root = node("div");
  root.className = "setup";
  const presetField = labelledField("世界线", presetSelect, startsAtHint);
  root.append(presetField, roleField, canonField, scenarioFields);

  const keepScenario = (): void => {
    scenarios = {
      ...scenarios,
      ...Object.fromEntries([...scenario].map(([path, control]) => [path, control.read()])),
    };
  };
  const showRelation = (): void => {
    const chosen = canonSelect.value !== "";
    relationSelect.hidden = !chosen;
    canonHint.textContent = chosen
      ? (RELATION_HINTS[relationSelect.value] ?? "")
      : "由 GM 安排一个牵动最小的参战位置，原作里的那个人还在。";
  };
  const showRole = (canonRoleId: string): void => {
    for (const { id, kinds } of preset.fields) {
      const control = scenario.get(scenarioPath(preset.id, id));
      if (control !== undefined) {
        control.root.hidden = kinds !== undefined && !kinds.includes(role.kind);
      }
    }
    const available = preset.canonRoles.filter(({ kind }) => kind === role.kind);
    canonField.hidden = available.length === 0;
    canonSelect.replaceChildren(
      new Option("不指定", ""),
      ...available.map(({ id, label }) => new Option(label, id)),
    );
    canonSelect.value = available.some(({ id }) => id === canonRoleId) ? canonRoleId : "";
    showRelation();
    roleChanged();
  };
  const showPreset = (next: PresetOption, roleId: string, canonRoleId: string): void => {
    // 换剧本时尽量保留身份：先找同一个，再找要填的内容相同的。
    const { kind } = role;
    preset = next;
    role =
      next.roles.find(({ id }) => id === roleId) ??
      next.roles.find((option) => option.kind === kind) ??
      next.roles[0];
    startsAtHint.textContent = `默认从当地时间 ${next.startsAt.replace("T", " ")} 开始。`;
    roles.replaceChildren(
      ...next.roles.map((option) =>
        roleChoice(option.label, option === role, () => {
          role = option;
          showRole(canonSelect.value);
        }),
      ),
    );
    scenario = new Map(
      next.fields.map((field) => [
        scenarioPath(next.id, field.id),
        createControl(field, () => undefined),
      ]),
    );
    for (const [path, control] of scenario) {
      control.load(scenarios[path]);
    }
    scenarioFields.replaceChildren(...[...scenario.values()].map((control) => control.root));
    scenarioFields.hidden = scenario.size === 0;
    showRole(canonRoleId);
  };

  presetSelect.addEventListener("input", () => {
    keepScenario();
    const next = options.presets.find(({ id }) => id === presetSelect.value);
    if (next !== undefined) {
      showPreset(next, role.id, canonSelect.value);
    }
  });
  canonSelect.addEventListener("input", showRelation);
  relationSelect.addEventListener("input", showRelation);

  const fieldRoots: Readonly<Record<string, HTMLElement>> = {
    presetId: presetField,
    roleId: roleField,
    canonRoleId: canonField,
    canonRelation: canonField,
  };
  return {
    root,
    role: () => role,
    field: (path) => fieldRoots[path] ?? scenario.get(path)?.root,
    read: () => {
      keepScenario();
      return {
        presetId: preset.id,
        roleId: role.id,
        canonRoleId: canonSelect.value,
        canonRelation: relationSelect.value,
        ...scenarios,
      };
    },
    load: (values) => {
      scenarios = Object.fromEntries(
        Object.keys(scenarios).map((path) => [path, values[path] ?? ""]),
      );
      relationSelect.value = textAt(values, "canonRelation");
      const presetId = textAt(values, "presetId");
      const next = options.presets.find(({ id }) => id === presetId) ?? firstPreset;
      presetSelect.value = next.id;
      showPreset(next, textAt(values, "roleId"), textAt(values, "canonRoleId"));
    },
  };
}

function scenarioPath(presetId: string, id: string): string {
  return `scenario.${presetId}.${id}`;
}

function textAt(values: OpeningValues, path: string): string {
  const value = values[path];
  return typeof value === "string" ? value : "";
}

function same(left: FieldValue | undefined, right: FieldValue | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function roleChoice(label: string, checked: boolean, choose: () => void): HTMLLabelElement {
  const radio = node("input");
  radio.type = "radio";
  radio.name = "role";
  radio.checked = checked;
  radio.addEventListener("input", choose);
  const choice = node("label");
  choice.className = "check";
  choice.append(radio, label);
  return choice;
}

function selectOf(options: ReadonlyArray<{ id: string; label: string }>): HTMLSelectElement {
  const select = node("select");
  select.append(...options.map(({ id, label }) => new Option(label, id)));
  return select;
}

function labelledField(text: string, ...content: HTMLElement[]): HTMLElement {
  const label = node("label", text);
  const [control] = content;
  if (control !== undefined) {
    control.id = `opening-${crypto.randomUUID()}`;
    label.htmlFor = control.id;
  }
  const field = node("div");
  field.className = "field";
  field.append(label, ...content);
  return field;
}

function createControl(field: OpeningField, changed: () => void): Control {
  switch (field.type) {
    case "rows":
      return rowsControl(field, changed);
    case "check":
      return checkControl(field);
    default:
      return textControl(field);
  }
}

function textControl(field: Exclude<OpeningField, { type: "rows" | "check" }>): Control {
  const input = inputFor(field);
  const root = labelledField(field.label, input);
  root.dataset["size"] = field.size ?? "full";
  markPrivate(root.querySelector("label"), field);
  appendHint(root, field, input);
  return {
    root,
    read: () => input.value,
    load: (value) => {
      input.value = typeof value === "string" ? value : "";
    },
  };
}

function inputFor(
  field: Exclude<OpeningField, { type: "rows" | "check" }>,
): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  if (field.type === "choice") {
    const select = node("select");
    select.append(
      new Option("不指定", ""),
      ...Object.entries(field.options).map(([id, label]) => new Option(label, id)),
    );
    return select;
  }
  const isLong = field.type === "lines" || (field.type === "text" && field.long === true);
  const input = isLong ? node("textarea") : node("input");
  input.placeholder = field.placeholder ?? "";
  if (input instanceof HTMLTextAreaElement) {
    input.rows = 2;
  } else if (field.type === "datetime") {
    input.type = "datetime-local";
    input.max = "9999-12-31T23:59";
  }
  return input;
}

function checkControl(field: OpeningField): Control {
  const box = node("input");
  box.type = "checkbox";
  const label = node("label");
  label.className = "check";
  label.append(box, field.label);
  const root = node("div");
  root.className = "field";
  root.append(label);
  appendHint(root, field, box);
  return {
    root,
    read: () => box.checked,
    load: (value) => {
      box.checked = value === true;
    },
  };
}

function rowsControl(field: OpeningField & { type: "rows" }, changed: () => void): Control {
  const groups = new Map<HTMLElement, Group>();
  const list = node("div");
  list.className = "rows";
  const add = (values: FieldRow): HTMLElement => {
    const group: Group = new Map(
      Object.entries(field.columns).map(([key, cell]) => [key, createControl(cell, changed)]),
    );
    for (const [key, control] of group) {
      control.load(values[key]);
      // 整列已经标明时，每一格不再重复。
      control.root.querySelector(".private")?.remove();
    }
    const row = node("fieldset");
    row.className = "list-row";
    row.ariaLabel = field.noun;
    const remove = actionButton(`删除这个${field.noun}`, () => {
      groups.delete(row);
      row.remove();
      changed();
    });
    remove.className = "quiet";
    row.append(...[...group.values()].map((control) => control.root), remove);
    groups.set(row, group);
    list.append(row);
    return row;
  };
  const title = node("span", field.label);
  title.className = "label";
  markPrivate(title, field);
  const root = node("div");
  root.className = "field";
  root.append(title);
  appendHint(root, field);
  const button = actionButton(`添加${field.noun}`, () => {
    add({}).querySelector<HTMLElement>("input, select, textarea")?.focus();
  });
  button.className = "add-row";
  root.append(list, button);
  return {
    root,
    read: () => [...groups.values()].map(readRow),
    load: (value) => {
      groups.clear();
      list.replaceChildren();
      for (const row of Array.isArray(value) ? value : []) {
        add(row);
      }
    },
  };
}

function readRow(group: Group): FieldRow {
  return Object.fromEntries(
    [...group].map(([key, control]) => {
      const value = control.read();
      return [key, Array.isArray(value) ? "" : value];
    }),
  );
}

function markPrivate(label: HTMLElement | null, field: OpeningField): void {
  if (field.audience === "gm") {
    const mark = node("span", "仅 GM 可见");
    mark.className = "private";
    label?.append(mark);
  }
}

function appendHint(root: HTMLElement, field: OpeningField, control?: HTMLElement): void {
  if (field.hint === undefined) {
    return;
  }
  const hint = node("p", field.hint);
  hint.className = "hint";
  hint.id = `opening-${crypto.randomUUID()}`;
  control?.setAttribute("aria-describedby", hint.id);
  root.append(hint);
}

function isFilled(value: FieldValue): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}
