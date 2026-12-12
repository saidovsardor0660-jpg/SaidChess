export const goal = 5;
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
  return {
    count: visits[id].count,
    used: Boolean(state.users[id]?.firstLaunch),
  };
}
export function accessFor(state, user, username) {
  const account = state.users[user.id];
  const visit = (state.visits[user.id] ??= { count: 0 });
  account.firstLaunch ??= user.launch;
  const unlimited = visit.count >= goal;
  return {
    count: visit.count,
    goal,
    unlimited,
    locked: !unlimited && account.firstLaunch !== user.launch,
    url: referralLink(username, user.id),
  };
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
  const { count, used } = await response.json();
  const username = await botName(env);
  const link = referralLink(username, id);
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
    "Assalomu alaykum, " +
    (sender.first_name || "aziz mehmon") +
    "! 👋\nSaidChess’ga xush kelibsiz!\n\nDo‘stingizni bahsga chorlang, onlayn raqib toping yoki bugungi masalani yechib ko‘ring. Qaysi o‘yindan boshlaymiz?";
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

  // Keep the referral prompt below the game buttons in a separate message.
  const unlocked = count >= goal;
  const title = unlocked
    ? "🎉 <b>Cheksiz kirish ochildi!</b>"
    : used
      ? "🎟 <b>Bepul kirishdan foydalandingiz</b>"
      : "🎁 <b>Sizga 1 marta bepul kirish berildi!</b>";
  const details = unlocked
    ? "Endi shaxmat va shashkani istagan paytingiz o‘ynashingiz mumkin. Omad tilaymiz!"
    : "Shaxsiy havolangiz orqali " + goal +
      " ta yangi do‘stingiz botda <b>Start</b> tugmasini bossa, shaxmat va shashkaga <b>cheksiz kirish</b> ochiladi.";
  const progress = "👥 Qo‘shilgan do‘stlar — <b>" + count + "/" + goal + "</b>";
  const reminder = !link && !unlocked
    ? "\n\nHavola hozircha tayyor emas. Birozdan keyin /start ni qayta yuboring."
    : "";
  await telegram(env, "sendMessage", {
    chat_id: sender.id,
    parse_mode: "HTML",
    text: title + "\n\n" + details + "\n\n" + progress + reminder,
    ...(link ? {
      reply_markup: {
        inline_keyboard: [
          [{ text: "🤝 Do‘stlarni taklif qilish", url: shareURL(link) }],
        ],
      },
    } : {}),
  });
}
