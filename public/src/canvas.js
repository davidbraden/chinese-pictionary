export function drawingCanvas(strokes = []) {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 600;
  canvas.setAttribute("aria-label", "Drawing");
  const context = canvas.getContext("2d");

  function paint(stroke, from) {
    const { erase, points } = stroke;
    const [x, y] = points[from];
    const next = points[from + 1];
    context.strokeStyle = context.fillStyle = erase ? "#fff" : "#26372e";
    context.lineWidth = erase ? 22 : 4;
    context.lineCap = "round";
    context.beginPath();
    if (next) {
      context.moveTo(x, y);
      context.lineTo(...next);
      context.stroke();
    } else {
      context.arc(x, y, context.lineWidth / 2, 0, Math.PI * 2);
      context.fill();
    }
  }

  function redraw() {
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) {
      paint(stroke, 0);
      for (let index = 1; index < stroke.points.length - 1; index++) paint(stroke, index);
    }
  }

  redraw();
  return { canvas, paint, redraw };
}

export function drawingPad({ pencil, eraser, undo, clear }, onChange) {
  const strokes = [];
  const { canvas, paint, redraw } = drawingCanvas(strokes);
  canvas.className = "drawing";
  canvas.setAttribute("aria-label", "Draw your prompt here");
  let erase = false;
  let pointer = null;
  let active = null;
  let count = 0;

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return [
      Math.round(Math.max(0, Math.min(800, (event.clientX - rect.left) * 800 / rect.width))),
      Math.round(Math.max(0, Math.min(600, (event.clientY - rect.top) * 600 / rect.height))),
    ];
  }

  function setTool(value) {
    erase = value;
    pencil.setAttribute("aria-pressed", String(!value));
    eraser.setAttribute("aria-pressed", String(value));
  }

  pencil.onclick = () => setTool(false);
  eraser.onclick = () => setTool(true);
  setTool(false);

  undo.onclick = () => {
    if (active || !strokes.length) return;
    count -= strokes.pop().points.length;
    redraw();
    onChange();
  };
  clear.onclick = () => {
    if (active) return;
    strokes.length = count = 0;
    redraw();
    onChange();
  };

  canvas.onpointerdown = event => {
    if (event.button !== 0 || active || strokes.length >= 250 || count >= 6000) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    active = { erase, points: [point(event)] };
    strokes.push(active);
    count++;
    paint(active, 0);
    onChange();
  };
  canvas.onpointermove = event => {
    if (!active || event.pointerId !== pointer || count >= 6000) return;
    const next = point(event);
    const last = active.points.at(-1);
    if (next[0] === last[0] && next[1] === last[1]) return;
    active.points.push(next);
    count++;
    paint(active, active.points.length - 2);
    if (count === 6000) onChange();
  };
  const finish = event => {
    if (event.pointerId !== pointer) return;
    active = pointer = null;
    onChange();
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;

  return {
    canvas, strokes,
    canSubmit: () => !active && strokes.some(stroke => !stroke.erase),
    atLimit: () => count >= 6000 || strokes.length >= 250,
  };
}
