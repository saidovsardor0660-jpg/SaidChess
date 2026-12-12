import { Chess } from "chess.js";
import { toDataURL } from "qrcode";
import { resultFor, timeoutResult } from "./core.js";
import { lessons } from "./lessons.js";
import { puzzles } from "./puzzles.js";
import { pieceSound, prepareSound } from "./sounds.js";

const $ = (id) => document.getElementById(id);
const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const titles = {
  home: "♞ SaidChess",
  play: "O‘ynash",
  game: "SaidChess",
  puzzles: "Masalalar",
  learn: "O‘rganish",
  profile: "Profil",
  tournaments: "Turnirlar",
};
const gameModes = { bullet: "Bullet", blitz: "Blits", rapid: "Rapid" };
const uci = (move) => move.from + move.to + (move.promotion ?? "");
const opposite = (color) => (color === "w" ? "b" : "w");
const colorName = (color) => (color === "w" ? "Oq" : "Qora");
const formatDate = new Intl.DateTimeFormat("uz-UZ", {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const currentUser = () => state?.me?.id;
const onlineGame = () => (mode === "online" && !launching ? state?.game : null);
const liveGame = () => state?.game && !state.game.result;
const computerColor = "b";

let chess = new Chess();
let state,
  engine,
  toastTimer,
  matchTimer,
  dragFrom,
  puzzleStep,
  selected,
  lastMove,
  premove;
let page = "home";
let mode = "local";
let config = { minutes: 10, increment: 0 };
let localClock = { w: 600_000, b: 600_000 };
let localResult, localReason;
let localAt = Date.now();
let serverAt = Date.now();
let flipped = false;
let reviewing = null;
let launching = false;
let busy = false;
let netBusy = false;
let polling = false;
let networkGeneration = 0;
let liveSocket;
let liveRetryAt = 0;
let liveDirty = false;
let lastPoll = -Infinity;
let puzzleIndex = 0;
let courseIndex = 0;
let slideIndex = 0;
let chatSignature = null;
let volume = Number(localStorage.getItem("scVolume") ?? 85);
let soundOn = localStorage.getItem("scSound") !== "off";

function loadList(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(data) ? data : []);
  } catch {
    return new Set();
  }
}
const solved = loadList("scPuzzlesV5");
if (localStorage.getItem("scPuzzlesV5") === null) {
  const oldProgress = Number(localStorage.getItem("scSolved") ?? 0);
  for (let index = 0; index < Math.min(3, oldProgress); index++)
    solved.add(index);
}
const completed = loadList("scLessonsV5");

function notice(message) {
  $("notice").textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $("notice").textContent = "";
  }, 4500);
}

function playSound(kind) {
  if (soundOn) pieceSound(kind, volume / 100);
}

function updateSound() {
  $("sound").textContent = soundOn ? "♫" : "×♫";
  $("sound").setAttribute("aria-pressed", String(soundOn));
  $("muteText").textContent = soundOn ? "Ovozni o‘chirish" : "Ovozni yoqish";
  $("volume").value = volume;
}

function toggleSound() {
  soundOn = !soundOn;
  localStorage.setItem("scSound", soundOn ? "on" : "off");
  updateSound();
  playSound("move");
}

$("sound").onclick = toggleSound;
$("mute").onclick = toggleSound;
$("volume").oninput = (event) => {
  volume = Number(event.target.value);
  localStorage.setItem("scVolume", String(volume));
};
$("volume").onchange = () => playSound("move");
document.addEventListener(
  "pointerdown",
  () => {
    if (soundOn) prepareSound();
  },
  { once: true },
);
updateSound();

function show(next) {
  page = next;
  for (const section of document.querySelectorAll(".page"))
    section.hidden = section.id !== next;
  for (const button of document.querySelectorAll("nav button"))
    button.classList.toggle("active", button.dataset.page === next);
  document.body.classList.toggle("game-mode", next === "game");
  $("back").hidden = next === "home";
  $("title").textContent = titles[next];
  if (next === "game") {
    tg?.expand();
    renderGame();
  }
  if (next === "puzzles") renderPuzzles();
  if (next === "profile" && state) updateCommunity(state);
  window.scrollTo(0, 0);
}

function readConfig() {
  const [minutes, increment] =
    $("preset").value === "custom"
      ? [Number($("minutes").value), Number($("increment").value)]
      : $("preset").value.split(",").map(Number);
  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 180 ||
    !Number.isInteger(increment) ||
    increment < 0 ||
    increment > 60
  )
    throw Error("Vaqt: 1–180 daqiqa, qo‘shimcha: 0–60 soniya");
  return { minutes, increment };
}

$("preset").onchange = () => {
  $("custom").hidden = $("preset").value !== "custom";
};
for (const button of document.querySelectorAll("[data-page]"))
  button.onclick = () => show(button.dataset.page);
$("back").onclick = () => {
  if (page === "game" && mode === "puzzle") {
    show("puzzles");
    return;
  }
  if (page === "game" && mode !== "online") stopEngine();
  show("home");
};

async function api(action, body) {
  if (!tg?.initData)
    throw Error("Onlayn o‘ynash uchun SaidChess’ni Telegram orqali oching");
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Init": tg.initData,
    },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(12_000),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Server xatosi");
  return data;
}

let closePrompt;
function prompt(title, message, options = [], input = null) {
  closePrompt?.();
  return new Promise((resolve) => {
    const modal = $("modal");
    $("modalTitle").textContent = title;
    $("modalText").textContent = message;
    $("modalInput").hidden = input === null;
    $("modalInput").value = input ?? "";
    const controls = $("modalChoices");
    controls.replaceChildren(
      ...options.map(([label, value]) =>
        makeButton(label, () =>
          finish(value === "input" ? $("modalInput").value.trim() : value),
        ),
      ),
    );
    const finish = (value) => {
      closePrompt = null;
      modal.close();
      resolve(value);
    };
    closePrompt = () => finish(null);
    $("modalClose").onclick = closePrompt;
    modal.oncancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    $("modalInput").onkeydown = (event) => {
      if (
        event.key === "Enter" &&
        options.some(([, value]) => value === "input")
      )
        finish($("modalInput").value.trim());
    };
    modal.showModal();
  });
}

function makeButton(label, handler, className = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.className = className;
  button.onclick = handler;
  return button;
}

function pieceImage(piece) {
  const img = document.createElement("img");
  img.src = "/pieces/" + piece.color + piece.type.toUpperCase() + ".svg";
  img.alt = "";
  img.draggable = false;
  return img;
}

function drawBoard(board, position, options = {}) {
  const legal = options.selected
    ? position
        .moves({ square: options.selected, verbose: true })
        .map((move) => move.to)
    : [];
  const cells = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const file = options.flipped ? 7 - x : x;
      const rank = options.flipped ? y + 1 : 8 - y;
      const letter = "abcdefgh"[file];
      const square = letter + rank;
      const piece = position.get(square);
      const cell = document.createElement(
        options.interactive ? "button" : "div",
      );
      cell.className = "square";
      cell.classList.toggle("dark", (file + rank) % 2 === 1);
      cell.classList.toggle("occupied", Boolean(piece));
      cell.classList.toggle("selected", options.selected === square);
      cell.classList.toggle("legal", legal.includes(square));
      cell.classList.toggle(
        "last",
        options.last?.from === square ||
          options.last?.to === square ||
          Boolean(options.highlights?.includes(square)),
      );
      cell.classList.toggle(
        "prepared",
        options.premove?.from === square || options.premove?.to === square,
      );
      if (options.interactive) {
        cell.type = "button";
        cell.dataset.square = square;
        cell.setAttribute(
          "aria-label",
          square + (piece ? " " + piece.color + piece.type : ""),
        );
      }
      if (piece) cell.append(pieceImage(piece));
      if (options.interactive && (x === 0 || y === 7)) {
        if (x === 0) addCoordinate(cell, rank);
        if (y === 7) addCoordinate(cell, letter, " file");
      }
      if (
        options.mate &&
        piece?.type === "k" &&
        piece.color === position.turn()
      ) {
        const crown = document.createElement("span");
        crown.className = "mate-mark";
        crown.setAttribute("aria-label", "Mat");
        crown.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2.5 11h-13L3 7Z"/><path d="M7 21h10"/></svg>';
        cell.append(crown);
      }
      cells.push(cell);
    }
  }
  board.replaceChildren(...cells);
}

function addCoordinate(cell, text, className = "") {
  const span = document.createElement("span");
  span.className = "coord" + className;
  span.textContent = text;
  cell.append(span);
}

function currentClock() {
  if (mode === "puzzle") return null;
  if (mode === "online") {
    const game = onlineGame();
    if (!game?.b) return null;
    const clock = { ...game.clock };
    if (!game.result)
      clock[game.turn] = Math.max(
        0,
        clock[game.turn] - (Date.now() - serverAt),
      );
    return clock;
  }
  const clock = { ...localClock };
  if (!localResult)
    clock[chess.turn()] = Math.max(
      0,
      clock[chess.turn()] - (Date.now() - localAt),
    );
  return clock;
}

function renderClocks() {
  const game = onlineGame();
  const clock = currentClock();
  const bottom = flipped ? "b" : "w";
  for (const [element, color] of [
    [$("opClock"), opposite(bottom)],
    [$("myClock"), bottom],
  ]) {
    element.hidden = !clock;
    if (!clock) continue;
    const seconds = Math.ceil(clock[color] / 1000);
    element.textContent =
      Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    element.classList.toggle(
      "active",
      !(game?.result || localResult) && chess.turn() === color,
    );
    element.classList.toggle("low", seconds <= 10);
  }
  if (clock && mode !== "online" && !localResult && clock[chess.turn()] === 0) {
    localClock = clock;
    localResult = timeoutResult(chess);
    localReason = "timeout";
    stopEngine();
    playSound("end");
    renderGame();
  }
}

function playerName(game, color) {
  if (game?.names?.[color]) return game.names[color];
  if (mode === "computer") return color === computerColor ? "Stockfish" : "Siz";
  if (mode === "online")
    return color === "w" ? (state?.me?.name ?? "Siz") : "Raqib";
  return colorName(color);
}

function reachedPosition() {
  const history = chess.history({ verbose: true });
  if (reviewing === null) return { position: chess, marker: lastMove, history };
  const position = new Chess(history[0]?.before ?? chess.fen());
  let marker;
  for (const move of history.slice(0, reviewing)) marker = position.move(move);
  return { position, marker, history };
}

function resultMessage(result, reason) {
  const resultText =
    result === "aborted"
      ? "Partiya bekor qilindi"
      : result === "draw"
        ? "Durang"
        : colorName(result) + " g‘alaba qozondi";
  const reasonText = {
    mate: "Mat",
    timeout: "Vaqt tugadi",
    resign: "Taslim",
    agreement: "Kelishuv",
  }[reason];
  return [resultText, reasonText].filter(Boolean).join(" · ");
}

function renderGame() {
  if (page !== "game") return;
  const game = onlineGame();
  const result = game?.result ?? localResult;
  const reason = game?.reason ?? localReason;
  const { position, marker, history } = reachedPosition();
  drawBoard($("board"), position, {
    interactive: true,
    flipped,
    selected,
    last: marker,
    premove,
    mate: position.isCheckmate(),
  });
  const bottom = flipped ? "b" : "w";
  const top = opposite(bottom);
  $("opponent").textContent = playerName(game, top);
  $("player").textContent = playerName(game, bottom);
  $("opRating").textContent = game?.ratings?.[top] ?? "";
  $("myRating").textContent = game?.ratings?.[bottom] ?? "";
  $("opAvatar").replaceChildren(pieceImage({ color: top, type: "k" }));
  $("myAvatar").replaceChildren(pieceImage({ color: bottom, type: "k" }));
  const ply = reviewing ?? history.length;
  $("previousMove").disabled = ply === 0 || mode === "puzzle";
  $("nextMove").disabled = ply === history.length || mode === "puzzle";
  $("moves").textContent = history.map((move) => move.san).join("  ");
  $("moves").hidden = history.length === 0;
  const rating = game?.rating;
  const myColor = game?.w === currentUser() ? "w" : "b";
  const delta = rating?.delta[myColor];
  let message = result
    ? resultMessage(result, reason)
    : mode === "puzzle"
      ? puzzles[puzzleIndex].label
      : mode === "online" && !game?.b
        ? game?.code
          ? "Taklif kodi: " + game.code
          : "Raqib qidirilmoqda…"
        : colorName(chess.turn()) +
          " yuradi" +
          (chess.isCheck() ? " · Shoh!" : "");
  if (rating && result) {
    const signed = (delta > 0 ? "+" : "") + delta;
    message +=
      " · " +
      gameModes[rating.format] +
      " " +
      signed +
      " (" +
      rating.before[myColor] +
      " → " +
      rating.after[myColor] +
      ") · K=" +
      rating.factor;
  }
  if (reviewing !== null)
    message = "Yurishlar tarixi · " + ply + "/" + history.length;
  if (premove && reviewing === null)
    message += " · Navbatdagi yurish belgilandi";
  $("status").textContent = message;
  $("gameChat").disabled = !game?.b;
  $("cancel").hidden = mode !== "online" || Boolean(game?.b) || Boolean(result);
  $("cancel").disabled = launching;
  $("rematch").hidden =
    !result || mode === "puzzle" || (!game?.b && mode === "online");
  $("puzzleContinue").hidden =
    mode !== "puzzle" || !result || puzzleIndex === puzzles.length - 1;
  $("draw").hidden = mode !== "online" || !game?.b || Boolean(result);
  $("abort").hidden =
    !game?.b ||
    Boolean(result) ||
    Boolean(game.tournament) ||
    history.length >= 2;
  $("resign").hidden =
    mode === "puzzle" || Boolean(result) || (mode === "online" && !game?.b);
  $("shareGame").hidden =
    mode === "puzzle" || (mode === "online" ? !game?.b : !history.length);
  $("report").hidden = !game?.tournament;
  const draw = game?.drawOffer && game.drawOffer !== currentUser() && !result;
  const rematch =
    game?.rematchOffer && game.rematchOffer !== currentUser() && result;
  $("offer").hidden = !draw && !rematch;
  $("offerText").textContent = draw
    ? "Raqib durang taklif qildi"
    : "Raqib revansh taklif qildi";
  $("accept").onclick = () => gameAction(draw ? "drawAccept" : "rematch");
  $("decline").onclick = () =>
    gameAction(draw ? "drawDecline" : "rematchDecline");
  if (mode === "online" && !game?.b && !result) {
    showOverlay(
      game?.code ? "Do‘stingizni kutyapmiz" : "Raqib qidirilmoqda",
      game?.code ?? "",
      true,
    );
  } else if ($("matchOverlay").classList.contains("searching")) {
    $("matchOverlay").hidden = true;
    $("matchOverlay").classList.remove("searching");
  }
  renderClocks();
}

function showOverlay(label, detail, searching = false) {
  const overlay = $("matchOverlay");
  if (
    !overlay.hidden &&
    overlay.dataset.label === label &&
    overlay.dataset.detail === detail
  )
    return;
  clearTimeout(matchTimer);
  overlay.dataset.label = label;
  overlay.dataset.detail = detail;
  overlay.classList.toggle("searching", searching);
  const title = document.createElement("strong");
  title.textContent = label;
  const sub = document.createElement("span");
  sub.textContent = detail;
  overlay.replaceChildren(title, sub);
  overlay.hidden = false;
  if (!searching)
    matchTimer = setTimeout(() => {
      overlay.hidden = true;
    }, 900);
}

function rewind(change) {
  const length = chess.history().length;
  const next = Math.max(0, Math.min(length, (reviewing ?? length) + change));
  reviewing = next === length ? null : next;
  selected = null;
  premove = null;
  renderGame();
}
$("previousMove").onclick = () => rewind(-1);
$("nextMove").onclick = () => rewind(1);

function resetBoard(position = new Chess()) {
  chess = position;
  selected = lastMove = premove = localResult = localReason = puzzleStep = null;
  reviewing = null;
  flipped = false;
  $("matchOverlay").hidden = true;
}

function playMoveSound(move) {
  playSound(
    chess.isCheckmate()
      ? "mate"
      : chess.isCheck()
        ? "check"
        : move?.captured
          ? "capture"
          : "move",
  );
}

function touchSquare(square) {
  if (
    busy ||
    launching ||
    reviewing !== null ||
    localResult ||
    chess.isGameOver()
  )
    return;
  const game = onlineGame();
  if (mode === "online" && (!game?.b || game.result)) return;
  if (mode === "computer" && chess.turn() === computerColor) return;
  const own = game ? (game.w === currentUser() ? "w" : "b") : chess.turn();
  const piece = chess.get(square);
  if (piece?.color === own) {
    selected = square;
    premove = null;
    renderGame();
    return;
  }
  if (!selected) return;
  const from = selected;
  selected = null;
  if (game && chess.turn() !== own) {
    premove = { from, to: square, promotion: "q" };
    renderGame();
    return;
  }
  const candidates = chess
    .moves({ square: from, verbose: true })
    .filter((move) => move.to === square);
  if (!candidates.length) {
    renderGame();
    return;
  }
  chooseMove(candidates);
}

async function chooseMove(candidates) {
  busy = true;
  try {
    let move = candidates[0];
    if (candidates.length > 1) {
      const choice = await prompt("Piyodani almashtirish", "Donani tanlang.", [
        ["Farzin", "q"],
        ["Rux", "r"],
        ["Fil", "b"],
        ["Ot", "n"],
      ]);
      move = candidates.find((candidate) => candidate.promotion === choice);
    }
    if (move) await submitMove(move);
  } catch (error) {
    notice(error.message);
  } finally {
    busy = false;
    renderGame();
    if (liveDirty) refresh();
  }
}

async function submitMove(move) {
  if (mode === "online") {
    const game = onlineGame();
    ++networkGeneration;
    apply(
      await api("move", {
        id: game.id,
        from: move.from,
        to: move.to,
        promotion: move.promotion,
        key: crypto.randomUUID(),
      }),
    );
    return;
  }
  if (mode === "puzzle") {
    puzzleMove(move);
    return;
  }
  const clock = currentClock();
  if (clock[chess.turn()] <= 0) return;
  finishLocalMove(chess.move(move), clock);
  if (mode === "computer" && !localResult) think();
}

function finishLocalMove(move, clock) {
  localClock = clock;
  localClock[move.color] += config.increment * 1000;
  localAt = Date.now();
  lastMove = move;
  localResult = resultFor(chess);
  localReason = chess.isCheckmate() ? "mate" : null;
  playMoveSound(move);
  renderGame();
}

function puzzleMove(move) {
  const puzzle = puzzles[puzzleIndex];
  const key = uci(move);
  if (
    puzzleStep
      ? !puzzleStep.includes(key)
      : !Object.hasOwn(puzzle.solutions, key)
  ) {
    notice("Bu yurish yechim emas. Yana urinib ko‘ring.");
    return;
  }
  lastMove = chess.move(move);
  if (chess.isCheckmate()) {
    localResult = lastMove.color;
    localReason = "mate";
    solved.add(puzzleIndex);
    localStorage.setItem("scPuzzlesV5", JSON.stringify([...solved]));
    playSound("mate");
    notice("To‘g‘ri! Mat topildi.");
    return;
  }
  const branches = puzzle.solutions[key];
  const reply = Object.keys(branches).sort(
    (a, b) => branches[a].length - branches[b].length,
  )[0];
  lastMove = chess.move({
    from: reply.slice(0, 2),
    to: reply.slice(2, 4),
    promotion: reply[4],
  });
  puzzleStep = branches[reply];
  playMoveSound(lastMove);
}

$("board").onclick = (event) => {
  const square = event.target.closest("[data-square]")?.dataset.square;
  if (square) touchSquare(square);
};
$("board").onpointerdown = (event) => {
  const square = event.target.closest("[data-square]")?.dataset.square;
  dragFrom = square ? { square, x: event.clientX, y: event.clientY } : null;
};
document.addEventListener("pointerup", (event) => {
  if (!dragFrom) return;
  const { square, x, y } = dragFrom;
  dragFrom = null;
  if (Math.hypot(event.clientX - x, event.clientY - y) < 12) return;
  const to = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest("#board [data-square]")?.dataset.square;
  if (!to || to === square) return;
  const game = onlineGame();
  const own = game ? (game.w === currentUser() ? "w" : "b") : chess.turn();
  if (chess.get(square)?.color !== own) return;
  selected = square;
  touchSquare(to);
});
document.addEventListener("pointercancel", () => {
  dragFrom = null;
});

function stopEngine() {
  engine?.terminate();
  engine = null;
}

function think() {
  if (!engine) return;
  engine.postMessage("setoption name Skill Level value " + $("level").value);
  engine.postMessage("position fen " + chess.fen());
  engine.postMessage("go movetime 700");
}

function startLocal(next, time) {
  if (liveGame() || state?.waiting) {
    notice("Faol onlayn partiya yoki qidiruv bor");
    return;
  }
  stopEngine();
  mode = next;
  resetBoard();
  config = time;
  localClock = { w: time.minutes * 60_000, b: time.minutes * 60_000 };
  localAt = Date.now();
  show("game");
  showOverlay(
    next === "computer" ? "Siz · Stockfish" : "Oq · Qora",
    time.minutes + "+" + time.increment,
  );
  if (next !== "computer") return;
  try {
    engine = new Worker("/stockfish.js");
    engine.onerror = () => {
      stopEngine();
      notice("Stockfish yuklanmadi");
    };
    engine.onmessage = (event) => {
      const line = String(event.data);
      if (
        !line.startsWith("bestmove ") ||
        mode !== "computer" ||
        localResult ||
        chess.turn() !== computerColor
      )
        return;
      const input = line.split(" ")[1];
      const clock = currentClock();
      if (clock[computerColor] <= 0) return;
      try {
        finishLocalMove(
          chess.move({
            from: input.slice(0, 2),
            to: input.slice(2, 4),
            promotion: input[4],
          }),
          clock,
        );
      } catch (error) {
        notice(error.message);
      }
    };
    engine.postMessage("uci");
    engine.postMessage("isready");
  } catch (error) {
    notice(error.message);
  }
}

for (const [id, next] of [
  ["local", "local"],
  ["computer", "computer"],
]) {
  $(id).onclick = () => {
    try {
      startLocal(next, readConfig());
    } catch (error) {
      notice(error.message);
    }
  };
}

function startPuzzle(index) {
  if (liveGame() || state?.waiting) {
    notice("Faol onlayn partiya yoki qidiruv bor");
    return;
  }
  stopEngine();
  mode = "puzzle";
  puzzleIndex = index;
  resetBoard(new Chess(puzzles[index].fen));
  show("game");
}

function renderPuzzles() {
  $("puzzleSummary").textContent =
    solved.size +
    "/" +
    puzzles.length +
    " yechildi · bir yoki ikki yurishda mat";
  const groups = new Map();
  puzzles.forEach((puzzle, index) => {
    const label = index < 3 ? "Boshlang‘ich mashqlar" : puzzle.label;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(index);
  });
  $("puzzlePath").replaceChildren(
    ...[...groups].map(([label, indices]) => {
      const group = document.createElement("section");
      group.className = "panel puzzle-group";
      const title = document.createElement("h2");
      title.textContent = label;
      const buttons = document.createElement("div");
      buttons.className = "puzzle-grid";
      for (const index of indices) {
        const text = solved.has(index) ? "✓ " + (index + 1) : String(index + 1);
        buttons.append(
          makeButton(
            text,
            () => startPuzzle(index),
            solved.has(index) ? "solved" : "",
          ),
        );
      }
      group.append(title, buttons);
      return group;
    }),
  );
}
$("nextPuzzle").onclick = () =>
  startPuzzle(
    Math.max(
      0,
      puzzles.findIndex((_, index) => !solved.has(index)),
    ),
  );
$("puzzleContinue").onclick = () => startPuzzle(puzzleIndex + 1);

function renderCourses() {
  $("lessons").replaceChildren(
    ...lessons.map((course, index) => {
      const button = makeButton(
        "",
        () => {
          courseIndex = index;
          slideIndex = 0;
          renderSlide();
          $("lessonDialog").showModal();
        },
        "course-card",
      );
      const title = document.createElement("strong");
      title.textContent = course.title;
      const subtitle = document.createElement("small");
      subtitle.textContent =
        course.slides.length +
        " slayd" +
        (completed.has(index) ? " · yakunlandi" : "");
      const icon = pieceImage({
        color: course.icon[0],
        type: course.icon[1].toLowerCase(),
      });
      const text = document.createElement("span");
      text.append(title, subtitle);
      button.append(icon, text);
      return button;
    }),
  );
}
function renderSlide() {
  const course = lessons[courseIndex];
  const [title, text, fen, highlights] = course.slides[slideIndex];
  $("slideCounter").textContent =
    course.title + " · " + (slideIndex + 1) + "/" + course.slides.length;
  $("lessonTitle").textContent = title;
  $("lessonText").textContent = text;
  drawBoard($("lessonBoard"), fen ? new Chess(fen) : new Chess(), {
    highlights,
  });
  $("previousSlide").disabled = slideIndex === 0;
  $("nextSlide").textContent =
    slideIndex === course.slides.length - 1 ? "Yakunlash" : "Keyingi";
}
$("previousSlide").onclick = () => {
  slideIndex--;
  renderSlide();
};
$("nextSlide").onclick = () => {
  if (slideIndex < lessons[courseIndex].slides.length - 1) {
    slideIndex++;
    renderSlide();
    return;
  }
  completed.add(courseIndex);
  localStorage.setItem("scLessonsV5", JSON.stringify([...completed]));
  $("lessonDialog").close();
  renderCourses();
};

function row(title, detail, buttons = []) {
  const element = document.createElement("div");
  element.className = "listrow";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const description = document.createElement("small");
  description.textContent = detail;
  element.append(heading, description);
  if (buttons.length) {
    const controls = document.createElement("div");
    controls.className = "row-actions";
    controls.append(...buttons);
    element.append(controls);
  }
  return element;
}

function flag(country) {
  return /^[A-Z]{2}$/.test(country ?? "")
    ? [...country]
        .map((letter) =>
          String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65),
        )
        .join("")
    : "";
}

function signedUser(person) {
  return [
    person.name,
    flag(person.country),
    person.handle ? "@" + person.handle : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

async function showProfile(person) {
  const data = await mutate("playerProfile", { id: person.id });
  if (!data?.player) return;
  person = data.player;
  const ratings = Object.entries(gameModes)
    .map(([key, label]) => label + " " + (person.ratings[key] ?? "—"))
    .join(" · ");
  const text =
    person.level +
    "-daraja · " +
    person.league +
    " liga · " +
    person.elo +
    " ELO\n" +
    ratings +
    "\n" +
    person.wins +
    " g‘alaba · " +
    person.draws +
    " durang · " +
    person.losses +
    " mag‘lubiyat" +
    "\n" +
    person.friendsCount +
    " do‘st · " +
    person.views +
    " profil ko‘rish" +
    "\n" +
    (person.awards?.length ? person.awards.join(" · ") : "Nishonlar hali yo‘q");
  const friendship = state.friends.some((friend) => friend.id === person.id);
  const choice = await prompt(
    signedUser(person),
    text,
    person.id === currentUser()
      ? []
      : [
          [
            friendship ? "O‘yinga taklif" : "Do‘stlik so‘rovi",
            friendship ? "invite" : "add",
          ],
        ],
  );
  if (choice === "add")
    mutate("friendRequest", { id: person.id }, "Do‘stlik so‘rovi yuborildi");
  if (choice === "invite") {
    try {
      launch("invite", { ...readConfig(), target: person.id });
    } catch (error) {
      notice(error.message);
    }
  }
}

$("editProfile").onclick = async () => {
  if (!state?.me) return;
  const name = await prompt(
    "Profil nomi",
    "Ismingizni kiriting. Bo‘sh qoldirilsa Telegram ismi ishlatiladi.",
    [["Keyingi", "input"]],
    state.me.name,
  );
  if (name === null) return;
  const country = await prompt(
    "Mamlakat bayrog‘i",
    "Ikki harfli mamlakat kodi, masalan UZ. Ixtiyoriy.",
    [["Saqlash", "input"]],
    state.me.country ?? "",
  );
  if (country !== null)
    mutate("editProfile", { name, country }, "Profil saqlandi");
};
function profileURL() {
  return state?.botUsername && state?.me
    ? "https://t.me/" + state.botUsername + "?start=profile_" + state.me.id
    : null;
}

$("shareProfile").onclick = () => {
  if (!state?.me) return;
  const url = profileURL();
  shareText(
    url ??
      "SaidChess’da profilimni toping. O‘yinchi ID: " +
        state.me.id +
        (state.me.handle ? " · @" + state.me.handle : ""),
  );
};

$("profileQR").onclick = async () => {
  const url = profileURL();
  if (!url) return;
  try {
    $("profileQRImage").src = await toDataURL(url, { width: 235, margin: 3 });
    $("profileQRDialog").showModal();
  } catch (error) {
    notice(error.message);
  }
};

function friendRequestRow(person) {
  return row(signedUser(person), "Do‘stlik so‘rovi", [
    makeButton(
      "Qabul qilish",
      () => mutate("friendAccept", { id: person.id }, "Do‘st qo‘shildi"),
      "primary",
    ),
    makeButton("Rad etish", () => mutate("friendDecline", { id: person.id })),
  ]);
}

function updateCommunity(data) {
  const person = data.me;
  $("presence").hidden = false;
  $("onlineCount").textContent = data.online;
  $("playingCount").textContent = data.playing + " ta o‘ynamoqda";
  const latest = data.lastFinished;
  $("lastGame").hidden = !latest;
  if (latest) {
    const result =
      latest.result === "draw"
        ? "Durang"
        : latest.result === latest.color
          ? "G‘alaba"
          : "Mag‘lubiyat";
    const rating = latest.rating;
    const delta = rating?.delta[latest.color];
    const signed =
      delta == null
        ? ""
        : " · " +
          (delta > 0 ? "+" : "") +
          delta +
          " " +
          gameModes[rating.format];
    const summary =
      result + (latest.opponent ? " · " + latest.opponent : "") + signed;
    $("lastGameSummary").textContent = summary;
    $("lastGameDetails").onclick = () => {
      const seconds = (color) => Math.ceil((latest.clock?.[color] ?? 0) / 1000);
      const detail =
        resultMessage(latest.result, latest.reason) +
        "\n" +
        latest.moves +
        " yarim yurish · Oqda " +
        seconds("w") +
        " s, qorada " +
        seconds("b") +
        " s qoldi.";
      const score = rating
        ? "\n" +
          gameModes[rating.format] +
          " " +
          rating.before[latest.color] +
          " → " +
          rating.after[latest.color] +
          ". Kutilgan natija " +
          Math.round(rating.expected[latest.color] * 100) +
          "% · K=" +
          rating.factor +
          "."
        : latest.rated
          ? "\nBu partiya avvalgi reyting tizimida hisoblangan."
          : "\nDo‘stlik partiyasi reytingga ta’sir qilmaydi.";
      prompt("Natija tafsilotlari", detail + score);
    };
  }
  $("resume").hidden = !((data.game && !data.game.result) || data.waiting);
  $("resume").textContent = data.waiting
    ? "Qidiruvga qaytish"
    : data.game?.b
      ? "Faol partiyaga qaytish"
      : "Taklifga qaytish";
  $("editProfile").disabled = false;
  $("shareProfile").disabled = false;
  $("profileQR").hidden = !data.botUsername;
  $("profileName").textContent = [person.name, flag(person.country)]
    .filter(Boolean)
    .join(" ");
  $("profileActivity").hidden = false;
  $("profileActivity").replaceChildren(
    row("Liga", person.league),
    row("Ketma-ket kunlar", String(person.streak)),
    row("Yechilgan masala", String(solved.size)),
  );
  $("profileStats").textContent = person.handle
    ? "@" + person.handle
    : person.online
      ? "Onlayn"
      : "SaidChess shaxmatchisi";
  $("profileLevel").textContent = person.level + "-daraja";
  $("friendCount").textContent =
    person.friendsCount + " do‘st · " + person.views + " profil ko‘rish";
  $("joinedOn").textContent = person.joined
    ? formatDate.format(person.joined)
    : "";
  $("rating").textContent = person.elo;
  $("played").textContent = person.played;
  $("records").textContent =
    person.wins +
    " g‘alaba · " +
    person.draws +
    " durang · " +
    person.losses +
    " mag‘lubiyat";
  $("ratingsByTime").replaceChildren(
    ...Object.entries(gameModes).map(([key, label]) =>
      row(label, String(person.ratings[key] ?? "—")),
    ),
  );
  $("awards").replaceChildren(
    ...(person.awards.length
      ? person.awards.map((award) => {
          const badge = document.createElement("span");
          badge.textContent = award;
          return badge;
        })
      : ["Hali nishonlar yo‘q"]),
  );
  $("homeRequests").hidden = !data.requests.length && !data.challenges?.length;
  $("homeRequests").querySelector("h2").textContent = data.challenges?.length
    ? "Takliflar"
    : "Do‘stlik so‘rovlari";
  const challenges = (data.challenges ?? []).map((challenge) =>
    row(
      challenge.name,
      challenge.minutes + "+" + challenge.increment + " · Do‘stlik partiyasi",
      [
        makeButton(
          "O‘ynash",
          () => launch("join", { id: challenge.code }),
          "primary",
        ),
        makeButton("Rad etish", () =>
          mutate("declineChallenge", { id: challenge.id }),
        ),
      ],
    ),
  );
  $("homeRequestList").replaceChildren(
    ...challenges,
    ...data.requests.map(friendRequestRow),
  );
  $("friendRequests").replaceChildren(...data.requests.map(friendRequestRow));
  $("friends").replaceChildren(
    ...data.friends.map((friend) =>
      row(
        signedUser(friend),
        (friend.online ? "Onlayn" : "Oflayn") + " · " + friend.elo,
        [
          makeButton("Profil", () => showProfile(friend)),
          makeButton("O‘yinga taklif", () => {
            try {
              launch("invite", { ...readConfig(), target: friend.id });
            } catch (error) {
              notice(error.message);
            }
          }),
          makeButton("O‘chirish", async () => {
            if (
              await prompt("Do‘stni o‘chirish", signedUser(friend), [
                ["O‘chirish", true],
              ])
            )
              mutate("friendRemove", { id: friend.id });
          }),
        ],
      ),
    ),
  );
  $("leaders").replaceChildren(
    ...data.leaders.map((leader, index) =>
      row(index + 1 + ". " + signedUser(leader), String(leader.elo), [
        makeButton("Profil", () => showProfile(leader)),
      ]),
    ),
  );
  $("tour").replaceChildren(
    ...data.tournaments.map((tournament) => {
      const buttons = [];
      if (!tournament.round) {
        if (tournament.owner === person.id)
          buttons.push(
            makeButton(
              "Boshlash",
              () => mutate("startTournament", { id: tournament.id }),
              "primary",
            ),
          );
        else if (!tournament.players.includes(person.id))
          buttons.push(
            makeButton("Qo‘shilish", () =>
              mutate("joinTournament", { id: tournament.id }),
            ),
          );
      }
      const details = tournament.done
        ? tournament.pendingReports
          ? "Halollik tekshiruvida"
          : "Yakunlandi"
        : tournament.round
          ? tournament.round +
            "/" +
            (tournament.schedule?.length ?? 1) +
            " raund"
          : "Ro‘yxat ochiq";
      const card = row(
        tournament.name,
        details +
          " · " +
          tournament.players.length +
          "/8 · " +
          tournament.prize,
        buttons,
      );
      for (const player of tournament.standings) {
        const standing = document.createElement("small");
        standing.textContent =
          player.name +
          " · " +
          player.points +
          " ball" +
          (tournament.winners.includes(player.id) ? " · Chempion" : "");
        card.append(standing);
      }
      return card;
    }),
  );
  $("reviews").replaceChildren(
    ...data.reports.map((report) =>
      row("Halollik bo‘yicha xabar", report.reason || "Sabab kiritilmagan", [
        makeButton("PGNni ko‘rish", async () => {
          try {
            const result = await api("reviewGame", { id: report.key });
            await navigator.clipboard.writeText(result.pgn);
            notice("Tekshiruv uchun PGN nusxalandi");
          } catch (error) {
            notice(error.message);
          }
        }),
        makeButton("Rad etish", () => review(report, "dismissed")),
        makeButton("Diskvalifikatsiya", () => review(report, "confirmed")),
      ]),
    ),
  );
}

async function review(report, verdict) {
  if (
    await prompt("Xabarni tekshirish", report.reason || "Sabab kiritilmagan", [
      ["Tasdiqlash", true],
    ])
  )
    mutate("reviewReport", { id: report.key, verdict });
}

function communityHash(data) {
  return JSON.stringify([
    data.me,
    data.lastFinished,
    data.online,
    data.playing,
    data.waiting,
    data.game?.id,
    data.game?.result,
    data.game?.b,
    data.requests,
    data.friends,
    data.challenges,
    data.leaders,
    data.tournaments,
    data.reports,
  ]);
}

function gameHash(game) {
  return game
    ? JSON.stringify([
        game.id,
        game.b,
        game.result,
        game.drawOffer,
        game.rematchOffer,
        game.moves.length,
      ])
    : "";
}

function loadOnlinePosition(game) {
  const history = new Chess();
  for (const move of game.moves) history.move(move);
  chess = history;
  lastMove = chess.history({ verbose: true }).at(-1);
}

function apply(data, force = false) {
  const previous = state;
  const old = previous?.game;
  state = data;
  const game = data.game;
  if (data !== previous) serverAt = Date.now();
  if (!previous || communityHash(previous) !== communityHash(data))
    updateCommunity(data);
  const started = game?.b && !game.result && (!old?.b || old.id !== game.id);
  if (started && (mode === "online" || page === "tournaments")) {
    stopEngine();
    mode = "online";
    resetBoard();
  }
  if (mode === "online" && game) {
    const change =
      game.id !== old?.id || game.moves.length !== old?.moves?.length;
    if (force || change || started) {
      loadOnlinePosition(game);
      if (force || started || game.id !== old?.id) {
        flipped = game.b === currentUser();
        reviewing = null;
      }
      if (change) selected = null;
      if (change && !force && lastMove && old?.id === game.id)
        playMoveSound(lastMove);
    }
    if (
      game.result &&
      !old?.result &&
      game.id === old?.id &&
      !(change && lastMove && game.reason === "mate")
    )
      playSound("end");
  }
  if (started && mode === "online" && !launching) {
    show("game");
    showOverlay(
      game.names.w + " · " + game.names.b,
      game.minutes + "+" + game.increment,
    );
  }
  if (
    mode === "online" &&
    page === "game" &&
    (force ||
      gameHash(old) !== gameHash(game) ||
      previous?.waiting !== data.waiting)
  )
    renderGame();
  renderChat();
  if (
    premove &&
    game?.b &&
    !game.result &&
    game[chess.turn()] === currentUser() &&
    !busy
  ) {
    const chosen = premove;
    premove = null;
    const candidate = chess
      .moves({ square: chosen.from, verbose: true })
      .find(
        (move) =>
          move.to === chosen.to &&
          (!move.promotion || move.promotion === chosen.promotion),
      );
    if (candidate) chooseMove([candidate]);
    else renderGame();
  }
}

async function mutate(action, body, success) {
  if (netBusy || busy) return;
  netBusy = true;
  ++networkGeneration;
  try {
    const data = await api(action, body);
    apply(data);
    if (success) notice(success);
    return data;
  } catch (error) {
    notice(
      error.name === "TimeoutError"
        ? "Server javobi kechikdi. Holat qayta tekshirilmoqda."
        : error.message,
    );
  } finally {
    netBusy = false;
    if (liveDirty) refresh();
  }
}

async function launch(action, body) {
  if (netBusy || busy) return;
  if (!tg?.initData) {
    notice("Onlayn o‘ynash uchun SaidChess’ni Telegram orqali oching");
    return;
  }
  stopEngine();
  const oldPage = page;
  launching = true;
  mode = "online";
  resetBoard();
  show("game");
  const data = await mutate(action, body);
  launching = false;
  if (!data) {
    if ((state?.game && !state.game.result) || state?.waiting) {
      apply(state, true);
      return;
    }
    mode = "local";
    show(oldPage);
    return;
  }
  apply(data, true);
  if (data.game?.b && !data.game.result)
    showOverlay(
      data.game.names.w + " · " + data.game.names.b,
      data.game.minutes + "+" + data.game.increment,
    );
  if (action === "invite" && data.inviteCode)
    shareInvite(data.inviteCode, Boolean(body?.target));
}

async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "SaidChess", text });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      notice("Nusxalandi");
      return;
    } catch {}
  }
  await prompt("Ulashish", text, [], text);
}

async function shareInvite(code, targeted) {
  const result = await prompt(
    "Taklif kodi",
    code + (targeted ? " · Do‘stingizga bildirishnoma yuborildi." : ""),
    [["Nusxalash yoki ulashish", "share"]],
  );
  if (result === "share")
    await shareText("SaidChess partiyasiga qo‘shiling. Taklif kodi: " + code);
}

$("resume").onclick = () => {
  stopEngine();
  mode = "online";
  resetBoard();
  show("game");
  apply(state, true);
  if (state?.game?.code && !state.game.b)
    shareInvite(state.game.code, Boolean(state.game.target));
  refresh();
};
for (const [id, action] of [
  ["online", "queue"],
  ["invite", "invite"],
]) {
  $(id).onclick = () => {
    try {
      launch(action, readConfig());
    } catch (error) {
      notice(error.message);
    }
  };
}
$("join").onclick = async () => {
  const code = await prompt(
    "Taklif kodi",
    "Do‘stingiz yuborgan 6 xonali kodni kiriting.",
    [["Qo‘shilish", "input"]],
    "",
  );
  if (!code) return;
  if (!/^\d{6}$/.test(code)) {
    notice("6 xonali kodni kiriting");
    return;
  }
  launch("join", { id: code });
};
$("cancel").onclick = async () => {
  const data = await mutate("cancel");
  if (!data) return;
  if (data.game?.b && !data.game.result) return;
  mode = "local";
  show("play");
};
$("create").onclick = async () => {
  const name = await prompt(
    "Turnir yaratish",
    "2–8 o‘yinchi · 5+2 · barcha raqiblar bilan bittadan partiya",
    [["Yaratish", "input"]],
    "SaidChess Cup",
  );
  if (name) mutate("createTournament", { name });
};
$("friendSearch").onsubmit = async (event) => {
  event.preventDefault();
  const data = await mutate("findPlayer", { query: $("friendQuery").value });
  if (!data) return;
  $("friendResults").replaceChildren(
    ...(data.players.length
      ? data.players.map((person) =>
          row(
            signedUser(person),
            (person.online ? "Onlayn" : "Oflayn") + " · " + person.elo,
            [
              makeButton("Profil", () => showProfile(person)),
              makeButton("Do‘stlik so‘rovi", () =>
                mutate("friendRequest", { id: person.id }, "So‘rov yuborildi"),
              ),
            ],
          ),
        )
      : ["O‘yinchi topilmadi"]),
  );
};

function gameAction(action, body, success) {
  const game = onlineGame();
  if (game) return mutate(action, { ...body, id: game.id }, success);
}

$("gameMenuButton").onclick = () => {
  $("actionMenu").showModal();
};
$("flip").onclick = () => {
  flipped = !flipped;
  renderGame();
  $("actionMenu").close();
};
$("draw").onclick = () => {
  $("actionMenu").close();
  gameAction("drawOffer", {}, "Durang taklifi yuborildi");
};
$("abort").onclick = async () => {
  $("actionMenu").close();
  if (
    await prompt(
      "Partiyani bekor qilish",
      "Natija reytingga ta’sir qilmaydi.",
      [["Tasdiqlash", true]],
    )
  )
    gameAction("abort");
};
$("resign").onclick = async () => {
  $("actionMenu").close();
  if (
    !(await prompt("Taslim bo‘lish", "Partiya mag‘lubiyat bilan yakunlanadi.", [
      ["Tasdiqlash", true],
    ]))
  )
    return;
  if (mode === "online") gameAction("resign");
  else if (!localResult) {
    localClock = currentClock();
    localResult = mode === "computer" ? computerColor : opposite(chess.turn());
    localReason = "resign";
    stopEngine();
    playSound("end");
    renderGame();
  }
};
$("shareGame").onclick = async () => {
  $("actionMenu").close();
  const game = onlineGame();
  const snapshot = new Chess();
  if (game) {
    snapshot.setHeader("Event", "SaidChess");
    snapshot.setHeader("White", game.names.w.replace(/["\r\n]/g, ""));
    snapshot.setHeader("Black", game.names.b.replace(/["\r\n]/g, ""));
    snapshot.setHeader(
      "Result",
      { w: "1-0", b: "0-1", draw: "1/2-1/2" }[game.result] ?? "*",
    );
    for (const move of game.moves) snapshot.move(move);
  }
  await shareText(game ? snapshot.pgn() : chess.pgn());
};
$("report").onclick = async () => {
  $("actionMenu").close();
  const reason = await prompt(
    "Halollik bo‘yicha xabar",
    "Turnirdagi holatni qisqacha yozing.",
    [["Yuborish", "input"]],
    "",
  );
  if (reason) gameAction("report", { reason }, "Xabar moderatorga yuborildi");
};
$("rematch").onclick = () => {
  if (mode === "online") gameAction("rematch", {}, "Revansh amali yuborildi");
  else startLocal(mode, config);
};

function renderChat() {
  if (!$("chatDialog").open) return;
  const game = onlineGame();
  const messages = game?.chat ?? [];
  const signature = JSON.stringify([game?.id, messages]);
  if (signature === chatSignature) return;
  chatSignature = signature;
  const log = $("chatLog");
  log.replaceChildren(
    ...(messages.length
      ? messages.map((message) => {
          const entry = document.createElement("p");
          entry.className = message.by === currentUser() ? "mine" : "";
          entry.textContent =
            (message.by === currentUser()
              ? "Siz"
              : game.names[message.by === game.w ? "w" : "b"]) +
            ": " +
            message.message;
          return entry;
        })
      : ["Hozircha xabar yo‘q"]),
  );
  log.scrollTop = log.scrollHeight;
}
$("gameChat").onclick = () => {
  $("chatDialog").showModal();
  renderChat();
};
$("chatForm").onsubmit = async (event) => {
  event.preventDefault();
  const field = $("chatMessage");
  if (!field.value.trim()) return;
  if (
    await gameAction("chat", {
      message: field.value.trim(),
      key: crypto.randomUUID(),
    })
  ) {
    field.value = "";
    field.focus();
  }
};

async function refresh() {
  if (!tg?.initData || polling || netBusy || busy || document.hidden) return;
  const generation = networkGeneration;
  liveDirty = false;
  lastPoll = performance.now();
  polling = true;
  try {
    const fresh = await api("state");
    if (generation === networkGeneration && !netBusy && !busy) {
      apply(fresh);
      const player = new URLSearchParams(location.search).get("player");
      if (player && /^\d{1,18}$/.test(player)) {
        const url = new URL(location.href);
        url.searchParams.delete("player");
        history.replaceState(null, "", url);
        showProfile({ id: player });
      }
    }
  } catch (error) {
    if (page === "game" && mode === "online")
      notice(
        error.name === "TimeoutError"
          ? "Ulanish qayta tekshirilmoqda…"
          : error.message,
      );
  } finally {
    polling = false;
    if (liveDirty) queueMicrotask(refresh);
  }
}

setInterval(() => {
  if (page === "game") renderClocks();
}, 200);
function connectLive() {
  if (
    !tg?.initData ||
    document.hidden ||
    liveSocket ||
    Date.now() < liveRetryAt
  )
    return;
  try {
    const url = new URL("/live", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const encoded = btoa(tg.initData)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const socket = new WebSocket(url, ["saidchess", "init." + encoded]);
    liveSocket = socket;
    const timeout = setTimeout(() => {
      if (socket.readyState === WebSocket.CONNECTING) socket.close();
    }, 8000);
    socket.onopen = () => {
      clearTimeout(timeout);
      liveDirty = true;
      refresh();
    };
    socket.onmessage = () => {
      liveDirty = true;
      refresh();
    };
    socket.onerror = () => socket.close();
    socket.onclose = () => {
      clearTimeout(timeout);
      if (liveSocket === socket) liveSocket = null;
      liveRetryAt = Date.now() + 8000;
    };
  } catch {
    liveRetryAt = Date.now() + 8000;
  }
}

setInterval(() => {
  connectLive();
  const fast =
    liveSocket?.readyState !== WebSocket.OPEN &&
    (state?.waiting || (mode === "online" && page === "game"));
  if (performance.now() - lastPoll >= (fast ? 1000 : 12_000)) refresh();
}, 850);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    connectLive();
    refresh();
  }
});
window.addEventListener("online", () => {
  connectLive();
  refresh();
});

const intro = $("intro");
if (
  matchMedia("(prefers-reduced-motion: reduce)").matches ||
  sessionStorage.getItem("scIntro")
)
  intro.remove();
else {
  sessionStorage.setItem("scIntro", "1");
  setTimeout(() => intro.remove(), 1250);
}
renderCourses();
show("home");
connectLive();
refresh();
