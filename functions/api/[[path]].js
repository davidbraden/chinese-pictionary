const CODE = /^[A-F0-9]{8}$/;

export async function onRequest({ request, env, params }) {
  const [collection, code, action, ...rest] = params.path ?? [];
  if (collection !== "games" || rest.length) {
    return Response.json({ error: "Unknown endpoint." }, { status: 404 });
  }

  if (!code && request.method === "POST") {
    for (let attempt = 0; attempt < 3; attempt++) {
      const bytes = crypto.getRandomValues(new Uint8Array(4));
      const candidate = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
      const response = await forward(env.GAMES, candidate, "create", request.clone());
      if (response.status !== 409) return response;
    }
    return Response.json({ error: "Could not allocate a room code. Try again." }, { status: 503 });
  }

  if (CODE.test(code ?? "") && (
    (!action && request.method === "GET") ||
    (["join", "start", "submit"].includes(action) && request.method === "POST")
  )) {
    return forward(env.GAMES, code, action ?? "state", request);
  }

  return Response.json({ error: "Unknown endpoint." }, { status: 404 });
}

function forward(namespace, code, action, request) {
  const room = namespace.get(namespace.idFromName(code));
  return room.fetch(new Request(`https://game.internal/${code}/${action}`, request));
}
