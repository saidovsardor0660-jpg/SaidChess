import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
test("verified private /start sends only the menu appropriate to the current allowance", async (t) => {
  let access = { count: 0, remaining: 2, locked: false };
  let photoFails = false;
  const events = [],
    calls = [];
  const env = {
    BOT_TOKEN: "dummy",
    WEBHOOK_SECRET: "test",
    BOT_USERNAME: "example_bot",
    ARENA: {
      idFromName: (name) => name,
      get: () => ({
        fetch: async (url, req) => {
          assert.equal(url, "https://arena/start");
          events.push(JSON.parse(req.body));
          return Response.json(access);
        },
      }),
    },
  };
  const send = (secret, type = "private") =>
    worker.fetch(
      new Request("https://app.example/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": secret },
        body: JSON.stringify({
          message: {
            text: "/start ref_18",
            chat: { type, id: 37 },
            from: { id: 37, first_name: "Sardor" },
          },
        }),
      }),
      env,
    );
  t.mock.method(globalThis, "fetch", async (url, req) => {
    calls.push({ url, ...JSON.parse(req.body) });
    return Response.json({ ok: !(photoFails && url.endsWith("/sendPhoto")) });
  });
  assert.equal((await send("bad")).status, 403);
  await send("test", "group");
  assert.equal(events.length, 0);
  assert.equal((await send("test")).status, 200);
  assert.deepEqual(events, [{ id: "37", referrer: "18" }]);
  const first = calls[0];
  assert.match(first.url, /sendPhoto$/);
  assert.equal(first.photo, "https://app.example/welcome.jpg");
  assert.match(first.caption, /Sardor/);
  assert.equal(calls.length, 1);
  assert.match(first.caption, /2 ta bepul/);
  assert.doesNotMatch(first.caption, /taklif|0\/5/i);
  assert.equal(first.reply_markup.inline_keyboard.length, 1);
  const [games] = first.reply_markup.inline_keyboard;
  assert.deepEqual(
    games.map((g) => new URL(g.web_app.url).searchParams.get("game")),
    ["chess", "draughts"],
  );
  function checkCard(card, progress) {
    assert.match(card.url, /sendMessage$/);
    assert.equal(card.chat_id, first.chat_id);
    assert.equal(card.parse_mode, "HTML");
    assert.ok(card.text.includes(progress));
    const [[share]] = card.reply_markup.inline_keyboard;
    assert.match(share.text, /Do‘stlarni taklif qilish/);
    const url = new URL(share.url);
    assert.equal(url.pathname, "/share/url");
    assert.equal(
      url.searchParams.get("url"),
      "https://t.me/example_bot?start=ref_37",
    );
  }
  photoFails = true;
  access = { remaining: 1, locked: false };
  await send("test");
  assert.match(calls[1].url, /sendPhoto$/);
  assert.match(calls[2].url, /sendMessage$/);
  assert.match(calls[2].text, /1 ta bepul/);
  assert.deepEqual(calls[2].reply_markup, first.reply_markup);
  photoFails = false;
  access = { count: 0, locked: true };
  await send("test");
  checkCard(calls[3], "0/5");
  access.count = 4;
  await send("test");
  checkCard(calls[4], "4/5");
  access = { count: 5, unlimited: true, locked: false };
  await send("test");
  assert.equal(calls.length, 6);
  assert.match(calls[5].caption, /cheksiz/);
  assert.deepEqual(calls[5].reply_markup, first.reply_markup);
});

test("referral UI is confined to Telegram, not the boards or the app home", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["public/index.html", "src/client.js", "src/access.js"]) {
    const source = await readFile(
      new URL("../" + file, import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(
      source,
      /shareRef|copyRef|refProgress|Do‘stlarni taklif qilish|start=ref_|access\.url|id="bonus"/,
    );
  }
});
