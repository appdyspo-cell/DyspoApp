const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const MOVE_TOLERANCE = 8;
const LONG_PRESS_MS = 550;

interface Point { x: number; y: number; }

/**
 * Zoom d'une photo centrée dans `stage` : pincement à deux doigts, déplacement à un doigt
 * une fois zoomée, double toucher pour zoomer / dézoomer (molette sur ordinateur),
 * appui long sur la photo.
 * Renvoie la fonction qui retire les écouteurs.
 */
export function enablePhotoZoom(
  stage: HTMLElement,
  photo: HTMLElement,
  onTapOutside: () => void,
  onLongPress: () => void
): () => void {
  const pointers = new Map<number, Point>();
  let scale = 1;
  let pos: Point = { x: 0, y: 0 };
  let start = { scale: 1, pos, mid: { x: 0, y: 0 }, dist: 0 };
  let gesture = { moved: false, onPhoto: false };
  let lastTap = 0;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;

  /** Milieu des doigts, par rapport au centre de l'écran */
  const midpoint = (): Point => {
    const pts = [...pointers.values()];
    const box = stage.getBoundingClientRect();
    return {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length - box.left - box.width / 2,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length - box.top - box.height / 2,
    };
  };
  const distance = (): number => {
    const [a, b] = [...pointers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const apply = (animated = false) => {
    photo.style.transition = animated ? 'transform 0.25s ease-out' : 'none';
    photo.style.transform = `translate(${pos.x}px, ${pos.y}px) scale(${scale})`;
  };
  const begin = () => {
    start = { scale, pos: { ...pos }, mid: midpoint(), dist: distance() };
  };
  /** Change l'échelle en gardant sous `to` le point de la photo qui était sous `from` */
  const zoomAround = (newScale: number, from: Point, to: Point, basePos: Point, baseScale: number) => {
    scale = newScale;
    pos = {
      x: to.x - (from.x - basePos.x) * (scale / baseScale),
      y: to.y - (from.y - basePos.y) * (scale / baseScale),
    };
  };
  /** Ramène la photo dans l'écran */
  const settle = () => {
    if (scale < 1.05) {
      scale = 1;
      pos = { x: 0, y: 0 };
    } else {
      const maxX = Math.max(0, (photo.offsetWidth * scale - stage.clientWidth) / 2);
      const maxY = Math.max(0, (photo.offsetHeight * scale - stage.clientHeight) / 2);
      pos = {
        x: Math.min(maxX, Math.max(-maxX, pos.x)),
        y: Math.min(maxY, Math.max(-maxY, pos.y)),
      };
    }
    apply(true);
  };

  const onDown = (e: PointerEvent) => {
    if (pointers.size >= 2 || e.button !== 0) return; // clic droit : menu du navigateur
    clearTimeout(pressTimer);
    if (pointers.size === 0) gesture = { moved: false, onPhoto: e.target === photo };
    else gesture.moved = true; // deux doigts : ce n'est plus un simple toucher
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    begin();
    if (pointers.size === 1 && gesture.onPhoto) {
      pressTimer = setTimeout(() => {
        if (gesture.moved) return;
        // Le menu qui s'ouvre peut avaler la fin du toucher : on repart de zéro
        pointers.clear();
        onLongPress();
      }, LONG_PRESS_MS);
    }
  };

  const onMove = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const mid = midpoint();
    if (Math.hypot(mid.x - start.mid.x, mid.y - start.mid.y) > MOVE_TOLERANCE) {
      gesture.moved = true;
      clearTimeout(pressTimer);
    }
    if (pointers.size === 2 && start.dist > 0) {
      const target = Math.min(MAX_SCALE, Math.max(0.7, start.scale * (distance() / start.dist)));
      zoomAround(target, start.mid, mid, start.pos, start.scale);
      apply();
    } else if (scale > 1) {
      pos = { x: start.pos.x + mid.x - start.mid.x, y: start.pos.y + mid.y - start.mid.y };
      apply();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    clearTimeout(pressTimer);
    const point = midpoint();
    pointers.delete(e.pointerId);
    if (pointers.size > 0) {
      begin(); // le doigt restant continue en déplacement
      return;
    }
    if (gesture.moved || e.type === 'pointercancel') {
      settle();
      return;
    }
    if (!gesture.onPhoto) {
      if (scale === 1) onTapOutside();
      return;
    }
    const now = Date.now();
    if (now - lastTap < DOUBLE_TAP_MS) {
      lastTap = 0;
      if (scale > 1) scale = 1;
      else zoomAround(DOUBLE_TAP_SCALE, point, point, pos, scale);
      settle();
    } else {
      lastTap = now;
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const box = stage.getBoundingClientRect();
    const at = { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
    const target = Math.min(MAX_SCALE, Math.max(1, scale * Math.exp(-e.deltaY * 0.01)));
    zoomAround(target, at, at, pos, scale);
    settle();
  };

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    clearTimeout(pressTimer);
    stage.removeEventListener('pointerdown', onDown);
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerup', onUp);
    stage.removeEventListener('pointercancel', onUp);
    stage.removeEventListener('wheel', onWheel);
  };
}
