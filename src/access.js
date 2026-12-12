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
let closing = false;
export function renderAccess(access, tg) {
  const locked = access.locked && !access.resume;
  $("app").hidden = locked;
  $("entry").hidden = !locked;
  if (!locked) {
    closing = false;
    return;
  }
  for (const modal of document.querySelectorAll("dialog[open]")) modal.close();
  $("gateCopy").textContent = "Telegram chatiga qayting va /start ni bosing.";
  $("recheck").textContent = "Botga qaytish";
  $("recheck").onclick = () => tg?.close?.();
  if (!closing) {
    closing = true;
    tg?.close?.();
  }
}
