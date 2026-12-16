import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/** Presentation-only Auto Navigator shell. No host, AI, browser, or workflow behavior is included. */
@Component({
  selector: 'auto-navigator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.ShadowDom,
  templateUrl: './auto-navigator.html',
  styleUrl: './auto-navigator.css',
})
export class AutoNavigatorComponent {}
