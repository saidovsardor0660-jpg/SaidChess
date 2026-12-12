import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
test("verified private /start sends welcome photo with two games and a personal referral link", async (t) => {
  let access = { count: 0, used: false };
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
  assert.equal(calls.length, 2);
  assert.doesNotMatch(first.caption, /bepul|cheksiz|0\/5/i);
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
  checkCard(calls[1], "0/5");
  assert.match(calls[1].text, /1 marta bepul/);
  assert.match(calls[1].text, /5 ta yangi do‘stingiz/);
  access = { count: 2, used: true };
  photoFails = true;
  await send("test");
  assert.match(calls[2].url, /sendPhoto$/);
  assert.match(calls[3].url, /sendMessage$/);
  assert.equal(calls[3].text, first.caption);
  assert.deepEqual(calls[3].reply_markup, first.reply_markup);
  checkCard(calls[4], "2/5");
  assert.match(calls[4].text, /foydalandingiz/);
  photoFails = false;
  access = { count: 5, used: true };
  await send("test");
  checkCard(calls[6], "5/5");
  assert.match(calls[6].text, /Cheksiz kirish ochildi/);
  assert.doesNotMatch(calls[6].text, /bepul|bossa/);
});
