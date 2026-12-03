import { Directive, ElementRef, afterNextRender, inject, model, signal } from '@angular/core';

interface ToolbarPosition {
  x: number;
  y: number;
}

const handleSelector = '[data-anv-move-handle]';
const arrowOffsets = new Map([
  ['ArrowLeft', { x: -16, y: 0 }],
  ['ArrowRight', { x: 16, y: 0 }],
  ['ArrowUp', { x: 0, y: -16 }],
  ['ArrowDown', { x: 0, y: 16 }],
]);

@Directive({
  selector: '[anvToolbarDrag]',
  host: {
    '[class.anv-toolbar-positioned]': 'position() !== null',
    '[class.anv-toolbar-dragging]': 'dragging()',
    '[style.left.px]': 'position()?.x',
    '[style.top.px]': 'position()?.y',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'end($event)',
    '(pointercancel)': 'end($event)',
    '(lostpointercapture)': 'end($event)',
    '(keydown)': 'moveWithKeyboard($event)',
    '(window:resize)': 'keepInView()',
  },
})
export class NavigatorToolbarDrag {
  readonly position = model<ToolbarPosition | null>(null);
  protected readonly dragging = signal(false);
  private readonly toolbar = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private pointer?: { id: number; offsetX: number; offsetY: number };

  constructor() {
    afterNextRender({ read: () => this.keepInView() });
  }

  protected start(event: PointerEvent): void {
    const control = (event.target as Element | null)?.closest('button, input, select, textarea, a');
    if (event.button !== 0 || this.pointer || (control && !control.matches(handleSelector))) return;

    const { left, top } = this.toolbar.getBoundingClientRect();
    this.toolbar.setPointerCapture?.(event.pointerId);
    this.pointer = { id: event.pointerId, offsetX: event.clientX - left, offsetY: event.clientY - top };
    this.dragging.set(true);
  }

  protected move(event: PointerEvent): void {
    const pointer = this.pointer;
    if (pointer?.id !== event.pointerId) return;
    this.place(event.clientX - pointer.offsetX, event.clientY - pointer.offsetY);
  }

  protected end(event: PointerEvent): void {
    if (this.pointer?.id !== event.pointerId) return;
    this.pointer = undefined;
    this.dragging.set(false);
  }

  protected moveWithKeyboard(event: KeyboardEvent): void {
    const offset = arrowOffsets.get(event.key);
    if (!offset || !(event.target as Element | null)?.closest(handleSelector)) return;
    event.preventDefault();
    const { left, top } = this.toolbar.getBoundingClientRect();
    this.place(left + offset.x, top + offset.y);
  }

  protected keepInView(): void {
    const position = this.position();
    if (position) this.place(position.x, position.y);
  }

  private place(x: number, y: number): void {
    const { ownerDocument } = this.toolbar;
    const view = ownerDocument.defaultView;
    if (!view) return;
    const { width, height } = this.toolbar.getBoundingClientRect();
    const viewportWidth = ownerDocument.documentElement.clientWidth || view.innerWidth;
    const viewportHeight = ownerDocument.documentElement.clientHeight || view.innerHeight;
    const left = Math.max(0, Math.min(x, viewportWidth - width));
    const top = Math.max(0, Math.min(y, viewportHeight - height));
    const previous = this.position();
    if (previous?.x !== left || previous.y !== top) this.position.set({ x: left, y: top });
  }
}
