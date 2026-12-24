import assert from "node:assert/strict";
import test from "node:test";

import { createWikiClient, type Fetch } from "./wiki-client.ts";

const { signal } = new AbortController();
const BODY = '<div class="mw-parser-output"><p>正文</p></div>';

function recording(respond: () => Response): { fetch: Fetch; urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      return respond();
    },
  };
}

function read(fetch: Fetch): Promise<unknown> {
  return createWikiClient(fetch).read("typemoon", "Nobody", signal);
}

void test("search returns links and plain snippets", async () => {
  const { fetch, urls } = recording(() =>
    Response.json({
      query: {
        search: [{ title: "Fate/EXTRA X", snippet: '<span class="m">Moon</span> &amp; Cell' }],
      },
    }),
  );
  const hits = await createWikiClient(fetch).search("typemoon", "Moon Cell", signal);
  assert.deepEqual(hits, [
    {
      title: "Fate/EXTRA X",
      url: "https://typemoon.fandom.com/wiki/Fate/EXTRA_X",
      snippet: "Moon & Cell",
    },
  ]);
  assert.match(urls[0] ?? "", /^https:\/\/typemoon\.fandom\.com\/api\.php\?.*srsearch=Moon\+Cell/u);
});

void test("reading a page twice downloads it once", async () => {
  const { fetch, urls } = recording(() => Response.json({ parse: { title: "凛", text: BODY } }));
  const wiki = createWikiClient(fetch);
  await wiki.read("mooncell", "凛", signal);
  const page = await wiki.read("mooncell", "凛", signal);
  assert.equal(page.sections[0]?.text, "正文");
  assert.equal(urls.length, 1);
});

void test("the Japanese wiki is read through article pages, never its API", async () => {
  const { fetch, urls } = recording(
    () => new Response(`<h1 id="firstHeading"><span>遠坂凛</span></h1>${BODY}`),
  );
  const page = await createWikiClient(fetch).read("typemoon-ja", "遠坂凛", signal);
  assert.equal(page.title, "遠坂凛");
  assert.deepEqual(urls, [`https://typemoon.wiki.cre.jp/wiki/${encodeURIComponent("遠坂凛")}`]);
});

void test("missing articles, refusals and lost connections say what happened", async () => {
  await assert.rejects(
    read(async () => Response.json({ error: { code: "missingtitle", info: "x" } })),
    /没有名为「Nobody」的条目/u,
  );
  await assert.rejects(
    read(async () => new Response("", { status: 403 })),
    /HTTP 403/u,
  );
  await assert.rejects(
    read(async () => new Response("<html>")),
    /拒绝程序访问/u,
  );
  await assert.rejects(
    read(async () => {
      throw new TypeError("fetch failed");
    }),
    /连不上 TYPE-MOON Wiki/u,
  );
});
