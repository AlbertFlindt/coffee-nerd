// Sliding a finger sideways across a dense chart chooses what is under it (a week, an hour), so a
// narrow column needs no exact tap; the chart's tip names what is chosen. Up and down still scroll the
// page. Taps stay with the chart's own buttons, which keyboards and screen readers use too.
import type { Action } from 'svelte/action';

/** Called with the pointer's place inside the chart, in px from its top left corner. */
export type Pick = (x: number, y: number) => void;

export const slideToPick: Action<HTMLElement, Pick> = (node, pick) => {
  let current = pick;
  let pressed = false;
  let startX = 0;
  const place = (event: PointerEvent) => {
    const box = node.getBoundingClientRect();
    current(event.clientX - box.left, event.clientY - box.top);
  };
  const down = (event: PointerEvent) => {
    pressed = true;
    startX = event.clientX;
  };
  // A slide, not a tap: only once the finger has moved a few pixels sideways.
  const move = (event: PointerEvent) => {
    if (pressed && Math.abs(event.clientX - startX) > 6) place(event);
  };
  const up = () => (pressed = false);
  node.style.touchAction = 'pan-y';
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
    node.addEventListener(type, up);
  return {
    update: (next) => (current = next),
    destroy() {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
        node.removeEventListener(type, up);
    }
  };
};
