/**
 * 存档叙事纪律审计 CLI（backlog #8）。
 *
 * 用法：
 *   node scripts/audit-session.ts [--json] [games/<id>.sqlite ...]
 *
 * 不传文件时审计 games/ 下最近修改的存档，只看当前分支。
 * 指标实现见 engine/audit/session-audit.ts。
 */

import { auditSession, renderAuditReport } from "../engine/audit/session-audit.ts";
import { newestSave, readSave } from "../host/save-reader.ts";

const args = process.argv.slice(2);
const files = args.filter((arg) => arg !== "--json");
const targets = files.length > 0 ? files : [await newestSave()];
const reports = await Promise.all(
  targets.map(async (file) => ({ file, report: auditSession((await readSave(file)).audit) })),
);

if (args.includes("--json")) {
  console.log(JSON.stringify(reports, null, 2));
} else {
  for (const { file, report } of reports) {
    console.log(`=== ${file} ===`);
    console.log(renderAuditReport(report));
    console.log("");
  }
}
