import '@angular/compiler';
import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { AutoNavigatorComponent } from 'auto-navigator';
import { navigatorProvider } from '../../examples/host-smoke-test/navigator.config';
import header from '../../examples/host-smoke-test/navigator-header.fragment.html';

@Component({ selector: 'browser-smoke', imports: [AutoNavigatorComponent], template: header })
class SmokeHost {}

export function mountFixture() {
  return bootstrapApplication(SmokeHost, { providers: [navigatorProvider] });
}
