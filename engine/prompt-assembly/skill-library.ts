import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { formatSkillPlayerInput, type SkillInvocation } from "./skill-invocation.ts";

const SKILLS_DIR = join(import.meta.dirname, "..", "..", "skills");

export interface Skill {
  name: string;
  description: string;
  body: string;
}

/** 读取仓库自带的技能；目录名即技能名，frontmatter 必须给出 description。 */
export function loadSkills(directory: string = SKILLS_DIR): Skill[] {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) =>
      parseSkill(entry.name, readFileSync(join(directory, entry.name, "SKILL.md"), "utf-8")),
    )
    .toSorted((left, right) => left.name.localeCompare(right.name));
}

export function findSkill(name: string): Skill {
  const skills = loadSkills();
  const skill = skills.find((entry) => entry.name === name);
  if (skill === undefined) {
    throw new Error(`技能不存在：${name}。可用：${skills.map((entry) => entry.name).join(", ")}`);
  }
  return skill;
}

/**
 * 玩家主动调用技能时提交给结算器的消息；解析侧见 skill-invocation.ts。
 * `briefing` 与技能正文同级：玩家界面和渲染器都只读参数，看不到它。
 */
export function expandSkillInvocation(invocation: SkillInvocation, briefing = ""): string {
  const { name, body } = findSkill(invocation.name);
  const expanded = `<skill name="${name}" location="skills/${name}/SKILL.md">\n${body}${briefing === "" ? "" : `\n\n${briefing}`}\n</skill>`;
  return invocation.argumentsText === undefined
    ? expanded
    : `${expanded}\n\n${invocation.argumentsText}`;
}

export function formatSkillCatalog(skills: readonly Skill[]): string {
  return [
    "以下技能提供特定场景的专门规则。场景匹配描述时，先用 read_skill 读取全文再结算。",
    "",
    ...skills.map((skill) => `- ${skill.name}：${skill.description}`),
    "",
    `玩家也可能直接调用技能，例如 ${formatSkillPlayerInput({ name: "start-game" })}；此时全文已随消息给出，不必再读。`,
  ].join("\n");
}

function parseSkill(name: string, source: string): Skill {
  const match = /^---\n([\s\S]*?)\n---\n/u.exec(source);
  const description = /^description:\s*(.+)$/mu.exec(match?.[1] ?? "")?.[1]?.trim();
  if (match === null || description === undefined || description === "") {
    throw new Error(`技能 ${name} 缺少带 description 的 frontmatter。`);
  }
  return { name, description, body: source.slice(match[0].length).trim() };
}
