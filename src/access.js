import { shareURL } from "./telegram.js";
const $ = (id) => document.getElementById(id);
export function launchKey() {
  const key = sessionStorage.getItem("saidLaunch") ?? crypto.randomUUID();
  sessionStorage.setItem("saidLaunch", key);
  return key;
}
export function startGate(tg, retry) {
  $("recheck").onclick = retry;
  if (!tg?.initData) {
    $("gateCopy").textContent =
      "O‘ynash uchun Telegram botida /start ni bosing va o‘yinni tanlang.";
    $("recheck").hidden = true;
  }
}
export function gateError(message) {
  if (!$("entry").hidden) $("gateCopy").textContent = message;
}
export function renderAccess(access, tg) {
  const locked = access.locked && !access.resume;
  $("app").hidden = locked;
  $("entry").hidden = !locked;
  const score = access.count + "/" + access.goal;
  const share = () => {
    if (!access.url) return;
    const link = shareURL(access.url);
    if (tg?.openTelegramLink) tg.openTelegramLink(link);
    else location.assign(link);
  };
  $("bonus").hidden = access.unlimited || !access.url;
  $("bonus").textContent = "Do‘stlarni taklif qilish · " + score;
  $("bonus").onclick = share;
  if (!locked) return;
  for (const modal of document.querySelectorAll("dialog[open]")) modal.close();
  $("gateTitle").textContent = "Cheksiz kirishni oching";
  $("gateCopy").textContent = access.url
    ? "Havolangiz orqali " +
      (access.goal - access.count) +
      " ta yangi do‘stingiz botda Start tugmasini bossa, ikkala o‘yin ham cheksiz ochiladi."
    : "Havolani yuklab bo‘lmadi. Qayta tekshiring yoki botga /start yuboring.";
  $("refProgress").hidden = false;
  $("refProgress").replaceChildren(
    ...Array.from({ length: access.goal }, (_, i) => {
      const bar = document.createElement("i");
      if (i < access.count) bar.className = "done";
      return bar;
    }),
  );
  $("shareRef").hidden = $("copyRef").hidden = !access.url;
  $("shareRef").textContent = "Do‘stlarni taklif qilish · " + score;
  $("shareRef").onclick = share;
  $("copyRef").onclick = async () => {
    try {
      await navigator.clipboard.writeText(access.url);
      $("copyRef").textContent = "Havola nusxalandi";
    } catch {
      window.prompt("Havolani nusxalang", access.url);
    }
  };
}
