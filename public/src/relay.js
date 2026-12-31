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

function enter(next, credential) {
  token = credential;
  remember(roomKey(next.code), token);
  const url = new URL("/", location.origin);
  url.searchParams.set("game", next.code);
  history.replaceState(null, "", url);
  byId("home").hidden = true;
  byId("room").hidden = false;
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
  try {
    await navigator.clipboard.writeText(location.href);
    notice.textContent = "Invite link copied.";
  } catch {
    window.prompt("Copy the room link", location.href);
  }
};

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

function update(next) {
  state = next;
  byId("room-code").textContent = `Room ${state.code}`;
  byId("room-title").textContent = {
    lobby: "The lobby",
    writing: "Opening sentences",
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
    element("p", "Share the invite link or room code. A relay needs 2–8 players."),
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
    const tools = { pencil: button("Pen"), eraser: button("Eraser"), undo: button("Undo"), clear: button("Clear") };
    const toolbar = element("div", "", "toolbar");
    toolbar.append(...Object.values(tools));
    const limit = element("p", "");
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
