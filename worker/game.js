const TOKEN = /^[a-f0-9-]{36}$/i;
const MAX_PLAYERS = 8;
const MAX_BODY = 150_000;

class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function handleGame(storage, request) {
  const [, code, action] = new URL(request.url).pathname.split("/");
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  const headers = { "Cache-Control": "no-store" };

  try {
    if (!TOKEN.test(token ?? "")) throw new GameError(401, "Join the room to continue.");
    const body = ["create", "join", "submit"].includes(action) ? await readBody(request) : {};
    const state = await storage.transaction(async txn => {
      const room = await txn.get("room");

      if (action === "create") {
        if (room) throw new GameError(409, "Room code already in use.");
        const initialRoom = { phase: "lobby", players: [newPlayer(token, body)], round: 0 };
        await txn.put("room", initialRoom);
        return view(txn, code, initialRoom, 0);
      }

      if (!room) throw new GameError(404, "Room not found. Check the room code.");
      let seat = room.players.findIndex(player => player.token === token);

      if (action === "join" && seat === -1) {
        if (room.phase !== "lobby") throw new GameError(409, "This room has already started.");
        if (room.players.length >= MAX_PLAYERS) throw new GameError(409, "This room is full.");
        seat = room.players.push(newPlayer(token, body)) - 1;
        await txn.put("room", room);
      }

      if (seat === -1) throw new GameError(403, "Join the room to continue.");
      if (action === "start") await start(txn, room, seat);
      if (action === "submit") await submit(txn, room, seat, body);
      return view(txn, code, room, seat);
    });

    return Response.json(state, { headers });
  } catch (error) {
    if (!(error instanceof GameError)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers });
  }
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new GameError(400, "Missing request data.");
  const decoder = new TextDecoder();
  let size = 0;
  let json = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new GameError(413, "That entry is too large.");
    }
    json += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(json + decoder.decode());
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Report malformed JSON and unsupported JSON values the same way.
  }
  throw new GameError(400, "Invalid request data.");
}

function newPlayer(token, body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 30) throw new GameError(400, "Enter a name of 1–30 characters.");
  return { token, name };
}

async function start(txn, room, seat) {
  if (seat !== 0) throw new GameError(403, "Only the host can start the game.");
  if (room.phase !== "lobby") return;
  if (room.players.length < 2) throw new GameError(409, "Invite at least one more player.");

  room.phase = "writing";
  room.round = -1;
  room.playerSentences = true;
  room.submitted = [];
  await txn.put("room", room);
}

function chainFor(seat, room) {
  const count = room.players.length;
  const passes = room.round + Number(room.playerSentences ?? false);
  return (seat - passes + count) % count;
}

function entryKey(chain, round) {
  return `entry:${chain}:${round}`;
}

function taskFor(round) {
  if (round === -1) return "write";
  return round % 2 === 0 ? "draw" : "guess";
}

async function submit(txn, room, seat, body) {
  if (room.phase === "lobby") throw new GameError(409, "The game has not started yet.");
  const firstRound = room.playerSentences ? -1 : 0;
  if (Number.isInteger(body.round) && body.round >= firstRound &&
      (body.round < room.round || (body.round === room.round && room.submitted.includes(seat)))) return;
  if (room.phase === "reveal" || body.round !== room.round) {
    throw new GameError(409, "This turn is no longer available.");
  }

  const entry = validateEntry(taskFor(room.round), body);
  const chain = chainFor(seat, room);
  await txn.put(entryKey(chain, room.round), entry);
  room.submitted.push(seat);
  if (room.submitted.length === room.players.length) {
    room.round++;
    room.submitted = [];
    if (room.round === 0) room.phase = "playing";
    else if (room.round === room.players.length) room.phase = "reveal";
  }
  await txn.put("room", room);
}

function validateEntry(task, body) {
  if (task !== "draw") {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 160) {
      const label = task === "write" ? "sentence" : "guess";
      throw new GameError(400, `Enter a ${label} of 1–160 characters.`);
    }
    return { type: "text", text };
  }

  const { strokes } = body;
  if (!Array.isArray(strokes) || !strokes.length || strokes.length > 250) {
    throw new GameError(400, "Draw something using up to 250 strokes.");
  }
  let pointCount = 0;
  const valid = strokes.every(stroke => {
    if (!stroke || typeof stroke.erase !== "boolean" || !Array.isArray(stroke.points)) return false;
    const { color, width } = stroke;
    if (color !== undefined && (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))) return false;
    if (width !== undefined && width !== 4 && width !== 12) return false;
    pointCount += stroke.points.length;
    return stroke.points.length > 0 && pointCount <= 6000 && stroke.points.every(point =>
      Array.isArray(point) && point.length === 2 &&
      Number.isInteger(point[0]) && point[0] >= 0 && point[0] <= 800 &&
      Number.isInteger(point[1]) && point[1] >= 0 && point[1] <= 600
    );
  });
  if (!valid) throw new GameError(400, "The drawing has invalid strokes or too many points.");
  return { type: "drawing", strokes: strokes.map(({ erase, points, color, width }) => ({ erase, points, color, width })) };
}

async function view(txn, code, room, seat) {
  const { phase, round, players } = room;
  const result = {
    code, phase, round, seat,
    players: players.map(({ name }, index) => ({
      name, submitted: room.submitted?.includes(index) ?? false,
    })),
  };
  if (phase === "writing" && !room.submitted.includes(seat)) {
    result.task = "write";
  }
  if (phase === "playing" && !room.submitted.includes(seat)) {
    const chain = chainFor(seat, room);
    result.task = taskFor(round);
    result.previous = round === 0 && !room.playerSentences
      ? { type: "text", text: (await txn.get("seeds"))[chain] }
      : await txn.get(entryKey(chain, round - 1));
  }
  if (phase === "reveal") {
    const entries = await txn.list({ prefix: "entry:" });
    // Rooms that started before the writing phase still use their original prompts.
    const seeds = room.playerSentences ? null : await txn.get("seeds");
    const firstPass = room.playerSentences ? 1 : 0;
    result.chains = players.map(({ name }, chain) => ({
      name,
      prompt: room.playerSentences ? entries.get(entryKey(chain, -1)).text : seeds[chain],
      entries: players.map((_, turn) => ({
        ...entries.get(entryKey(chain, turn)),
        name: players[(chain + turn + firstPass) % players.length].name,
      })),
    }));
  }
  return result;
}
