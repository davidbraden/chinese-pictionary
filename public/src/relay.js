import { drawingCanvas, drawingPad } from "./canvas.js";

const byId = id => document.getElementById(id);
const form = byId("join-form");
const nameInput = byId("name");
const codeInput = byId("code");
const activity = byId("activity");
const notice = byId("notice");
const codePattern = /^[A-F0-9]{8}$/;
const nameKey = "pictionary.name";
let state;
let token;
let busy = false;
let revision = 0;
let renderedActivity;
let renderedPlayers;

function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The current page can still play when browser storage is unavailable.
  }
}

const roomKey = code => `pictionary.room.${code}`;
const inviteCode = (new URLSearchParams(location.search).get("game") ?? "").toUpperCase();
nameInput.value = load(nameKey) ?? "";
if (codePattern.test(inviteCode)) codeInput.value = inviteCode;

async function request(code, action, credential, body) {
  const headers = { Authorization: `Bearer ${credential}` };
  const options = { method: action ? "POST" : "GET", headers, cache: "no-store" };
  if (body) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const path = code ? `/${code}${action ? `/${action}` : ""}` : "";
  const response = await fetch(`/api/games${path}`, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "The room service is unavailable. Try again.");
  return result;
}

function roomUrl(code) {
  const url = new URL("/", location.origin);
  url.searchParams.set("game", code);
  return url.href;
}

function enter(next, credential) {
  token = credential;
  remember(roomKey(next.code), token);
  history.replaceState(null, "", roomUrl(next.code));
  byId("home").hidden = true;
  byId("room").hidden = false;
  byId("room-tools").hidden = false;
  update(next);
  if (next.phase !== "reveal") setTimeout(poll, 1500);
}

async function poll() {
  if (state.phase === "reveal") return;
  if (!busy && !document.hidden) {
    const before = revision;
    try {
      const next = await request(state.code, null, token);
      if (before === revision && !busy) update(next);
    } catch {
      // A later poll can recover without clearing a drawing in progress.
    }
  }
  if (state.phase !== "reveal") setTimeout(poll, 1500);
}

async function act(action, body, button) {
  if (busy) return;
  busy = true;
  revision++;
  notice.textContent = "";
  button.disabled = true;
  try {
    update(await request(state.code, action, token, body));
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    busy = false;
    if (button.isConnected) button.disabled = false;
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;

  const action = event.submitter?.value ?? "join";
  const name = nameInput.value.trim();
  const code = codeInput.value.trim().toUpperCase();
  if (!name) {
    notice.textContent = "Enter your name.";
    nameInput.focus();
    return;
  }
  if (action === "join" && !codePattern.test(code)) {
    notice.textContent = "Enter the eight-character room code.";
    codeInput.focus();
    return;
  }

  busy = true;
  notice.textContent = "";
  const buttons = [...form.querySelectorAll("button")];
  buttons.forEach(button => { button.disabled = true; });
  try {
    const credential = (action === "join" && load(roomKey(code))) || crypto.randomUUID();
    const next = await request(action === "join" ? code : null, action, credential, { name });
    remember(nameKey, name);
    enter(next, credential);
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    busy = false;
  }
};

byId("invite").onclick = async () => {
  const url = roomUrl(state.code);
  try {
    await navigator.clipboard.writeText(url);
    byId("invite-feedback").textContent = "Invite link copied.";
  } catch {
    window.prompt("Copy the room link", url);
  }
};
const qrButton = byId("show-qr");
const qrPanel = byId("invite-qr");
const qrCanvas = qrPanel.querySelector("canvas");
let qrUrl;
qrButton.onclick = async () => {
  if (!qrPanel.hidden) {
    qrPanel.hidden = true;
    qrButton.textContent = "Show QR code";
    qrButton.setAttribute("aria-expanded", "false");
    return;
  }

  const url = roomUrl(state.code);
  qrButton.disabled = true;
  const feedback = byId("invite-feedback");
  feedback.textContent = "";
  try {
    if (url !== qrUrl) {
      const { default: QrCreator } = await import("../vendor/qr-creator/qr-creator.js");
      QrCreator.render({ text: url, size: qrCanvas.width, radius: 0, quiet: 4, fill: "#000", background: "#fff" }, qrCanvas);
      qrUrl = url;
    }
    qrPanel.hidden = false;
    qrButton.textContent = "Hide QR code";
    qrButton.setAttribute("aria-expanded", "true");
  } catch {
    feedback.textContent = "Could not show the QR code. You can still copy the invite link.";
  } finally {
    qrButton.disabled = false;
  }
};
byId("room-menu").addEventListener("toggle", event => {
  if (event.newState === "closed") byId("invite-feedback").textContent = "";
});

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(label, className, type = "button") {
  const node = element("button", label, className);
  node.type = type;
  return node;
}

const toolIcons = {
  pen: "M4 20l4.5-1L20 7.5 16.5 4 5 15.5 4 20zM14.5 6l3.5 3.5",
  brush: "M12 15l7-8a2 2 0 0 0-3-3l-8 7m4 4a3 3 0 1 0-6-1c0 2-1 3-3 4 5 2 9 0 9-3z",
  eraser: "M8 20l-5-5a2 2 0 0 1 0-3L13 2l8 8a2 2 0 0 1 0 3l-7 7H8zm-2-11 9 9m-1 2h8",
  undo: "M4 10h10a5 5 0 0 1 0 10h-3M9 5l-5 5 5 5",
  clear: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5",
};

function iconButton(name, label) {
  const control = button("", "tool-button");
  control.setAttribute("aria-label", label);
  control.title = label;
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", toolIcons[name]);
  icon.append(path);
  control.append(icon);
  return control;
}

function drawingToolbar() {
  const toolbar = element("div", "", "toolbar");
  const tools = {
    pen: iconButton("pen", "Pen (fine)"),
    brush: iconButton("brush", "Brush (thick)"),
    eraser: iconButton("eraser", "Eraser"),
    undo: iconButton("undo", "Undo stroke"),
    clear: iconButton("clear", "Clear drawing"),
  };
  const buttons = element("div", "", "tool-group");
  buttons.setAttribute("role", "group");
  buttons.setAttribute("aria-label", "Drawing tools");
  buttons.append(...Object.values(tools));

  const colors = element("div", "", "tool-group");
  colors.setAttribute("role", "group");
  colors.setAttribute("aria-label", "Stroke colour");
  tools.palette = [
    ["Charcoal", "#26372e"], ["Red", "#c23732"], ["Orange", "#c55a25"],
    ["Yellow", "#deab17"], ["Green", "#28704b"], ["Blue", "#315ec2"],
    ["Purple", "#834497"],
  ].map(([label, color]) => {
    const swatch = button("", "swatch");
    swatch.setAttribute("aria-label", label);
    swatch.title = label;
    swatch.style.setProperty("--swatch", color);
    colors.append(swatch);
    return { button: swatch, color };
  });
  toolbar.append(buttons, colors);
  return { toolbar, tools };
}

function update(next) {
  state = next;
  byId("room-code").textContent = `Room ${state.code}`;
  byId("room-title").textContent = {
    lobby: "The lobby",
    writing: "Write",
    playing: `Turn ${state.round + 1} of ${state.players.length}`,
    reveal: "The reveal",
  }[state.phase];

  const playersKey = JSON.stringify([state.phase, state.players]);
  if (playersKey !== renderedPlayers) {
    renderedPlayers = playersKey;
    const list = element("ul", "");
    state.players.forEach(({ name, submitted }, index) => {
      const suffix = index === state.seat ? " (you)" : "";
      const status = submitted ? " · Ready" : "";
      list.append(element("li", name + suffix + status));
    });
    byId("roster").replaceChildren(element("h2", "Players"), list);
  }

  const key = JSON.stringify([state.phase, state.round, state.task, state.phase === "lobby" && state.players.length]);
  if (key === renderedActivity) return;
  renderedActivity = key;
  activity.classList.toggle("drawing-turn", state.task === "draw" || state.task === "guess");
  activity.replaceChildren();

  if (state.phase === "lobby") renderLobby();
  else if (state.phase === "reveal") renderReveal();
  else if (!state.task) {
    activity.append(element("h2", "Your entry is in"), element("p", "Waiting for the other players."));
  } else renderTurn();
}

function renderLobby() {
  activity.append(
    element("h2", "Invite your friends"),
    element("p", "Share the link or room code from the room menu. Invite 2–8 players including yourself."),
  );
  if (state.seat === 0) {
    const start = button("Start game", "primary");
    start.disabled = state.players.length < 2;
    start.onclick = () => act("start", undefined, start);
    activity.append(start);
  } else activity.append(element("p", "The host will start the game."));
}

function renderTurn() {
  const { previous, round, task } = state;
  const form = element("form", "");
  const submit = button({
    write: "Pass sentence",
    draw: "Pass drawing",
    guess: "Pass guess",
  }[task], "primary", "submit");
  let entry;
  submit.disabled = true;

  if (task === "draw") {
    activity.append(element("h2", "Draw this sentence"), element("p", previous.text, "prompt"));
    const { toolbar, tools } = drawingToolbar();
    const limit = element("p", "");
    limit.className = "drawing-limit";
    limit.setAttribute("role", "status");
    const pad = drawingPad(tools, () => {
      submit.disabled = busy || !pad.canSubmit();
      limit.textContent = pad.atLimit() ? "Drawing limit reached. Undo a stroke or pass your drawing." : "";
    });
    form.append(toolbar, pad.canvas, limit);
    entry = () => ({ strokes: pad.strokes });
  } else {
    const writing = task === "write";
    if (writing) {
      activity.append(
        element("h2", "Write a sentence"),
        element("p", "Someone else will draw it once everyone has submitted."),
      );
    } else {
      activity.append(element("h2", "Guess the drawing"), drawingCanvas(previous.strokes).canvas);
    }
    const label = element("label", writing ? "Your sentence" : "Your guess");
    label.htmlFor = "entry-text";
    const input = element("input", "");
    input.id = "entry-text";
    input.maxLength = 160;
    input.required = true;
    input.oninput = () => { submit.disabled = busy || !input.value.trim(); };
    form.append(label, input);
    entry = () => ({ text: input.value });
  }
  form.append(submit);
  form.onsubmit = event => {
    event.preventDefault();
    act("submit", { round, ...entry() }, submit);
  };
  activity.append(form);
}

function renderReveal() {
  activity.append(element("h2", "How the sentences changed"));
  for (const chain of state.chains) {
    const section = element("section", "", "chain");
    section.append(element("h3", `${chain.name}’s chain`), element("p", chain.prompt, "prompt"));
    const list = element("ol", "");
    for (const entry of chain.entries) {
      const item = element("li", "");
      item.append(element("h4", entry.name));
      item.append(entry.type === "drawing" ? drawingCanvas(entry.strokes).canvas : element("p", entry.text));
      list.append(item);
    }
    section.append(list);
    activity.append(section);
  }
}

async function reconnect() {
  const savedToken = codePattern.test(inviteCode) && load(roomKey(inviteCode));
  if (!savedToken) return;
  busy = true;
  try {
    enter(await request(inviteCode, null, savedToken), savedToken);
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    busy = false;
  }
}

reconnect();
