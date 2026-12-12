export const goal = 5;
export const freeGames = 2;
let cachedName;
async function telegram(env, method, params) {
  const response = await fetch(
    "https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(7000),
    },
  );
  const data = await response.json();
  if (!response.ok || !data.ok) throw Error("Telegram API javob bermadi");
  return data.result;
}
export async function botName(env) {
  const configured = String(env.BOT_USERNAME ?? "").replace(/^@/, "");
  if (/^\w{5,32}$/.test(configured)) return configured;
  if (cachedName?.token === env.BOT_TOKEN) return cachedName.name;
  try {
    const { username } = await telegram(env, "getMe", {});
    if (username) cachedName = { token: env.BOT_TOKEN, name: username };
    return username ?? null;
  } catch {
    return null;
  }
}
export function referralLink(username, id) {
  return username ? "https://t.me/" + username + "?start=ref_" + id : null;
}
export function shareURL(link) {
  return (
    "https://t.me/share/url?" +
    new URLSearchParams({
      url: link,
      text: "SaidChess’da birga shaxmat yoki shashka o‘ynaymizmi? Botda Start tugmasini bosing.",
    })
  );
}
export function recordStart(state, id, referrer) {
  const visits = state.visits;
  if (!Object.hasOwn(visits, id)) {
    const eligible =
      !state.users[id] &&
      /^\d{1,18}$/.test(referrer) &&
      referrer !== id &&
      (state.users[referrer] || visits[referrer]);
    visits[id] = { count: 0 };
    if (eligible) {
      const owner = (visits[referrer] ??= { count: 0 });
      visits[id].invitedBy = referrer;
      owner.count = Math.min(goal, owner.count + 1);
    }
  }
  return accessFor(state, id);
}

export function accessFor(state, id) {
  const visit = (state.visits[id] ??= { count: 0 });
  const unlimited = visit.count >= goal;
  const remaining = Math.max(0, freeGames - (visit.games ?? 0));
  return {
    count: visit.count,
    goal,
    unlimited,
    remaining,
    locked: !unlimited && remaining === 0,
  };
}

export function useGame(state, id) {
  const access = accessFor(state, id);
  if (access.unlimited || access.locked) return false;
  state.visits[id].games = freeGames - access.remaining + 1;
  return access.remaining === 1;
}

export async function inviteMenu(env, id, count) {
  const username = await botName(env);
  const link = referralLink(username, id);
  const text = [
    "🎟 <b>Bepul partiyalaringiz tugadi</b>",
    "Shaxmat va shashkani cheksiz o‘ynash uchun <b>5 ta yangi do‘stingizni</b> taklif qiling. Har bir do‘stingiz havolangiz orqali botga kirib, <b>Start</b> tugmasini bossin.",
    "👥 Qo‘shilgan do‘stlar — <b>" + count + "/" + goal + "</b>",
    link
      ? "Hisobni tekshirish va o‘yinga qaytish uchun /start ni bosing."
      : "Havolani olish uchun /start ni qayta yuboring.",
  ].join("\n\n");
  await telegram(env, "sendMessage", {
    chat_id: id,
    parse_mode: "HTML",
    text,
    ...(link
      ? {
          reply_markup: {
            inline_keyboard: [
              [{ text: "🤝 Do‘stlarni taklif qilish", url: shareURL(link) }],
            ],
          },
        }
      : {}),
  });
}

export async function welcome(env, origin, message) {
  const sender = message?.from;
  const command = message?.text?.match(/^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/);
  if (
    !command ||
    message.chat?.type !== "private" ||
    sender?.is_bot ||
    !sender?.id ||
    sender.id !== message.chat.id
  )
    return;
  const id = String(sender.id);
  const referrer = command[1]?.match(/^ref_(\d{1,18})$/)?.[1];
  const player = command[1]?.match(/^profile_(\d{1,18})$/)?.[1];
  const response = await env.ARENA.get(env.ARENA.idFromName("main")).fetch(
    "https://arena/start",
    {
      method: "POST",
      body: JSON.stringify({ id, referrer }),
    },
  );
  if (!response.ok) throw Error("Taklif qayd etilmadi");
  const access = await response.json();
  if (access.locked) return inviteMenu(env, sender.id, access.count);
  const name = sender.first_name?.trim();
  const greeting =
    name && /[\p{L}\p{N}]/u.test(name)
      ? "Assalomu alaykum, " + name + "! 👋"
      : "Assalomu alaykum! 👋";
  const open = (text, variant) => {
    const url = new URL(origin);
    url.searchParams.set("game", variant);
    if (player) url.searchParams.set("player", player);
    return { text, web_app: { url: url.href } };
  };
  const keyboard = [
    [open("♞ Shaxmat", "chess"), open("◉ Shashka", "draughts")],
  ];
  const caption =
    greeting +
    "\nSaidChess’ga xush kelibsiz!\n\n" +
    (access.unlimited
      ? "♾ Shaxmat va shashka siz uchun cheksiz ochiq."
      : "🎁 Sizda " + access.remaining + " ta bepul partiya bor.") +
    "\n\nQaysi o‘yindan boshlaymiz?";
  const meta = {
    chat_id: sender.id,
    reply_markup: { inline_keyboard: keyboard },
  };
  try {
    await telegram(env, "sendPhoto", {
      ...meta,
      photo: new URL("/welcome.jpg", origin).href,
      caption,
    });
  } catch {
    await telegram(env, "sendMessage", { ...meta, text: caption });
  }
}
