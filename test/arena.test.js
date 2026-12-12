import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Chess } from "chess.js";
import { Arena } from "../src/worker.js";
import { roundRobin } from "../src/arena-features.js";

function fixture(legacy) {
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
  const context = {
    storage,
    blockConcurrencyWhile(callback) {
      const operation = pending.then(callback);
      pending = operation.catch(() => {});
      return operation;
    },
  };
  let arena = new Arena(context, { MODERATOR_IDS: "99" });
  return {
    restart() {
      arena = new Arena(context, { MODERATOR_IDS: "99" });
    },
    async ask(id, action = "state", body = {}, status = 200) {
      const result = await arena.fetch(
        new Request("https://arena/action", {
          method: "POST",
          body: JSON.stringify({
            user: { id, name: "Player " + id, handle: "name" + id },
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
  const { ask } = fixture();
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
