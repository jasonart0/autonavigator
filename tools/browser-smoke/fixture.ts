import '@angular/compiler';
import { Component, ViewChild } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { AutoNavigatorComponent } from 'auto-navigator';
import { provideNavigatorSmoke } from '../../examples/host-smoke-test/navigator.config';
import header from '../../examples/host-smoke-test/navigator-header.fragment.html';

@Component({ selector: 'browser-smoke', imports: [AutoNavigatorComponent], template: header })
class SmokeHost {
  @ViewChild(AutoNavigatorComponent) private navigator?: AutoNavigatorComponent;

  startLeadWorkflow(): Promise<void> {
    const navigator = this.navigator as unknown as {
      startWorkflow(featureId: string, workflowId: string, mode: 'demo'): Promise<void>;
    };
    if (!navigator) throw new Error('Navigator fixture is unavailable.');
    return navigator.startWorkflow('leads', 'add-lead', 'demo');
  }
}

export async function mountFixture(voiceInput = false, recordingTarget?: string) {
  const application = await bootstrapApplication(SmokeHost, {
    providers: [provideNavigatorSmoke(voiceInput, recordingTarget)],
  });
  const host = application.components[0].instance;
  return { startLeadWorkflow: () => host.startLeadWorkflow() };
}
