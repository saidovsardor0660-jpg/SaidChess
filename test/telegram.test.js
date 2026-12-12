import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
test("verified private /start sends welcome photo with two games and a personal referral link", async (t) => {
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
          return Response.json({ count: 2, used: true });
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
    return Response.json({ ok: calls.length !== 2 });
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
  assert.match(first.caption, /2\/5/);
  const [games, share] = first.reply_markup.inline_keyboard;
  assert.deepEqual(
    games.map((g) => new URL(g.web_app.url).searchParams.get("game")),
    ["chess", "draughts"],
  );
  assert.equal(
    new URL(share[0].url).searchParams.get("url"),
    "https://t.me/example_bot?start=ref_37",
  );
  await send("test");
  assert.match(calls[2].url, /sendMessage$/);
  assert.equal(calls[2].text, first.caption);
});
