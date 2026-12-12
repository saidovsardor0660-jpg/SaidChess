import { Draughts } from "./draughts.js";
import {
  accessFor,
  recordStart,
  welcome,
  botName,
  inviteMenu,
  useGame,
} from "./telegram.js";
import { loadArena, saveArena } from "./arena-store.js";
import { Chess } from "chess.js";
import {
  elo,
  ratingReport,
  resultFor,
  timeFormat,
  timeLeft,
  timeoutResult,
} from "./core.js";
import {
  INVITE_MS,
  PRESENCE_MS,
  profile,
  roundRobin,
  standings,
  updateFriend,
  updateStreak,
  winners,
} from "./arena-features.js";
const kindOf = (game) => game?.variant ?? "chess";
const gameEngine = (variant) =>
  variant === "draughts" ? new Draughts() : new Chess();
const randomSide = () =>
  crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? "b" : "w";
function statsFor(person, variant) {
  if (variant === "chess") return person;
  return (person.draughts ??= { elo: 1200, played: 0 });
}
const json = (x, status = 200) =>
  Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
const enc = new TextEncoder();
async function hmac(key, msg) {
  return new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      await crypto.subtle.importKey(
        "raw",
        key,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      ),
      enc.encode(msg),
    ),
  );
}
async function webhookSecret(token) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token))),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
async function auth(raw, token) {
  if (!raw || !token) throw Error("Telegram orqali oching");
  const p = new URLSearchParams(raw),
    hash = p.get("hash");
  p.delete("hash");
  const stamp = Number(p.get("auth_date"));
  if (!stamp || Math.abs(Date.now() / 1000 - stamp) > 86400)
    throw Error("Sessiya eskirgan");
  const key = await hmac(enc.encode("WebAppData"), token);
  const actual = Array.from(
    await hmac(
      key,
      [...p]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => k + "=" + v)
        .join("\n"),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (
    !hash ||
    hash.length !== actual.length ||
    [...actual].reduce(
      (n, c, i) => n | (c.charCodeAt(0) ^ hash.charCodeAt(i)),
      0,
    )
  )
    throw Error("Telegram imzosi xato");
  const u = JSON.parse(p.get("user"));
  if (!u.id || u.is_bot) throw Error("User missing");
  return {
    id: String(u.id),
    name: String(u.first_name || "Player").slice(0, 60),
    handle: typeof u.username === "string" ? u.username.slice(0, 32) : null,
  };
}
export default {
  async fetch(r, e) {
    const u = new URL(r.url);
    if (u.pathname === "/health") return json({ ok: true });
    if (u.pathname === "/telegram" && r.method === "POST") {
      if (
        !e.BOT_TOKEN ||
        r.headers.get("X-Telegram-Bot-Api-Secret-Token") !==
          (e.WEBHOOK_SECRET || (await webhookSecret(e.BOT_TOKEN)))
      )
        return json({ error: "Forbidden" }, 403);
      const x = await r.json();
      try {
        await welcome(e, u.origin, x.message);
      } catch {
        return json({ error: "Salomlashuv yuborilmadi" }, 503);
      }
      return json({ ok: true });
    }
    if (u.pathname === "/live") {
      if (r.headers.get("Upgrade")?.toLowerCase() !== "websocket")
        return json({ error: "WebSocket kerak" }, 426);
      try {
        const encoded = r.headers
          .get("Sec-WebSocket-Protocol")
          ?.split(",")
          .map((value) => value.trim())
          .find((value) => value.startsWith("init."));
        if (!encoded || encoded.length > 12_000)
          throw Error("Telegram orqali oching");
        const raw = atob(
          encoded.slice(5).replace(/-/g, "+").replace(/_/g, "/"),
        );
        const user = await auth(raw, e.BOT_TOKEN);
        return await e.ARENA.get(e.ARENA.idFromName("main")).fetch(
          "https://arena/live",
          {
            headers: { Upgrade: "websocket", "X-SaidChess-User": user.id },
          },
        );
      } catch {
        return json({ error: "Telegram sessiyasi tasdiqlanmadi" }, 401);
      }
    }
    if (!u.pathname.startsWith("/api/")) return e.ASSETS.fetch(r);
    try {
      const user = await auth(r.headers.get("X-Telegram-Init"), e.BOT_TOKEN);
      const tab = r.headers.get("X-Launch") ?? "";
      if (!/^[a-z0-9-]{16,64}$/i.test(tab))
        return json({ error: "Ilovani qayta oching" }, 401);
      const signature = new URLSearchParams(
        r.headers.get("X-Telegram-Init"),
      ).get("hash");
      user.launch = await webhookSecret(signature + ":" + tab);
      const username = await botName(e);
      return await e.ARENA.get(e.ARENA.idFromName("main")).fetch(
        "https://arena/action",
        {
          method: "POST",
          body: JSON.stringify({
            user,
            username,
            action: u.pathname.slice(5),
            body: r.method === "POST" ? await r.json() : {},
          }),
        },
      );
    } catch (err) {
      return json({ error: err.message }, 401);
    }
  },
};
export class Arena {
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
    this.botUsername = /^\w{5,32}$/.test(String(env.BOT_USERNAME ?? ""))
      ? env.BOT_USERNAME
      : null;
    this.moderators = new Set(
      String(env.MODERATOR_IDS || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    );
    this.s = null;
    ctx.blockConcurrencyWhile(async () => {
      this.s = await loadArena(ctx.storage);
    });
  }
  upgrade(request) {
    const id = request.headers.get("X-SaidChess-User");
    if (!id || request.headers.get("Upgrade") !== "websocket")
      return json({ error: "WebSocket kerak" }, 426);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [id]);
    return new Response(null, {
      status: 101,
      headers: { "Sec-WebSocket-Protocol": "saidchess" },
      webSocket: client,
    });
  }

  webSocketClose(socket, code, reason) {
    if (socket.readyState < 3)
      socket.close(code === 1006 ? 1000 : code, reason);
  }

  notifyPlayers(previous, current, actor, socialTarget) {
    if (!this.ctx.getWebSockets) return;
    const changed = new Set(socialTarget ? [String(socialTarget)] : []);
    const add = (game) => {
      for (const id of [game.w, game.b, game.target]) if (id) changed.add(id);
    };
    for (const [id, game] of Object.entries(current.games)) {
      const old = previous.games[id];
      if (
        !old ||
        old.b !== game.b ||
        old.result !== game.result ||
        old.moves?.length !== game.moves?.length ||
        old.drawOffer !== game.drawOffer ||
        old.rematchOffer !== game.rematchOffer ||
        old.chat?.at(-1)?.key !== game.chat?.at(-1)?.key
      )
        add(game);
    }
    for (const [id, game] of Object.entries(previous.games)) {
      if (!Object.hasOwn(current.games, id)) add(game);
    }
    changed.delete(actor);
    for (const id of changed) {
      for (const socket of this.ctx.getWebSockets(id)) {
        try {
          if (socket.readyState === WebSocket.OPEN) socket.send("state");
        } catch {}
      }
    }
  }

  async fetch(r) {
    if (new URL(r.url).pathname === "/live") return this.upgrade(r);
    const arena = this;
    return this.ctx.blockConcurrencyWhile(async () => {
      try {
        const s = structuredClone(this.s);
        if (new URL(r.url).pathname === "/start") {
          const { id, referrer } = await r.json();
          const first = !s.visits[id];
          const receipt = recordStart(s, id, referrer);
          if (receipt.locked) s.visits[id].lastMenu = Date.now();
          saveArena(this.ctx.storage, this.s, s);
          this.s = s;
          if (first && s.visits[id].invitedBy)
            this.notifyPlayers(s, s, id, referrer);
          return json(receipt);
        }
        const { user, action, body, username } = await r.json();
        const id = user.id;
        if (!user.launch) throw Error("Sessiya aniqlanmadi");
        const variant = body.variant ?? "chess";
        if (!["chess", "draughts"].includes(variant))
          throw Error("O‘yin turini tanlang");
        const name = username || this.botUsername;
        const now = Date.now();
        const me = (s.users[id] ??= {
          name: user.name,
          elo: 1200,
          played: 0,
          joined: now,
        });
        const access = accessFor(s, id);
        const reminders = new Set();
        function remind(player) {
          const visit = s.visits[player];
          if (visit && now - (visit.lastMenu ?? 0) > 60000) {
            visit.lastMenu = now;
            reminders.add(player);
          }
        }
        function commit() {
          const prior = arena.s;
          saveArena(arena.ctx.storage, prior, s);
          arena.s = s;
          arena.notifyPlayers(
            prior,
            s,
            id,
            action.startsWith("friend") || action === "cancelFriendRequest"
              ? body.id
              : null,
          );
          for (const player of reminders) {
            if (arena.env.BOT_TOKEN && arena.ctx.waitUntil) {
              arena.ctx.waitUntil(
                inviteMenu(arena.env, player, s.visits[player].count).catch(
                  () =>
                    console.warn(
                      "Telegram menu unavailable. Retry via /start.",
                    ),
                ),
              );
            }
          }
        }
        me.name = me.nickname || user.name;
        me.handle = user.handle;
        me.seen = now;
        s.reports ??= {};
        s.joinAttempts ??= {};
        for (const [key, attempt] of Object.entries(s.joinAttempts)) {
          if (now - attempt.at >= 60000) delete s.joinAttempts[key];
        }
        const activeFor = (player) =>
          Object.values(s.games).find(
            (g) => !g.result && (g.w === player || g.b === player),
          );
        const active = () => activeFor(id);
        const activeTournament = (player) =>
          Object.values(s.tour).some(
            (t) =>
              t.round && !t.done && t.schedule && t.players.includes(player),
          );
        for (const g of Object.values(s.games)) {
          if (!g.b && !g.result && now - g.at >= INVITE_MS)
            delete s.games[g.id];
        }
        for (const [k, q] of Object.entries(s.queue))
          if (now - q.at >= PRESENCE_MS) delete s.queue[k];
        const finish = (g, res) => {
          if (g.result) return;
          g.clock = timeLeft(g, now);
          g.result = res;
          if (res !== "aborted") {
            for (const player of [g.w, g.b]) {
              if (useGame(s, player)) remind(player);
            }
          }
          g.drawOffer = null;
          if (g.rated && res !== "aborted") {
            const a = statsFor(s.users[g.w], kindOf(g));
            const b = statsFor(s.users[g.b], kindOf(g));
            const format = timeFormat(g.minutes, g.increment);
            a.ratings ??= { bullet: a.elo, blitz: a.elo, rapid: a.elo };
            b.ratings ??= { bullet: b.elo, blitz: b.elo, rapid: b.elo };
            g.rating = ratingReport(a.ratings[format], b.ratings[format], g);
            g.rating.format = format;
            [a.elo, b.elo] = elo(
              a.elo,
              b.elo,
              res === "w" ? 1 : res === "b" ? 0 : 0.5,
            );
            for (const [color, player] of [
              ["w", a],
              ["b", b],
            ]) {
              player.ratings ??= {};
              player.ratings[format] = g.rating.after[color];
              player.played++;
              updateStreak(s.users[g[color]], now);
              const field =
                res === "draw" ? "draws" : res === color ? "wins" : "losses";
              player[field] = (player[field] ?? 0) + 1;
              if (g.reason === "mate" && res === color)
                player.mates = (player.mates ?? 0) + 1;
            }
          }
        };
        for (const g of Object.values(s.games)) {
          if (g.b && !g.result && timeLeft(g, now)[g.turn] === 0) {
            g.reason = "timeout";
            finish(
              g,
              kindOf(g) === "draughts"
                ? g.turn === "w"
                  ? "b"
                  : "w"
                : timeoutResult(new Chess(g.fen)),
            );
          }
        }
        // Reserve a local game on its first legal move. Replays of the same
        // request and state polling never debit another game.
        Object.assign(access, accessFor(s, id));
        const visit = s.visits[id];
        const ticket = body.localId;
        const ownLocal = Boolean(
          visit.local &&
          visit.local.id === ticket &&
          visit.local.launch === user.launch &&
          visit.local.variant === variant,
        );
        if (action === "endLocal" && ownLocal) {
          delete visit.local;
          if (access.locked) remind(id);
          commit();
          return json({ access });
        }
        if (action === "startLocal" && (ownLocal || !access.locked)) {
          if (active() || activeTournament(id) || s.queue[id])
            throw Error("Faol onlayn partiya yoki qidiruv bor");
          if (typeof ticket !== "string" || !/^[a-z0-9-]{16,64}$/i.test(ticket))
            throw Error("Partiya raqami xato");
          if (!ownLocal && !access.unlimited) {
            if (visit.usedKeys?.includes(ticket))
              throw Error("Partiya tugagan");
            (visit.usedKeys ??= []).push(ticket);
            visit.local = { id: ticket, launch: user.launch, variant };
            useGame(s, id);
          }
          commit();
          return json({ access: { ...accessFor(s, id), resume: true } });
        }
        if (access.locked) {
          delete s.queue[id];
          const current = active();
          const resume = Boolean(current?.b || activeTournament(id));
          const result =
            body.viewGame && Object.hasOwn(s.games, body.viewGame)
              ? s.games[body.viewGame]
              : null;
          const viewing = result?.result && [result.w, result.b].includes(id);
          access.resume = Boolean(resume || ownLocal);
          const allowed =
            (action === "state" && (resume || ownLocal || viewing)) ||
            (resume &&
              [
                "move",
                "resign",
                "abort",
                "chat",
                "drawOffer",
                "drawAccept",
                "drawDecline",
                "report",
              ].includes(action));
          if (!allowed) {
            if (current && !current.b) delete s.games[current.id];
            if (
              !resume &&
              !ownLocal &&
              action === "state" &&
              visit.lastPromptLaunch !== user.launch
            ) {
              visit.lastPromptLaunch = user.launch;
              remind(id);
            }
            commit();
            return json(
              {
                access,
                error: "Telegram chatiga qayting va /start ni bosing.",
              },
              action === "state" ? 200 : 403,
            );
          }
        }
        const make = (
          w,
          b,
          minutes,
          rated = true,
          increment = 0,
          gameType = variant,
        ) => {
          const code = () =>
            String(
              100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000),
            );
          let inviteCode = b ? null : code();
          while (
            inviteCode &&
            Object.values(s.games).some(
              (g) => !g.b && !g.result && g.code === inviteCode,
            )
          )
            inviteCode = code();
          const g = {
            id: crypto.randomUUID(),
            code: inviteCode,
            variant: gameType,
            w,
            b,
            minutes,
            increment,
            rated,
            moves: [],
            fen: gameEngine(gameType).fen(),
            turn: "w",
            clock: { w: minutes * 60000, b: minutes * 60000 },
            at: now,
            result: null,
          };
          s.games[g.id] = g;
          return g;
        };
        let out = {};
        const mins = Number(body.minutes ?? 5),
          inc = Number(body.increment ?? 0);
        if (
          ["queue", "invite"].includes(action) &&
          (!Number.isInteger(mins) ||
            mins < 1 ||
            mins > 180 ||
            !Number.isInteger(inc) ||
            inc < 0 ||
            inc > 60)
        )
          throw Error("Vaqt xato");
        const match = () => {
          const q = s.queue[id];
          if (!q || active() || activeTournament(id)) return;
          const candidates = Object.entries(s.queue).filter(
            ([other, entry]) =>
              other !== id &&
              kindOf(entry) === kindOf(q) &&
              entry.minutes === q.minutes &&
              (entry.increment ?? 0) === (q.increment ?? 0) &&
              !activeFor(other) &&
              !activeTournament(other),
          );
          candidates.sort(
            ([, a], [, b]) => (a.since ?? a.at) - (b.since ?? b.at),
          );
          const other = candidates[0]?.[0];
          if (!other) return;
          delete s.queue[other];
          delete s.queue[id];
          const [white, black] =
            crypto.getRandomValues(new Uint8Array(1))[0] % 2
              ? [other, id]
              : [id, other];
          make(white, black, q.minutes, true, q.increment ?? 0, kindOf(q));
        };
        if (action === "queue") {
          const current = active();
          if (current?.b) {
            delete s.queue[id];
          } else {
            if (activeTournament(id)) throw Error("Turnir raundini kuting");
            if (current) delete s.games[current.id];
            const old = s.queue[id];
            const since =
              kindOf(old) === variant &&
              old?.minutes === mins &&
              old?.increment === inc
                ? (old.since ?? old.at)
                : now;
            s.queue[id] = {
              variant,
              minutes: mins,
              increment: inc,
              at: now,
              since,
            };
            match();
          }
        } else if (action === "cancel") {
          delete s.queue[id];
          const g = active();
          if (g && !g.b) delete s.games[g.id];
        } else if (action === "invite") {
          const current = active();
          if (current?.b || activeTournament(id))
            throw Error("Faol o‘yin yoki turnir bor");
          const choice = body.color ?? "w";
          if (!["w", "b", "random"].includes(choice))
            throw Error("Rangni tanlang");
          const target = body.target ? String(body.target) : null;
          if (target && !(me.friends ?? []).includes(target))
            throw Error("Avval do‘st sifatida qo‘shing");
          delete s.queue[id];
          if (
            kindOf(current) === variant &&
            (current?.choice ?? "w") === choice &&
            current?.minutes === mins &&
            (current.increment ?? 0) === inc &&
            (current.target ?? null) === target
          ) {
            out.inviteCode = current.code;
          } else {
            if (current) delete s.games[current.id];
            const invited = make(id, null, mins, false, inc);
            invited.target = target;
            invited.choice = choice;
            out.inviteCode = invited.code;
          }
        } else if (action === "declineChallenge") {
          const g = s.games[body.id];
          if (!g || g.b || g.result || g.target !== id)
            throw Error("Taklif mavjud emas");
          delete s.games[g.id];
        } else if (action === "join") {
          const code = String(body.id ?? "").trim();
          if (!/^\d{6}$/.test(code)) throw Error("6 xonali kodni kiriting");
          const current = active();
          if ((current?.b && current.code !== code) || activeTournament(id))
            throw Error("Faol o‘yin yoki turnir bor");
          if (!current?.b) {
            const attempt = s.joinAttempts[id];
            const retry =
              attempt && now - attempt.at < 60_000
                ? { ...attempt, count: attempt.count + 1 }
                : { at: now, count: 1 };
            if (retry.count > 12)
              throw Error("Ko‘p urinish. Bir daqiqa kuting");
            s.joinAttempts[id] = retry;
            const g = Object.values(s.games).find(
              (g) =>
                !g.b &&
                !g.result &&
                g.code === code &&
                g.w !== id &&
                (!g.target || g.target === id),
            );
            if (!g) {
              commit();
              throw Error("Taklif kodi topilmadi yoki muddati tugagan");
            }
            if (current) delete s.games[current.id];
            delete s.queue[id];
            delete s.queue[g.w];
            const side = g.choice === "random" ? randomSide() : g.choice;
            if (side === "b") {
              g.b = g.w;
              g.w = id;
            } else g.b = id;
            g.at = now;
          }
        } else if (["move", "resign", "abort", "chat"].includes(action)) {
          const g = s.games[body.id];
          if (!g?.b || ![g.w, g.b].includes(id))
            throw Error("O‘yin mavjud emas");
          const color = g.w === id ? "w" : "b";
          if (
            action === "move" &&
            body.key &&
            g.moves.some((move) => move.key === body.key && move.by === id)
          )
            return await respond(active() || g);
          if (g.result && action !== "chat") throw Error("O‘yin tugagan");
          if (action === "chat") {
            const message = String(body.message ?? "")
              .trim()
              .slice(0, 240);
            if (!message) throw Error("Xabar bo‘sh");
            g.chat ??= [];
            if (g.chat.some((msg) => msg.by === id && msg.key === body.key))
              return await respond(g);
            if (g.chat.some((msg) => msg.by === id && now - msg.at < 800))
              throw Error("Biroz kuting");
            g.chat.push({
              by: id,
              at: now,
              message,
              key: String(body.key ?? "").slice(0, 40),
            });
            g.chat = g.chat.slice(-60);
          } else if (action === "abort") {
            if (g.moves.length >= 2 || g.tournament)
              throw Error("Partiyani endi bekor qilib bo‘lmaydi");
            g.reason = "abort";
            finish(g, "aborted");
          } else if (action === "resign") {
            g.reason = "resign";
            finish(g, color === "w" ? "b" : "w");
          } else {
            if (g.turn !== color) throw Error("Navbat raqibda");
            const c = gameEngine(kindOf(g));
            for (const m of g.moves) c.move(m);
            const m = c.move({
              path: body.path,
              from: body.from,
              to: body.to,
              promotion: body.promotion || "q",
            });
            g.clock = timeLeft(g, now);
            g.clock[color] += (g.increment || 0) * 1000;
            g.drawOffer = null;
            g.moves.push({
              path: m.path,
              from: m.from,
              to: m.to,
              promotion: m.promotion,
              san: m.san,
              key: String(body.key ?? "").slice(0, 40),
              by: id,
              clock: { ...g.clock },
            });
            g.fen = c.fen();
            g.turn = c.turn();
            g.at = now;
            const res = resultFor(c);
            if (res) {
              g.reason = c.isCheckmate()
                ? kindOf(g) === "draughts"
                  ? "blocked"
                  : "mate"
                : "draw";
              finish(g, res);
            }
          }
        } else if (
          [
            "drawOffer",
            "drawAccept",
            "drawDecline",
            "rematch",
            "rematchDecline",
          ].includes(action)
        ) {
          const g = s.games[body.id];
          if (!g || !g.b || ![g.w, g.b].includes(id))
            throw Error("O‘yin mavjud emas");
          const other = g.w === id ? g.b : g.w;
          if (action === "rematch" || action === "rematchDecline") {
            if (!g.result || g.rematchGame) throw Error("Revansh mavjud emas");
            if (action === "rematchDecline") {
              if (g.rematchOffer === other) g.rematchOffer = null;
            } else {
              if (
                active() ||
                activeFor(other) ||
                accessFor(s, other).locked ||
                activeTournament(id) ||
                activeTournament(other)
              )
                throw Error("Faol o‘yin bor");
              if (g.rematchOffer === other) {
                delete s.queue[id];
                delete s.queue[other];
                const n = make(
                  g.b,
                  g.w,
                  g.minutes,
                  g.rated,
                  g.increment || 0,
                  kindOf(g),
                );
                g.rematchGame = n.id;
                g.rematchOffer = null;
              } else g.rematchOffer = id;
            }
          } else {
            if (g.result) throw Error("O‘yin tugagan");
            if (action === "drawOffer") {
              if (g.drawOffer === other)
                throw Error("Raqib taklifini qabul qiling");
              g.drawOffer = id;
            } else if (g.drawOffer === other) {
              if (action === "drawAccept") {
                g.reason = "agreement";
                finish(g, "draw");
              } else g.drawOffer = null;
            } else throw Error("Taklif yo‘q");
          }
        } else if (
          [
            "friendRequest",
            "friendAccept",
            "friendDecline",
            "friendRemove",
          ].includes(action)
        ) {
          updateFriend(s.users, me, id, String(body.id), action);
        } else if (action === "cancelFriendRequest") {
          const other = s.users[body.id];
          if (!Object.hasOwn(s.users, body.id) || !other.incoming?.includes(id))
            throw Error("So‘rov topilmadi");
          other.incoming = other.incoming.filter((sender) => sender !== id);
        } else if (action === "editProfile") {
          const nickname = String(body.name ?? "")
            .trim()
            .replace(/\s+/g, " ")
            .slice(0, 26);
          const country = String(body.country ?? "")
            .trim()
            .toUpperCase();
          if (nickname && nickname.length < 2)
            throw Error("Ism kamida 2 belgidan iborat bo‘lsin");
          if (country && !/^[A-Z]{2}$/.test(country))
            throw Error("Ikki harfli mamlakat kodini kiriting");
          me.nickname = nickname;
          me.name = nickname || user.name;
          me.country = country || null;
        } else if (action === "playerProfile") {
          const target = String(body.id ?? "");
          if (!Object.hasOwn(s.users, target))
            throw Error("O‘yinchi topilmadi");
          const person = s.users[target];
          const day = Math.floor((now + 5 * 3600_000) / 86_400_000);
          if (me.viewDay !== day) {
            me.viewDay = day;
            me.viewedProfiles = [];
          }
          if (
            target !== id &&
            me.viewedProfiles.length < 100 &&
            !me.viewedProfiles.includes(target)
          ) {
            me.viewedProfiles.push(target);
            person.views = (person.views ?? 0) + 1;
          }
          out.player = profile(
            target,
            person,
            now,
            Object.values(s.tour).some((t) =>
              winners(t, s.games).includes(target),
            )
              ? ["Turnir chempioni"]
              : [],
          );
        } else if (action === "findPlayer") {
          const query = String(body.query ?? "")
            .trim()
            .replace(/^@/, "")
            .toLowerCase();
          if (query.length < 2) throw Error("Kamida ikki belgi kiriting");
          out.players = Object.entries(s.users)
            .filter(
              ([key, u]) =>
                key !== id &&
                (key === query ||
                  u.name.toLowerCase().includes(query) ||
                  u.handle?.toLowerCase().includes(query)),
            )
            .slice(0, 12)
            .map(([key, u]) => profile(key, u, now));
        } else if (action === "createTournament") {
          const name = String(body.name ?? "")
            .trim()
            .slice(0, 50);
          if (!name) throw Error("Turnir nomini kiriting");
          const t = {
            id: crypto.randomUUID(),
            owner: id,
            variant,
            name,
            players: [id],
            round: 0,
            games: [],
            roundGames: [],
            done: false,
            pendingReports: 0,
          };
          s.tour[t.id] = t;
        } else if (action === "joinTournament") {
          const t = s.tour[body.id];
          if (
            !t ||
            !Object.hasOwn(s.tour, body.id) ||
            t.round ||
            t.players.length >= 8
          )
            throw Error("Qo‘shilib bo‘lmaydi");
          if (!t.players.includes(id)) t.players.push(id);
        } else if (action === "startTournament") {
          const t = s.tour[body.id];
          if (!t || t.owner !== id || t.round || t.players.length < 2)
            throw Error("Turnir tayyor emas");
          if (t.players.some((p) => activeFor(p)?.b || activeTournament(p)))
            throw Error("Ishtirokchida faol o‘yin yoki turnir bor");
          for (const player of t.players) {
            const allowance = accessFor(s, player);
            if (
              !allowance.unlimited &&
              allowance.remaining < t.players.length - 1
            )
              throw Error(
                "Ishtirokchilardan biriga barcha raundlar uchun partiya yetmaydi. Kichikroq turnir tanlang.",
              );
            const pending = activeFor(player);
            if (pending) delete s.games[pending.id];
            delete s.queue[player];
          }
          t.schedule = roundRobin(t.players);
        } else if (action === "report") {
          const g = s.games[body.id];
          if (!g?.tournament || ![g.w, g.b].includes(id))
            throw Error("Turnir partiyasi topilmadi");
          const target = g.w === id ? g.b : g.w;
          const key = g.id + ":" + id;
          if (!s.reports[key]) {
            s.reports[key] = {
              key,
              game: g.id,
              tournament: g.tournament,
              target,
              by: id,
              reason: String(body.reason ?? "")
                .trim()
                .slice(0, 240),
              at: now,
            };
          }
        } else if (action === "reviewGame") {
          const report = s.reports[body.id];
          if (
            !this.moderators.has(id) ||
            !report ||
            !Object.hasOwn(s.reports, body.id)
          )
            throw Error("Tekshiruvga ruxsat yo‘q");
          const g = s.games[report.game];
          if (!g?.result) throw Error("Partiya hali tugamagan");
          const history = gameEngine(kindOf(g));
          history.setHeader("Event", "SaidChess tournament review");
          history.setHeader("White", s.users[g.w].name.replace(/["\r\n]/g, ""));
          history.setHeader("Black", s.users[g.b].name.replace(/["\r\n]/g, ""));
          history.setHeader(
            "Result",
            { w: "1-0", b: "0-1", draw: "1/2-1/2" }[g.result] ?? "*",
          );
          for (const move of g.moves) {
            history.move(move);
            if (move.clock)
              history.setComment(
                "Clock ms W:" + move.clock.w + " B:" + move.clock.b,
              );
          }
          out.pgn = history.pgn();
        } else if (action === "reviewReport") {
          const report = s.reports[body.id];
          if (
            !this.moderators.has(id) ||
            !report ||
            !Object.hasOwn(s.reports, body.id) ||
            !["dismissed", "confirmed"].includes(body.verdict)
          )
            throw Error("Tekshiruvga ruxsat yo‘q");
          const t = s.tour[report.tournament];
          if (!t?.done || report.verdict)
            throw Error("Tekshiruv yakunlangan turnir uchun ochiladi");
          report.verdict = body.verdict;
          if (body.verdict === "confirmed")
            t.disqualified = [
              ...new Set([...(t.disqualified ?? []), report.target]),
            ];
        } else if (action !== "state") throw Error("Noma’lum amal");
        if (action === "state" && s.queue[id]) {
          s.queue[id].at = now;
          match();
        }
        for (const t of Object.values(s.tour)) {
          if (
            t.schedule &&
            !t.done &&
            t.roundGames.every((key) => s.games[key].result)
          ) {
            if (t.round === t.schedule.length) {
              t.done = true;
            } else {
              t.roundGames = t.schedule[t.round].map(([a, b]) => {
                const g = make(a, b, 5, true, 2, kindOf(t));
                g.tournament = t.id;
                return g.id;
              });
              t.games.push(...t.roundGames);
              t.round++;
            }
          } else if (
            !t.schedule &&
            t.round &&
            !t.done &&
            t.games.every((key) => s.games[key].result)
          ) {
            t.done = true;
          }
          t.pendingReports = Object.values(s.reports).filter(
            (report) => report.tournament === t.id && !report.verdict,
          ).length;
        }
        const g =
          active() ||
          (!s.queue[id]
            ? Object.values(s.games)
                .reverse()
                .find((g) => [g.w, g.b].includes(id))
            : null);
        return await respond(g);

        async function respond(game) {
          Object.assign(access, accessFor(s, id));
          commit();
          const expandProfile = (key, person) =>
            profile(
              key,
              person,
              now,
              Object.values(s.tour).some((t) =>
                winners(t, s.games).includes(key),
              )
                ? ["Turnir chempioni"]
                : [],
            );
          const profiles = (keys) =>
            keys
              .filter((key) => Object.hasOwn(s.users, key))
              .map((key) => expandProfile(key, s.users[key]));
          const latest = Object.values(s.games)
            .reverse()
            .find(
              (g) =>
                kindOf(g) === variant &&
                g.result &&
                g.result !== "aborted" &&
                [g.w, g.b].includes(id),
            );
          return json({
            ...out,
            me: expandProfile(id, me),
            botUsername: name,
            access,
            lastFinished: latest
              ? {
                  id: latest.id,
                  variant: kindOf(latest),
                  result: latest.result,
                  reason: latest.reason,
                  color: latest.w === id ? "w" : "b",
                  moves: latest.moves.length,
                  rated: latest.rated,
                  opponent:
                    s.users[latest.w === id ? latest.b : latest.w]?.name,
                  clock: latest.clock,
                  rating: latest.rating,
                }
              : null,
            friends: profiles(me.friends ?? []),
            requests: profiles(me.incoming ?? []),
            sent: profiles(
              Object.keys(s.users).filter((k) =>
                s.users[k].incoming?.includes(id),
              ),
            ),
            challenges: Object.values(s.games)
              .filter((g) => !g.b && !g.result && g.target === id)
              .map((g) => ({
                id: g.id,
                name: s.users[g.w].name,
                code: g.code,
                variant: kindOf(g),
                choice: g.choice ?? "w",
                minutes: g.minutes,
                increment: g.increment ?? 0,
              })),
            online: Object.values(s.users).filter(
              (u) => now - (u.seen ?? 0) < PRESENCE_MS,
            ).length,
            playing:
              Object.values(s.games).filter((g) => g.b && !g.result).length * 2,
            game: game
              ? {
                  ...game,
                  code: game.b ? null : game.code,
                  names: { w: s.users[game.w]?.name, b: s.users[game.b]?.name },
                  ratings: {
                    w:
                      game.rating?.after.w ??
                      (game.w
                        ? statsFor(s.users[game.w], kindOf(game)).elo
                        : null),
                    b:
                      game.rating?.after.b ??
                      (game.b
                        ? statsFor(s.users[game.b], kindOf(game)).elo
                        : null),
                  },
                  clock: game.b ? timeLeft(game, now) : game.clock,
                }
              : null,
            waiting: !!s.queue[id],
            queue: s.queue[id]
              ? {
                  variant: kindOf(s.queue[id]),
                  minutes: s.queue[id].minutes,
                  increment: s.queue[id].increment,
                }
              : null,
            leaders: Object.entries(s.users)
              .sort(([, a], [, b]) => b.elo - a.elo)
              .slice(0, 20)
              .map(([key, u]) => expandProfile(key, u)),
            draughtsLeaders: Object.entries(s.users)
              .sort(
                ([, a], [, b]) =>
                  (b.draughts?.elo ?? 1200) - (a.draughts?.elo ?? 1200),
              )
              .slice(0, 20)
              .map(([key, u]) => expandProfile(key, u)),
            tournaments: Object.values(s.tour)
              .filter(
                (t) =>
                  kindOf(t) === variant || (!t.done && t.players.includes(id)),
              )
              .slice(-40)
              .map((t) => ({
                ...t,
                standings: standings(t, s.games).map((row) => ({
                  ...row,
                  name: s.users[row.id]?.name,
                })),
                winners: winners(t, s.games),
                prize: "SaidChess chempioni nishoni",
              })),
            reports: arena.moderators.has(id)
              ? Object.values(s.reports).filter((r) => !r.verdict)
              : [],
          });
        }
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    });
  }
}
