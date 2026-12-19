/**
 * Phone layout: the panel is a bottom sheet with three heights (peek, half,
 * full). A tap on the handle toggles peek and half; a drag snaps to the
 * nearest height. On wide screens the panel is a side column and this does
 * nothing.
 */
export type SheetState = 'peek' | 'half' | 'full';

const PHONE = '(max-width: 767px)';

export class Sheet {
  readonly phone = matchMedia(PHONE);
  private listeners = new Set<(state: SheetState) => void>();

  constructor(private panel: HTMLElement, private handle: HTMLButtonElement) {
    this.handle.addEventListener('pointerdown', (e) => this.drag(e));
    this.handle.addEventListener('click', (e) => {
      // Keyboard activation (pointer taps are handled in drag()).
      if (e.detail === 0) this.set(this.state === 'peek' ? 'half' : 'peek');
    });
    this.sync();
  }

  get state(): SheetState {
    return (this.panel.dataset.sheet as SheetState) ?? 'peek';
  }

  set(state: SheetState): void {
    this.panel.style.removeProperty('height');
    this.panel.dataset.sheet = state;
    this.sync();
    for (const fn of this.listeners) fn(state);
  }

  /** Raise the sheet to at least this height (never lowers it). */
  atLeast(state: SheetState): void {
    const order: SheetState[] = ['peek', 'half', 'full'];
    if (order.indexOf(this.state) < order.indexOf(state)) this.set(state);
  }

  onChange(fn: (state: SheetState) => void): void {
    this.listeners.add(fn);
  }

  private sync(): void {
    this.handle.setAttribute('aria-expanded', String(this.state !== 'peek'));
  }

  private heights(): Record<SheetState, number> {
    // The heights are percentages of the panel's container, so measure there.
    const style = getComputedStyle(this.panel);
    const container = this.panel.parentElement ?? document.body;
    const px = (name: string) => {
      const probe = document.createElement('div');
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      probe.style.height = style.getPropertyValue(name);
      container.append(probe);
      const h = probe.getBoundingClientRect().height;
      probe.remove();
      return h;
    };
    return { peek: px('--sheet-peek'), half: px('--sheet-half'), full: px('--sheet-full') };
  }

  private drag(down: PointerEvent): void {
    if (!this.phone.matches || down.button !== 0) return;
    const startY = down.clientY;
    const startH = this.panel.getBoundingClientRect().height;
    const heights = this.heights();
    let moved = false;
    this.handle.setPointerCapture(down.pointerId);
    this.panel.dataset.dragging = '';

    const move = (e: PointerEvent) => {
      const dy = startY - e.clientY;
      if (Math.abs(dy) > 6) moved = true;
      if (!moved) return;
      const h = Math.min(heights.full, Math.max(heights.peek, startH + dy));
      this.panel.style.height = `${h}px`;
    };
    const up = (e: PointerEvent) => {
      this.handle.removeEventListener('pointermove', move);
      this.handle.removeEventListener('pointerup', up);
      this.handle.removeEventListener('pointercancel', up);
      delete this.panel.dataset.dragging;
      if (!moved) {
        this.set(this.state === 'peek' ? 'half' : 'peek');
        return;
      }
      const h = this.panel.getBoundingClientRect().height;
      const velocity = startY - e.clientY;
      let best: SheetState = 'peek';
      for (const s of ['peek', 'half', 'full'] as SheetState[]) {
        if (Math.abs(heights[s] - h) < Math.abs(heights[best] - h)) best = s;
      }
      // A short flick still moves one step in its direction.
      if (best === this.state && Math.abs(velocity) > 40) {
        const order: SheetState[] = ['peek', 'half', 'full'];
        const i = order.indexOf(this.state) + (velocity > 0 ? 1 : -1);
        best = order[Math.min(2, Math.max(0, i))];
      }
      this.set(best);
    };
    this.handle.addEventListener('pointermove', move);
    this.handle.addEventListener('pointerup', up);
    this.handle.addEventListener('pointercancel', up);
  }
}
