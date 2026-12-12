import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Chess } from "chess.js";
import { Arena } from "../src/worker.js";
import { roundRobin } from "../src/arena-features.js";

function fixture(legacy, env = {}) {
  const database = new DatabaseSync(":memory:");
  const storage = {
    sql: {
      exec(query, ...args) {
        const statement = database.prepare(query);
        if (query.trimStart().startsWith("SELECT"))
          return { toArray: () => statement.all(...args) };
        statement.run(...args);
      },
    },
    async get(key) {
      assert.equal(key, "state");
      return legacy;
    },
    transactionSync(callback) {
      database.exec("BEGIN");
      try {
        callback();
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  let pending = Promise.resolve();
  const tasks = [];
  const context = {
    waitUntil: (task) => tasks.push(task),
    storage,
    blockConcurrencyWhile(callback) {
      const operation = pending.then(callback);
      pending = operation.catch(() => {});
      return operation;
    },
  };
  let arena = new Arena(context, { MODERATOR_IDS: "99", ...env });
  return {
    tasks,
    async start(id, referrer) {
      const response = await arena.fetch(
        new Request("https://arena/start", {
          method: "POST",
          body: JSON.stringify({ id, referrer }),
        }),
      );
      assert.equal(response.status, 200);
      return response.json();
    },
    restart() {
      arena = new Arena(context, { MODERATOR_IDS: "99", ...env });
    },
    async ask(
      id,
      action = "state",
      body = {},
      status = 200,
      launch = "initial",
    ) {
      const result = await arena.fetch(
        new Request("https://arena/action", {
          method: "POST",
          body: JSON.stringify({
            user: { id, launch, name: "Player " + id, handle: "name" + id },
            action,
            body,
          }),
        }),
      );
      const data = await result.json();
      assert.equal(result.status, status, JSON.stringify(data));
      return data;
    },
  };
}

test("concurrent invite join and retry produce one game, recover after restart", async () => {
  const { ask, restart } = fixture();
  const invite = await ask("1", "invite", { minutes: 10, increment: 2 });
  const code = invite.inviteCode;
  assert.match(code, /^\d{6}$/);
  assert.equal(
    (await ask("1", "invite", { minutes: 10, increment: 2 })).inviteCode,
    code,
  );
  const [winner, blocked] = await Promise.all([
    ask("2", "join", { id: code }),
    ask("3", "join", { id: code }, 400),
  ]);
  assert.match(blocked.error, /topilmadi/);
  assert.equal(winner.game.id, invite.game.id);
  assert.equal((await ask("2", "join", { id: code })).game.id, invite.game.id);
  assert.equal((await ask("1", "cancel")).game.id, invite.game.id);
  restart();
  assert.equal((await ask("1")).game.b, "2");
  assert.equal((await ask("2")).game.increment, 2);
});

test("expired legacy invite never remains active after migration", async () => {
  const { ask } = fixture({
    users: { 1: { name: "Player 1", elo: 1342, played: 7 } },
    games: {
      old: {
        id: "old",
        w: "1",
        b: null,
        code: "111222",
        at: Date.now() - 90_000_000,
        result: null,
      },
    },
    queue: {},
    tour: {},
  });
  const data = await ask("1", "queue", { minutes: 1 });
  assert.equal(data.waiting, true);
  assert.equal(data.me.elo, 1342);
  assert.equal(data.me.played, 7);
  assert.equal(data.game, null);
  await ask("2", "join", { id: "111222" }, 400);
});

test("FIFO uses exact time control; mate adjusts both ratings once and freezes the clock", async () => {
  const { ask } = fixture();
  assert.equal((await ask("1", "queue", { minutes: 1 })).waiting, true);
  assert.equal(
    (await ask("3", "queue", { minutes: 1, increment: 1 })).waiting,
    true,
  );
  const data = await ask("2", "queue", { minutes: 1 });
  const { id, w, b } = data.game;
  assert.deepEqual(new Set([w, b]), new Set(["1", "2"]));
  assert.equal(data.playing, 2);
  assert.equal((await ask("3")).waiting, true);
  await ask(b, "move", { id, from: "e7", to: "e5", key: "wrong" }, 400);
  await ask(w, "move", { id, from: "e2", to: "e5", key: "illegal" }, 400);
  await ask("3", "chat", { id, message: "blocked" }, 400);
  await ask(w, "chat", { id, message: "Hello", key: "chat" });
  assert.equal(
    (await ask(w, "chat", { id, message: "Hello", key: "chat" })).game.chat
      .length,
    1,
  );
  const script = [
    [w, "f2", "f3"],
    [b, "e7", "e5"],
    [w, "g2", "g4"],
    [b, "d8", "h4"],
  ];
  for (const [i, [who, from, to]] of script.entries())
    await ask(who, "move", { id, from, to, key: String(i) });
  const final = await ask(b, "move", { id, from: "d8", to: "h4", key: "3" });
  assert.equal(final.game.result, "b");
  assert.equal(final.game.reason, "mate");
  assert.equal(final.game.moves.length, 4);
  assert.equal(final.game.rating.format, "bullet");
  assert.equal(final.game.rating.delta.b, 16);
  assert.equal((await ask(w)).me.ratings.bullet, 1184);
  assert.equal(final.me.ratings.bullet, 1216);
  assert.equal(final.me.ratings.rapid, 1200);
  assert.equal(final.me.played, 1);
  assert.deepEqual((await ask(w)).game.clock, final.game.clock);
  const rematchOffer = await ask(b, "rematch", { id });
  assert.equal(rematchOffer.game.rematchOffer, b);
  const rematch = await ask(w, "rematch", { id });
  assert.notEqual(rematch.game.id, id);
  assert.equal(rematch.game.w, b);
});

test("friendship uses mutual approval and targeted invite is visible only to the friend", async () => {
  const { ask } = fixture();
  await Promise.all([ask("1"), ask("2"), ask("3")]);
  assert.equal(
    (await ask("1", "findPlayer", { query: "@name2" })).players[0].id,
    "2",
  );
  await ask("1", "friendRequest", { id: "2" });
  assert.equal((await ask("2")).requests[0].id, "1");
  await ask("2", "friendAccept", { id: "1" });
  assert.equal((await ask("1")).friends[0].id, "2");
  const invite = await ask("1", "invite", { target: "2" });
  assert.equal((await ask("2")).challenges[0].code, invite.inviteCode);
  assert.equal((await ask("3")).challenges.length, 0);
  await ask("3", "join", { id: invite.inviteCode }, 400);
  await ask("2", "declineChallenge", { id: invite.game.id });
  assert.equal((await ask("1")).game, null);
  await ask("1", "friendRemove", { id: "2" });
  assert.equal((await ask("2")).friends.length, 0);
});

test("tournament advances three rounds, pauses prize for review, and awards eligible winner", async () => {
  const { ask, start } = fixture();
  for (const player of ["1", "2", "3", "4"]) {
    await start(player);
    for (let i = 0; i < 5; i++) await start(player + "00" + i, player);
  }
  const tournament = (await ask("1", "createTournament", { name: "Cup" }))
    .tournaments[0];
  const id = tournament.id;
  for (const player of ["2", "3", "4"])
    await ask(player, "joinTournament", { id });
  await ask("4", "startTournament", { id }, 400);
  const begun = await ask("1", "startTournament", { id });
  const reported = begun.game;
  await ask("1", "queue", { minutes: 1 });
  await ask("1", "abort", { id: reported.id }, 400);
  await ask("1", "report", { id: reported.id, reason: "Review this game" });
  for (let round = 1; round <= 3; round++) {
    const snapshot = (await ask("1")).tournaments.find(
      (event) => event.id === id,
    );
    assert.equal(snapshot.round, round);
    const slots = await Promise.all(
      ["1", "2", "3", "4"].map((user) => ask(user)),
    );
    const games = new Map(
      slots
        .filter((data) => data.game && !data.game.result)
        .map((data) => [data.game.id, data.game]),
    );
    assert.equal(games.size, 2);
    for (const match of games.values()) {
      const loser =
        match.w === "1" ? match.b : match.b === "1" ? match.w : match.b;
      await ask(loser, "resign", { id: match.id });
    }
  }
  const before = (await ask("1")).tournaments[0];
  assert.equal(before.done, true);
  assert.equal(before.pendingReports, 1);
  assert.deepEqual(before.winners, []);
  const report = (await ask("99")).reports[0];
  await ask("2", "reviewGame", { id: report.key }, 400);
  assert.match(
    (await ask("99", "reviewGame", { id: report.key })).pgn,
    /Result/,
  );
  await ask("99", "reviewReport", { id: report.key, verdict: "confirmed" });
  const final = await ask("1");
  assert.deepEqual(final.tournaments[0].winners, ["1"]);
  assert.ok(final.me.awards.includes("Turnir chempioni"));
  assert.ok(
    !final.tournaments[0].standings.some(
      (player) => player.id === report.target,
    ),
  );
});

test("time expiration with opponent's lone king is a draw", async () => {
  const now = Date.now();
  const g = {
    id: "flag",
    w: "1",
    b: "2",
    rated: false,
    minutes: 1,
    increment: 0,
    at: now - 10_000,
    turn: "w",
    clock: { w: 100, b: 50_000 },
    fen: new Chess("4k3/8/8/8/4P3/8/8/4K3 w - - 0 1").fen(),
    moves: [],
  };
  const users = {
    1: { name: "Player 1", elo: 1200, played: 0 },
    2: { name: "Player 2", elo: 1200, played: 0 },
  };
  const { ask } = fixture({ users, games: { flag: g }, queue: {}, tour: {} });
  assert.equal((await ask("1")).game.result, "draw");
});

test("round-robin schedule gives every participant each opponent exactly once", () => {
  for (const total of [2, 3, 4, 5, 6, 7, 8]) {
    const people = Array.from({ length: total }, (_, i) => String(i + 1));
    const rounds = roundRobin(people);
    const pairs = rounds.flat().map((game) => game.slice().sort().join("-"));
    assert.equal(pairs.length, (total * (total - 1)) / 2);
    assert.equal(new Set(pairs).size, pairs.length);
    for (const round of rounds)
      assert.equal(new Set(round.flat()).size, round.length * 2);
  }
});

test("two games across sessions, only five distinct new /start users unlock both games permanently", async () => {
  const { ask, start, restart } = fixture();
  assert.equal((await start("1", "1")).count, 0);
  assert.equal((await start("1")).remaining, 2);
  assert.equal((await ask("1")).access.locked, false);
  assert.equal(
    (await ask("1", "state", { variant: "draughts" })).access.locked,
    false,
  );
  const again = () => ask("1", "state", {}, 200, "second");
  assert.equal((await again()).access.remaining, 2);
  const play = async (variant, localId) => {
    const body = { variant, localId };
    const first = await ask("1", "startLocal", body);
    assert.deepEqual(await ask("1", "startLocal", body), first);
    assert.ok((await ask("1", "state", body)).me);
    await ask("1", "endLocal", body);
  };
  await play("chess", "local-1111111111111");
  restart();
  assert.equal((await again()).access.remaining, 1);
  await play("draughts", "local-2222222222222");
  assert.equal((await again()).me, undefined);
  await ask("1", "queue", {}, 403, "second");
  await ask("2");
  await start("2", "1");
  await start("3");
  await start("3", "1");
  assert.equal((await again()).access.count, 0);
  await Promise.all(["4", "4", "5", "6", "7"].map((id) => start(id, "1")));
  restart();
  assert.equal((await again()).access.count, 4);
  await ask("1", "invite", { variant: "draughts" }, 403, "second");
  await start("8", "1");
  await start("8", "3");
  assert.equal((await start("3")).count, 0);
  restart();
  const unlocked = await ask(
    "1",
    "state",
    { variant: "draughts" },
    200,
    "third",
  );
  assert.equal(unlocked.access.unlimited, true);
  assert.equal(unlocked.access.count, 5);
  assert.equal((await again()).access.locked, false);
});

test("online results trigger one chat menu per player after the second game only", async (t) => {
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, req) => {
    messages.push({ url, ...JSON.parse(req.body) });
    return Response.json({ ok: true });
  });
  const { ask, tasks } = fixture(undefined, {
    BOT_TOKEN: "dummy",
    BOT_USERNAME: "example_bot",
  });
  for (const step of ["abort", "resign", "resign"]) {
    const invite = await ask("1", "invite", { variant: "draughts" });
    const { game } = await ask("2", "join", { id: invite.inviteCode });
    assert.ok((await ask("1", "state", {}, 200, crypto.randomUUID())).me);
    assert.equal(messages.length, 0);
    await ask("1", step, { id: game.id });
    if (step === "abort") assert.equal((await ask("1")).access.remaining, 2);
  }
  assert.equal((await ask("2")).access.locked, true);
  await ask("2", "queue", {}, 403);
  await ask("1", "startLocal", { localId: crypto.randomUUID() }, 403);
  await Promise.all(tasks);
  assert.deepEqual(messages.map((m) => m.chat_id).sort(), ["1", "2"]);
  assert.ok(messages.every((m) => m.text.includes("0/5")));
});

test("local second game can finish, no prompt on first move, no third game", async (t) => {
  const messages = [];
  t.mock.method(globalThis, "fetch", async (url, req) => {
    messages.push(JSON.parse(req.body));
    return Response.json({ ok: true });
  });
  const { ask, tasks } = fixture(undefined, {
    BOT_TOKEN: "dummy",
    BOT_USERNAME: "example_bot",
  });
  for (const variant of ["chess", "draughts"]) {
    const data = { variant, localId: crypto.randomUUID() };
    await ask("1", "startLocal", data);
    assert.ok((await ask("1", "state", data)).me);
    assert.equal(messages.length, 0);
    await ask("1", "endLocal", data);
  }
  await ask("1", "invite", {}, 403);
  await Promise.all(tasks);
  assert.equal(messages.length, 1);
  assert.match(messages[0].text, /5 ta yangi/);
});

test("shared friends persist and invite colors work in both games", async () => {
  for (const variant of ["chess", "draughts"])
    for (const color of ["w", "b", "random"]) {
      const { ask, restart } = fixture();
      await ask("2");
      await ask("1", "friendRequest", { id: "2" });
      restart();
      assert.equal((await ask("1")).sent[0].id, "2");
      await ask("2", "friendAccept", { id: "1" });
      restart();
      assert.equal((await ask("1", "state", { variant })).friends[0].id, "2");
      const invite = await ask("1", "invite", { variant, color, target: "2" });
      const { game } = await ask("2", "join", { id: invite.inviteCode });
      assert.equal(game.variant, variant);
      assert.deepEqual([game.w, game.b].sort(), ["1", "2"]);
      if (color !== "random") assert.equal(game[color], "1");
      assert.equal(
        (await ask("2", "join", { id: invite.inviteCode })).game.w,
        game.w,
      );
    }
});

test("separate queues, legal moves, ratings and rematch for draughts", async () => {
  const { ask, restart } = fixture();
  const opts = { variant: "draughts", minutes: 5 };
  await ask("1", "queue", { minutes: 5 });
  assert.equal((await ask("2", "queue", opts)).waiting, true);
  const { game } = await ask("3", "queue", opts);
  const { id, w, b } = game;
  assert.equal(game.variant, "draughts");
  assert.equal((await ask("1")).waiting, true);
  await ask(w, "move", { id, from: "a3", to: "a4" }, 400);
  await ask(w, "move", { id, from: "a3", to: "b4", key: "a" });
  restart();
  await ask(b, "move", { id, from: "b6", to: "a5", key: "b" });
  await ask(b, "resign", { id });
  const result = await ask(w, "state", opts);
  assert.equal(result.me.played, 0);
  assert.equal(result.me.elo, 1200);
  assert.equal(result.me.draughts.wins, 1);
  assert.ok(result.me.draughts.elo > 1200);
  assert.equal(result.lastFinished.variant, "draughts");
  assert.equal((await ask(w)).lastFinished, null);
  await ask(b, "rematch", { id });
  const next = await ask(w, "rematch", { id });
  assert.equal(next.game.variant, "draughts");
  assert.equal(next.game.b, w);
});

test("draughts tournaments use checkers moves and award the shared badge", async () => {
  const { ask } = fixture();
  const variant = "draughts";
  const { id } = (
    await ask("1", "createTournament", { variant, name: "Shashka" })
  ).tournaments[0];
  assert.equal((await ask("2")).tournaments.length, 0);
  await ask("2", "joinTournament", { variant, id });
  const { game } = await ask("1", "startTournament", { id, variant });
  assert.equal(game.variant, variant);
  await ask(
    game.w,
    "move",
    { id: game.id, variant, from: "e2", to: "e4" },
    400,
  );
  await ask(game.w, "move", { id: game.id, variant, from: "c3", to: "d4" });
  await ask(game.b, "resign", { id: game.id, variant });
  const result = await ask(game.w, "state", { variant });
  assert.equal(result.tournaments[0].done, true);
  assert.deepEqual(result.tournaments[0].winners, [game.w]);
  assert.ok((await ask(game.w)).me.awards.includes("Turnir chempioni"));
});
