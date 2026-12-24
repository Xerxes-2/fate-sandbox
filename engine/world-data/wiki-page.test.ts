import assert from "node:assert/strict";
import test from "node:test";

import { formatWikiPage, parseWikiHtml, type WikiPage } from "./wiki-page.ts";

const HTML = `<nav>站点导航</nav><div class="mw-content-ltr mw-parser-output" lang="en">
<aside><h2 class="pi-item pi-header">Portrayals</h2><table><tr><th>身長</th><td>159cm<sup class="reference">[1]</sup></td></tr></table></aside>
<div class="toc"><h2>目次</h2><div>1 Role</div></div>
<div class="mw-heading"><h2 id="Role">Role</h2><span class="mw-editsection">[edit]</span></div>
<h3><span class="mw-headline">Fate/Zero</span></h3><p>Seven years&#160;old &amp; curious.</p>
<div class="thumb"><div>图注</div></div>
<h3>Fate/stay night</h3><p>A student.</p><h4>Fate</h4><p>Allies with <ruby>剣<rt>けん</rt></ruby>.</p>
<h2>Abilities</h2><ul><li>Jewels</li></ul><p style="display:none">隐藏</p><h3>Fate</h3><p>Second.</p>
</div><footer>页脚</footer>`;

function page(html = HTML): WikiPage {
  return { title: "Rin", url: "https://example.test/Rin", sections: parseWikiHtml(html) };
}

void test("only the article body survives, split into numbered sections", () => {
  assert.deepEqual(
    page().sections.map(({ number, title, text }) => [number, title, text]),
    [
      ["0", "导言", "Portrayals\n身長 ｜ 159cm"],
      ["1", "Role", ""],
      ["1.1", "Fate/Zero", "Seven years old & curious."],
      ["1.2", "Fate/stay night", "A student."],
      ["1.2.1", "Fate", "Allies with 剣（けん）."],
      ["2", "Abilities", "- Jewels"],
      ["2.1", "Fate", "Second."],
    ],
  );
});

void test("a page starts with its lead and outline, and a section brings its subsections", () => {
  const overview = formatWikiPage(page(), { section: undefined, part: 1 });
  assert.match(overview, /159cm[\s\S]*【目录】[\s\S]*1\.2 Fate\/stay night/u);
  assert.doesNotMatch(overview, /A student/u);

  const section = formatWikiPage(page(), { section: "fate/stay night", part: 1 });
  assert.match(section, /A student\.[\s\S]*【1\.2\.1 Fate】[\s\S]*Allies/u);
  assert.doesNotMatch(section, /Seven years|Jewels/u);
});

void test("an unknown or ambiguous section answers with the outline", () => {
  assert.throws(
    () => formatWikiPage(page(), { section: "Fate", part: 1 }),
    /多节同名[\s\S]*1\.2\.1 Fate[\s\S]*2\.1 Fate/u,
  );
  assert.throws(() => formatWikiPage(page(), { section: "Trivia", part: 1 }), /没有这一节/u);
});

void test("a long section is read in parts", () => {
  const long = page(`<div class="mw-parser-output"><p>${"字".repeat(8001)}</p></div>`);
  assert.match(formatWikiPage(long, { section: "0", part: 2 }), /第 2\/2 段\n字$/u);
  assert.throws(() => formatWikiPage(long, { section: "0", part: 3 }), /只有 2 段/u);
});

void test("a page without an article body is an error, not an empty article", () => {
  assert.throws(() => parseWikiHtml("<html><body>Just a moment...</body></html>"), /没有正文/u);
});
