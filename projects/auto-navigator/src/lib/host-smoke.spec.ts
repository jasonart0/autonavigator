import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigatorSmokeComponent } from '../../../../examples/host-smoke-test/navigator-smoke.component';
import { AutoNavigatorComponent } from 'auto-navigator';
import type { NavigatorBrainRequest } from 'auto-navigator';

@Component({
  imports: [NavigatorSmokeComponent],
  template: `
    <button type="button">Host settings</button>
    @if (navigatorEnabled()) {
      <app-navigator-smoke />
    }
  `,
})
class SmokeHost {
  readonly navigatorEnabled = signal(true);
}

async function mountSmokeHost() {
  await TestBed.configureTestingModule({
    imports: [SmokeHost],
  }).compileComponents();
  const fixture = TestBed.createComponent(SmokeHost);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const navigator = host.querySelector('auto-navigator')!.shadowRoot!;
  return { fixture, host, navigator };
}

describe('Host smoke example', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('unmounts Navigator without removing host controls and can mount it again', async () => {
    const { fixture, host, navigator } = await mountSmokeHost();
    const hostButton = host.querySelector('button');
    expect(hostButton?.textContent).toBe('Host settings');

    fixture.componentInstance.navigatorEnabled.set(false);
    fixture.detectChanges();
    expect(host.querySelector('auto-navigator')).toBeNull();
    expect(host.querySelector('button')).toBe(hostButton);

    fixture.componentInstance.navigatorEnabled.set(true);
    fixture.detectChanges();
    const remounted = host.querySelector('auto-navigator')?.shadowRoot;
    expect(remounted).not.toBe(navigator);
    expect(remounted?.querySelector<HTMLButtonElement>('.anv-launcher')?.disabled).toBe(false);
  });

  function mockBrain() {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init: RequestInit) => {
        if (path !== '/api/navigator/explain') return new Response(null, { status: 503 });
        const input = JSON.parse(String(init.body)) as NavigatorBrainRequest;
        const requestsLead = /lead/i.test(input.request);
        return Response.json(input.selectedWorkflow
          ? { intent: 'workflow', ...input.selectedWorkflow }
          : requestsLead
            ? { intent: 'workflow', featureId: 'leads', workflowId: 'add-lead' }
            : { intent: 'location', featureId: 'settings' });
      }),
    );
  }

  it('shows the host key error without acting on a typed Add Lead prompt', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ code: 'NAVIGATOR_OPENAI_KEY_MISSING' }, { status: 503 })),
    );
    const { fixture, host, navigator } = await mountSmokeHost();
    navigator.querySelector<HTMLButtonElement>('.anv-launcher')!.click();
    fixture.detectChanges();
    const request = navigator.querySelector<HTMLTextAreaElement>('textarea')!;
    request.value = 'add lead';
    request.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    navigator.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(navigator.querySelector('.anv-notice')?.textContent).toContain(
        'Navigator intelligence is not configured',
      );
    });
    expect(host.querySelector<HTMLElement>('#navigator-smoke-lead-form')?.hidden).toBe(true);
    expect(navigator.querySelector('.anv-feedback')).toBeNull();
  });

  it('explains the registered Settings feature without highlighting or navigating', async () => {
    mockBrain();
    const { fixture, navigator } = await mountSmokeHost();

    navigator.querySelector<HTMLButtonElement>('button.anv-launcher')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(navigator.querySelector('.anv-request-screen strong')?.textContent).toBe('Home');
      expect(navigator.querySelectorAll('.anv-top-feature')).toHaveLength(2);
      expect(navigator.querySelector('.anv-request-options button')?.textContent?.trim()).toBe(
        'Settings',
      );
    });
    const feature = navigator.querySelector<HTMLButtonElement>(
      'button[aria-label="Add Settings to question"]',
    )!;
    const control = navigator.querySelector<HTMLButtonElement>('.anv-request-options button')!;
    feature.click();
    fixture.detectChanges();
    const request = navigator.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(request.value).toBe('Show me how to use Settings');
    control.click();
    fixture.detectChanges();
    expect(request.value).toBe('Where is Settings?');
    request.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        const feedback = navigator.querySelector(
          '[role="dialog"][aria-label="Explanation feedback"]',
        );
        expect(feedback?.textContent).toContain('Settings is where you manage app preferences.');
        expect(navigator.querySelector('.anv-highlight')).toBeNull();
      },
      { timeout: 4000 },
    );
  });

  it('shows the Add Lead workflow and saves the sample only after confirmation', async () => {
    mockBrain();
    const { fixture, host, navigator } = await mountSmokeHost();
    const leadForm = host.querySelector<HTMLElement>('#navigator-smoke-lead-form')!;
    const saved = host.querySelector<HTMLElement>('#navigator-smoke-lead-saved')!;
    navigator.querySelector<HTMLButtonElement>('.anv-launcher')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(navigator.querySelector<HTMLButtonElement>(
        'button[aria-label="Add Leads to question"]',
      )).not.toBeNull();
    });
    navigator.querySelector<HTMLButtonElement>('button[aria-label="Add Leads to question"]')!.click();
    fixture.detectChanges();
    expect(navigator.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(
      'Show me how to use Leads',
    );
    const component = fixture.debugElement.query(By.directive(AutoNavigatorComponent))
      .componentInstance as unknown as {
        startWorkflow(featureId: string, workflowId: string, mode: 'demo'): Promise<void>;
      };
    void component.startWorkflow('leads', 'add-lead', 'demo');

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(navigator.querySelector('.anv-confirm')?.textContent).toContain(
          'Save the sample lead?',
        );
      },
      { timeout: 4000 },
    );
    expect(leadForm.hidden).toBe(false);
    expect(saved.hidden).toBe(true);
    navigator.querySelector<HTMLButtonElement>('.anv-confirm .anv-primary')!.click();

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(navigator.querySelector('.anv-feedback')).not.toBeNull();
        expect(saved.hidden).toBe(false);
        expect(leadForm.hidden).toBe(true);
      },
      { timeout: 6000 },
    );
  }, 12000);
});
