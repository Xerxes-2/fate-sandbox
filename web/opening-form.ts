import type { OpeningSheet } from "../engine/core/campaign/opening-sheet.ts";
import type { OpeningOptions } from "../engine/prompt-assembly/opening-request.ts";

import { actionButton, element, node } from "./dom.ts";

const SAVE_DELAY_MS = 600;
const RELATION_HINTS: Partial<Record<string, string>> = {
  play: "身世和人际关系都照原作。",
  replace: "这个世界没有原来那个人。别人来找你的理由照旧，具体经历按你的角色重写。",
  seat: "原来那个人还在，只是没能参战；你不继承身世和恩怨。",
};

/** 与 `OpeningSheet` 同名的单值字段；页面上的控件用同样的 name。 */
const TEXT_FIELDS = [
  "presetId",
  "startsAt",
  "premise",
  "tone",
  "canonRoleId",
  "canonRelation",
  "name",
  "gender",
  "age",
  "appearance",
  "outfit",
  "personality",
  "background",
  "secret",
  "knowledge",
  "items",
  "abilities",
  "commandSpells",
  "circuits",
  "circuitQuality",
  "affiliation",
  "className",
  "trueName",
  "place",
  "situation",
  "avoid",
  "other",
] as const satisfies ReadonlyArray<keyof OpeningSheet>;

interface Column {
  key: string;
  label: string;
  kind: "text" | "long" | "check";
  placeholder?: string;
}

type ListKey = "disciplines" | "skills" | "noblePhantasms" | "people";
const NAME: Column = { key: "name", label: "名称", kind: "text" };
const RANK: Column = { key: "rank", label: "等级", kind: "text", placeholder: "E～A、EX" };
const LISTS: Record<ListKey, { noun: string; columns: readonly Column[] }> = {
  disciplines: {
    noun: "魔术",
    columns: [NAME, RANK, { key: "notes", label: "说明", kind: "long" }],
  },
  skills: { noun: "技能", columns: [NAME, RANK, { key: "summary", label: "效果", kind: "long" }] },
  noblePhantasms: {
    noun: "宝具",
    columns: [
      NAME,
      RANK,
      { key: "kind", label: "种类", kind: "text", placeholder: "对人、对军、对城……" },
      { key: "summary", label: "效果", kind: "long" },
    ],
  },
  people: {
    noun: "人物",
    columns: [
      { key: "name", label: "姓名", kind: "text" },
      { key: "relation", label: "与主角的关系", kind: "text" },
      { key: "wants", label: "想要什么", kind: "long" },
      { key: "present", label: "开场就在场", kind: "check" },
    ],
  },
};
const PARAMETERS = [
  "strength",
  "endurance",
  "agility",
  "mana",
  "luck",
  "noblePhantasm",
] as const satisfies ReadonlyArray<keyof OpeningSheet["parameters"]>;

type Row = Record<string, string | boolean>;

export interface OpeningForm {
  /** 选项只建一次。 */
  setOptions(options: OpeningOptions): void;
  load(sheet: OpeningSheet): void;
  read(): Record<string, unknown>;
  /** 立刻保存还没来得及保存的改动。 */
  flush(): void;
  /** 丢掉待保存的改动；开始时整份内容会一起提交。 */
  cancelSave(): void;
}

export function createOpeningForm(save: (sheet: Record<string, unknown>) => void): OpeningForm {
  const form = element("opening", HTMLFormElement);
  const canonRoleHint = element("canon-role-hint", HTMLElement);
  const startsAtHint = element("starts-at-hint", HTMLElement);
  let options: OpeningOptions | undefined;
  let timer: number | undefined;

  const cancelSave = (): void => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const flush = (): void => {
    if (timer !== undefined) {
      cancelSave();
      save(read());
    }
  };
  const changed = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, SAVE_DELAY_MS);
  };

  const field = (name: string): Field => fieldOf(form, name);
  const stance = (): string => {
    const checked = form.querySelector('input[name="stance"]:checked');
    return checked instanceof HTMLInputElement ? checked.value : "";
  };

  const renderRelation = (): void => {
    const chosen = field("canonRoleId").value !== "";
    const relation = field("canonRelation");
    relation.hidden = !chosen;
    canonRoleHint.textContent = chosen
      ? (RELATION_HINTS[relation.value] ?? "")
      : "由 GM 安排一个牵动最小的参战位置，原作里的那个人还在。";
    show(form, "own-name", stance() === "servant" && !(chosen && relation.value === "play"));
  };
  const renderChoices = (): void => {
    const current = stance();
    const presetId = field("presetId").value;
    const preset = options?.presets.find(({ id }) => id === presetId);
    startsAtHint.textContent = `当地时间。不填就是 ${preset?.startsAt.replace("T", " ") ?? "默认时间"}。`;
    show(form, "human", current !== "servant");
    show(form, "servant", current === "servant");
    show(form, "master", current === "master");
    const roles = (options?.canonRoles ?? []).filter(
      (role) => role.presetId === presetId && role.stance === current,
    );
    show(form, "canon-role", roles.length > 0);
    const select = field("canonRoleId");
    const previous = select.value;
    select.replaceChildren(
      new Option("不指定", ""),
      ...roles.map(({ id, label }) => new Option(label, id)),
    );
    select.value = roles.some(({ id }) => id === previous) ? previous : "";
    renderRelation();
  };

  const read = (): Record<string, unknown> => ({
    ...Object.fromEntries(TEXT_FIELDS.map((name) => [name, field(name).value])),
    stance: stance(),
    newcomer: checkbox(form, "newcomer").checked,
    parameters: Object.fromEntries(
      PARAMETERS.map((name) => [name, field(`parameters.${name}`).value]),
    ),
    ...Object.fromEntries(listKeys().map((key) => [key, readRows(list(form, key))])),
  });

  for (const key of listKeys()) {
    const container = list(form, key);
    const add = actionButton(`添加${LISTS[key].noun}`, () => {
      const row = rowElement(key, {}, changed);
      container.append(row);
      row.querySelector<HTMLElement>("input, textarea")?.focus();
    });
    add.className = "add-row";
    container.after(add);
  }
  form.addEventListener("input", (event) => {
    const name = event.target instanceof Element ? event.target.getAttribute("name") : null;
    if (name === "presetId" || name === "stance") {
      renderChoices();
    } else if (name === "canonRoleId" || name === "canonRelation") {
      renderRelation();
    }
    changed();
  });

  return {
    read,
    flush,
    cancelSave,
    setOptions: (next) => {
      if (options !== undefined) {
        return;
      }
      options = next;
      field("presetId").replaceChildren(
        ...next.presets.map(({ id, label }) => new Option(label, id)),
      );
      field("canonRelation").replaceChildren(
        ...next.canonRelations.map(({ id, label }) => new Option(label, id)),
      );
      field("className").replaceChildren(
        new Option("由 GM 决定", ""),
        ...next.servantClasses.map((name) => new Option(name === "Custom" ? "其他" : name, name)),
      );
      element("stances", HTMLElement).replaceChildren(
        ...next.stances.map(({ id, label }) => stanceChoice(id, label)),
      );
    },
    load: (sheet) => {
      cancelSave();
      for (const radio of form.querySelectorAll<HTMLInputElement>('input[name="stance"]')) {
        radio.checked = radio.value === sheet.stance;
      }
      field("presetId").value = sheet.presetId;
      // 原作人物的选项由世界线和立场决定，要先建出来才能选中。
      renderChoices();
      for (const name of TEXT_FIELDS) {
        field(name).value = sheet[name];
      }
      checkbox(form, "newcomer").checked = sheet.newcomer;
      for (const name of PARAMETERS) {
        field(`parameters.${name}`).value = sheet.parameters[name];
      }
      for (const key of listKeys()) {
        list(form, key).replaceChildren(...sheet[key].map((row) => rowElement(key, row, changed)));
      }
      renderRelation();
      for (const group of form.querySelectorAll("details")) {
        group.open = group.dataset["open"] !== undefined || hasContent(group);
      }
    },
  };
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function fieldOf(form: HTMLFormElement, name: string): Field {
  const found = form.elements.namedItem(name);
  if (
    found instanceof HTMLInputElement ||
    found instanceof HTMLSelectElement ||
    found instanceof HTMLTextAreaElement
  ) {
    return found;
  }
  throw new Error(`开局表单缺少 ${name}`);
}

function checkbox(form: HTMLFormElement, name: string): HTMLInputElement {
  const found = fieldOf(form, name);
  if (!(found instanceof HTMLInputElement)) {
    throw new Error(`开局表单的 ${name} 不是勾选框`);
  }
  return found;
}

function show(form: HTMLFormElement, group: string, visible: boolean): void {
  for (const part of form.querySelectorAll<HTMLElement>(`[data-for="${group}"]`)) {
    part.hidden = !visible;
  }
}

function hasContent(group: HTMLElement): boolean {
  return (
    group.querySelector("[data-list] > *") !== null ||
    [...group.querySelectorAll<Field>("input, select, textarea")].some(
      (control) => control.name !== "canonRelation" && control.value !== "",
    )
  );
}

function stanceChoice(id: string, label: string): HTMLLabelElement {
  const radio = node("input");
  radio.type = "radio";
  radio.name = "stance";
  radio.value = id;
  const choice = node("label");
  choice.className = "check";
  choice.append(radio, label);
  return choice;
}

function listKeys(): ListKey[] {
  return ["disciplines", "skills", "noblePhantasms", "people"];
}

function list(form: HTMLFormElement, key: ListKey): HTMLElement {
  const found = form.querySelector<HTMLElement>(`[data-list="${key}"]`);
  if (found === null) {
    throw new Error(`开局表单缺少列表 ${key}`);
  }
  return found;
}

function rowElement(key: ListKey, values: Row, changed: () => void): HTMLElement {
  const { noun, columns } = LISTS[key];
  const row = node("fieldset");
  row.className = "list-row";
  row.ariaLabel = noun;
  row.append(...columns.map((column) => cell(column, values[column.key])));
  const remove = actionButton(`删除这个${noun}`, () => {
    row.remove();
    changed();
  });
  remove.className = "quiet";
  row.append(remove);
  return row;
}

function cell(column: Column, value: string | boolean | undefined): HTMLLabelElement {
  const label = node("label");
  if (column.kind === "check") {
    const box = node("input");
    box.type = "checkbox";
    box.checked = value === true;
    box.dataset["key"] = column.key;
    label.className = "check";
    label.append(box, column.label);
    return label;
  }
  const control = column.kind === "long" ? node("textarea") : node("input");
  control.value = typeof value === "string" ? value : "";
  control.placeholder = column.placeholder ?? "";
  control.dataset["key"] = column.key;
  if (control instanceof HTMLTextAreaElement) {
    control.rows = 1;
    label.className = "wide";
  }
  label.append(column.label, control);
  return label;
}

function readRows(container: HTMLElement): Row[] {
  return [...container.children].map((row) =>
    Object.fromEntries(
      [...row.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-key]")].map(
        (control) => [
          control.dataset["key"] ?? "",
          control instanceof HTMLInputElement && control.type === "checkbox"
            ? control.checked
            : control.value,
        ],
      ),
    ),
  );
}
