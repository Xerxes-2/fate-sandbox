import type { AddressInfo } from "node:net";

import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout } from "node:timers/promises";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";
import { createOfflineWiki } from "../tools/runtime/tool-context.test-helper.ts";
import {
  createFauxModels,
  FAUX_MODEL,
  type FauxModels,
  initializeServant,
  LONG_PROSE,
  submitPacket,
} from "./faux-game.test-helper.ts";
import { GameLibrary } from "./game-library.ts";
import { createWebServer } from "./web-server.ts";

interface TestServer {
  origin: string;
  directory: string;
  port: number;
  faux: FauxModels;
}

async function withServer(run: (server: TestServer) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "fate-web-"));
  const faux = createFauxModels();
  const library = new GameLibrary({
    wiki: createOfflineWiki(),
    directory,
    models: faux.models,
    model: FAUX_MODEL,
    thinking: { opening: "off", play: "off" },
    debugTools: false,
    warn: () => undefined,
  });
  const server = createWebServer({
    library,
    listModels: async () => ["faux/faux-1"],
    warn: () => undefined,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 监听 TCP 端口时 address() 必为 AddressInfo。
  const { port } = server.address() as AddressInfo;
  try {
    await run({ origin: `http://127.0.0.1:${port}`, directory, port, faux });
  } finally {
    server.closeAllConnections();
    server.close();
    await library.close();
    await rm(directory, { recursive: true, force: true });
  }
}

function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function createGame(origin: string): Promise<string> {
  const created: unknown = await (await post(`${origin}/api/games`, { title: "雨夜" })).json();
  assert.ok(isRecord(created) && typeof created["id"] === "string");
  return created["id"];
}

void test("a turn played over HTTP reaches the event stream", async () => {
  await withServer(async ({ origin, faux }) => {
    const id = await createGame(origin);
    const events = await fetch(`${origin}/api/games/${id}/events`);
    assert.ok(events.body);
    // 比推送间隔慢，否则整轮会在一次推送内结束，看不到中间状态。
    faux.script.settlement.push(async () => {
      await setTimeout(250);
      return initializeServant();
    }, submitPacket());
    assert.equal((await post(`${origin}/api/games/${id}/submit`, { text: "开局" })).status, 200);

    let received = "";
    const decoder = new TextDecoder();
    for await (const chunk of events.body) {
      received += decoder.decode(chunk, { stream: true });
      if (received.includes(LONG_PROSE) && received.endsWith('data: {"kind":"idle"}\n\n')) {
        break;
      }
    }
    assert.ok(received.includes('event: status\ndata: {"kind":"settling",'));

    const lobby = await (await fetch(`${origin}/api/lobby`)).text();
    assert.ok(lobby.includes("雨夜"));
  });
});

void test("the opening form starts the game in a single settlement", async () => {
  await withServer(async ({ origin, faux }) => {
    const lobby: unknown = await (await fetch(`${origin}/api/lobby`)).json();
    assert.ok(isRecord(lobby) && isRecord(lobby["opening"]));
    const id = await createGame(origin);
    const start = `${origin}/api/games/${id}/start`;
    const save = `${origin}/api/games/${id}/save-opening`;
    assert.equal((await post(save, { presetId: "nope" })).status, 200);
    const refused = await post(start, {});
    assert.equal(refused.status, 409);
    assert.match(await refused.text(), /世界线/u);

    faux.script.settlement.push(initializeServant(), submitPacket());
    const choices = {
      presetId: "fsf_2008_snowfield",
      roleId: "servant",
      "scene.place": "歌剧院",
    };
    assert.equal((await post(save, choices)).status, 200);
    assert.equal((await post(start, {})).status, 200);
    const events = await fetch(`${origin}/api/games/${id}/events`);
    assert.ok(events.body);
    const decoder = new TextDecoder();
    let received = "";
    for await (const chunk of events.body) {
      received += decoder.decode(chunk, { stream: true });
      if (received.includes(LONG_PROSE) && received.endsWith('data: {"kind":"idle"}\n\n')) {
        break;
      }
    }
    assert.match(JSON.stringify(faux.requests[0]?.messages), /（fsf_2008_snowfield）/u);
    assert.equal((await post(start, {})).status, 409);
  });
});

void test("requests from other sites or hosts are refused", async () => {
  await withServer(async ({ origin, port }) => {
    const foreign = { origin: "https://example.com" };
    assert.equal((await post(`${origin}/api/games`, { title: "x" }, foreign)).status, 403);
    const form = await fetch(`${origin}/api/games`, { method: "POST", body: "title=x" });
    assert.equal(form.status, 415);

    const rebound = httpRequest({ port, host: "127.0.0.1", headers: { host: "evil.example" } });
    rebound.end();
    const [response] = await once(rebound, "response");
    assert.ok(isRecord(response));
    assert.equal(response["statusCode"], 403);
    rebound.destroy();
  });
});

void test("bad input and unknown saves fail with a readable message", async () => {
  await withServer(async ({ origin }) => {
    assert.equal((await fetch(`${origin}/api/games/nope/events`)).status, 409);
    assert.equal((await fetch(`${origin}/../package.json`)).status, 404);
    const id = await createGame(origin);
    const empty = await post(`${origin}/api/games/${id}/submit`, { text: " " });
    assert.equal(empty.status, 409);
    assert.match(await empty.text(), /不能为空/u);
    assert.equal((await post(`${origin}/api/games/${id}/rewind`, { inputId: 9999 })).status, 409);
  });
});

void test("a played branch downloads as a book", async () => {
  await withServer(async ({ origin, faux }) => {
    const id = await createGame(origin);
    const book = `${origin}/api/games/${id}/book`;
    assert.equal((await fetch(`${book}?format=md`)).status, 409);
    assert.equal((await fetch(`${book}?format=pdf`)).status, 400);

    await post(`${origin}/api/games/${id}/rename`, { title: "雨/夜" });
    faux.script.settlement.push(initializeServant(), submitPacket());
    await post(`${origin}/api/games/${id}/submit`, { text: "推开<门>" });
    let markdown = await fetch(`${book}?format=md`);
    while (markdown.status === 409) {
      // oxlint-disable-next-line no-await-in-loop -- 等这一轮的正文交付。
      await setTimeout(20);
      // oxlint-disable-next-line no-await-in-loop -- 同上。
      markdown = await fetch(`${book}?format=md`);
    }
    assert.equal(
      markdown.headers.get("content-disposition"),
      `attachment; filename*=UTF-8''${encodeURIComponent("雨_夜.md")}`,
    );
    const text = await markdown.text();
    assert.ok(text.startsWith("# 雨/夜\n") && text.includes(LONG_PROSE));
    assert.ok(text.includes("推开<门>"));

    const html = await (await fetch(`${book}?format=html`)).text();
    assert.ok(html.includes("推开&lt;门&gt;") && html.includes(LONG_PROSE));
    const proseOnly = await (await fetch(`${book}?format=html&player=0`)).text();
    assert.ok(!proseOnly.includes("推开"));
  });
});

void test("renaming a save updates the lobby and pages that have it open", async () => {
  await withServer(async ({ origin }) => {
    const id = await createGame(origin);
    const events = await fetch(`${origin}/api/games/${id}/events`);
    assert.ok(events.body);
    assert.equal((await post(`${origin}/api/games/${id}/rename`, { title: " 晴天 " })).status, 200);
    let received = "";
    const decoder = new TextDecoder();
    for await (const chunk of events.body) {
      received += decoder.decode(chunk, { stream: true });
      if (received.includes('"title":"晴天"')) {
        break;
      }
    }
    assert.match(await (await fetch(`${origin}/api/lobby`)).text(), /"title":"晴天"/u);

    const blank = await post(`${origin}/api/games/${id}/rename`, { title: " " });
    assert.equal(blank.status, 409);
    assert.equal((await post(`${origin}/api/games/nope/rename`, { title: "x" })).status, 409);
  });
});

void test("deleting a save mid-turn stops it, ends its streams, and removes its files", async () => {
  await withServer(async ({ origin, directory, faux }) => {
    const id = await createGame(origin);
    const kept = await createGame(origin);
    const events = await fetch(`${origin}/api/games/${id}/events`);
    faux.script.settlement.push(async () => {
      await setTimeout(100);
      return initializeServant();
    });
    assert.equal((await post(`${origin}/api/games/${id}/submit`, { text: "开局" })).status, 200);

    assert.equal((await post(`${origin}/api/games/${id}/delete`, {})).status, 200);
    // 流不结束的话，这里会一直等下去。
    await events.text();
    assert.deepEqual(
      (await readdir(directory)).filter((name) => name.startsWith(id)),
      [],
    );
    const lobby = await (await fetch(`${origin}/api/lobby`)).text();
    assert.ok(!lobby.includes(id) && lobby.includes(kept));
    assert.equal((await fetch(`${origin}/api/games/${id}/events`)).status, 409);
    assert.equal((await post(`${origin}/api/games/${id}/delete`, {})).status, 409);
  });
});

void test("a save that cannot be opened can still be renamed and deleted", async () => {
  await withServer(async ({ origin, directory }) => {
    await writeFile(join(directory, "broken.sqlite"), "not a database");
    assert.equal((await fetch(`${origin}/api/games/broken/events`)).status, 500);
    assert.equal((await post(`${origin}/api/games/broken/rename`, { title: "坏档" })).status, 200);
    assert.equal((await post(`${origin}/api/games/broken/delete`, {})).status, 200);
    assert.deepEqual(await readdir(directory), ["titles.json"]);
  });
});

void test("a save from an older version is refused instead of streaming an empty page", async () => {
  await withServer(async ({ origin, directory, faux }) => {
    const id = await createGame(origin);
    faux.script.settlement.push(initializeServant(), submitPacket());
    await post(`${origin}/api/games/${id}/submit`, { text: "开局" });
    const source = join(directory, `${id}.sqlite`);
    const old = join(directory, "old-save.sqlite");
    // 用 VACUUM INTO 取一份完整副本；原存档仍由服务端开着。
    const live = new DatabaseSync(source);
    live.prepare("VACUUM INTO ?").run(old);
    live.close();
    const copy = new DatabaseSync(old);
    const { changes } = copy
      .prepare(
        "UPDATE document_revisions SET version = 1 WHERE document_id IN (SELECT id FROM documents WHERE kind = 'fate.game-state')",
      )
      .run();
    copy.close();
    assert.notEqual(changes, 0);

    // 状态读不了，开局表仍取得出来。
    const kept = await post(`${origin}/api/games/old-save/save-template`, { name: "旧局" });
    assert.equal(kept.status, 200);
    const response = await fetch(`${origin}/api/games/old-save/events`);
    assert.equal(response.status, 500);
    assert.match(await response.text(), /requires migration/u);
    assert.equal((await post(`${origin}/api/games/old-save/delete`, {})).status, 200);
  });
});

void test("an opening form can be kept as a template and reused for new games", async () => {
  await withServer(async ({ origin, faux }) => {
    const opening = async (id: string): Promise<string> => {
      const events = await fetch(`${origin}/api/games/${id}/events`);
      assert.ok(events.body);
      let received = "";
      const decoder = new TextDecoder();
      for await (const chunk of events.body) {
        received += decoder.decode(chunk, { stream: true });
        if (received.includes("event: status")) {
          break;
        }
      }
      return received;
    };
    const templates = async (): Promise<unknown> => {
      const lobby: unknown = await (await fetch(`${origin}/api/lobby`)).json();
      assert.ok(isRecord(lobby));
      return lobby["templates"];
    };
    const id = await createGame(origin);
    const save = (body: object): Promise<Response> =>
      post(`${origin}/api/games/${id}/save-template`, body);
    await post(`${origin}/api/games/${id}/save-opening`, { "protagonist.name": "周叙" });
    faux.script.settlement.push(initializeServant(), submitPacket());
    await post(`${origin}/api/games/${id}/start`, {});

    // 已经开始的存档也能取出当初的表。
    assert.equal((await save({ name: " 占星师 " })).status, 200);
    assert.equal((await save({ name: " " })).status, 409);
    assert.match(await (await save({ name: "占星师" })).text(), /已经有叫「占星师」/u);
    assert.equal((await save({ name: "占星师", replace: true })).status, 200);
    assert.deepEqual(await templates(), ["占星师"]);

    const created: unknown = await (
      await post(`${origin}/api/games`, { title: "第二局", template: "占星师" })
    ).json();
    assert.ok(isRecord(created) && typeof created["id"] === "string");
    assert.match(await opening(created["id"]), /"protagonist\.name":"周叙"/u);

    await save({ name: "另一份" });
    const rename = (title: string): Promise<Response> =>
      post(`${origin}/api/templates/rename`, { name: "占星师", title });
    assert.equal((await rename("另一份")).status, 409);
    assert.equal((await rename("占星术士")).status, 200);
    assert.equal((await post(`${origin}/api/templates/delete`, { name: "另一份" })).status, 200);
    assert.deepEqual(await templates(), ["占星术士"]);
    assert.equal(
      (await post(`${origin}/api/games`, { title: "x", template: "占星师" })).status,
      409,
    );
  });
});

void test("browser modules are served as plain JavaScript", async () => {
  await withServer(async ({ origin }) => {
    const response = await fetch(`${origin}/app.ts`);
    assert.match(response.headers.get("content-type") ?? "", /javascript/u);
    assert.ok(!(await response.text()).includes("interface "));
  });
});

void test("a picture sent to the assistant is served back by id and kept out of the event stream", async () => {
  await withServer(async ({ origin, faux }) => {
    const id = await createGame(origin);
    faux.script.setup.push(fauxAssistantMessage("看到了。"));
    // 比普通请求的上限大。
    const picture = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(400_000, 7)]);
    const images = [picture.toString("base64")];
    assert.equal((await post(`${origin}/api/games/${id}/chat`, { text: "", images })).status, 200);
    assert.equal((await post(`${origin}/api/games/${id}/submit`, { text: images[0] })).status, 413);

    const events = await fetch(`${origin}/api/games/${id}/events`);
    assert.ok(events.body);
    let received = "";
    for await (const chunk of events.body.pipeThrough(new TextDecoderStream())) {
      received += chunk;
      if (received.includes("event: status")) break;
    }
    assert.ok(received.length < 100_000);
    const image = /"images":\["([a-f0-9-]+)"\]/u.exec(received)?.[1];
    const served = await fetch(`${origin}/api/games/${id}/chat-images/${image}`);
    assert.equal(served.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), picture);
    assert.equal((await fetch(`${origin}/api/games/${id}/chat-images/abc`)).status, 404);
  });
});
