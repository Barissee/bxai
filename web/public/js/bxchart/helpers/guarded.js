// bxai-Chart (bxai.one)
const MARK = 10.0625; // unbenutzter Wert von miterLimit: erkennt den Zustand vor dem Aufruf wieder
const reported = new Set();

/** Fehler einer Zeichnung melden, denselben nur einmal. */
export function reportDrawingError(e) {
  const key = String(e?.stack || e);
  if (!reported.has(key) && reported.size < 50) {
    reported.add(key);
    console.error('[Zeichnungen]', e);
  }
}

/**
 * draw() ausführen und den Zeichenstift danach sicher in den Zustand davor bringen – auch wenn draw() mit einem
 * Fehler abbricht oder ein restore() vergisst. So reißt eine fehlerhafte Zeichnung weder die anderen noch den
 * Chart mit.
 */
export function guarded(ctx, draw) {
  const before = ctx.miterLimit;
  ctx.miterLimit = MARK;
  ctx.save();
  ctx.miterLimit = before;
  try {
    draw();
  } catch (e) {
    reportDrawingError(e);
  } finally {
    for (let i = 0; i < 64 && ctx.miterLimit !== MARK; i++) {
      ctx.restore();
    }
    ctx.miterLimit = before;
  }
}
