import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AutoNavigatorComponent } from 'auto-navigator';
import { navigatorProvider } from '../../../../examples/host-smoke-test/navigator.config';

@Component({
  imports: [AutoNavigatorComponent],
  templateUrl: '../../../../examples/host-smoke-test/navigator-header.fragment.html',
})
class SmokeHost {}

async function mountSmokeHost() {
  await TestBed.configureTestingModule({
    imports: [SmokeHost],
    providers: [navigatorProvider],
  }).compileComponents();
  const fixture = TestBed.createComponent(SmokeHost);
  fixture.detectChanges();
  return { fixture, host: fixture.nativeElement as HTMLElement };
}

describe('Host smoke example', () => {
  it('highlights the registered Settings button and shows explanation feedback', async () => {
    const { fixture, host } = await mountSmokeHost();
    const settings = host.querySelector<HTMLButtonElement>('#navigator-smoke-settings')!;
    // jsdom has no layout, so give the registered control a distinct rectangle.
    const bounds = vi
      .spyOn(settings, 'getBoundingClientRect')
      .mockReturnValue(DOMRect.fromRect({ x: 24, y: 40, width: 120, height: 32 }));

    host.querySelector<HTMLButtonElement>('button.launcher')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('.request-screen strong')?.textContent).toBe('Home');
      expect(host.querySelector('.feature-details summary')?.textContent?.trim()).toBe('Settings');
      expect(host.querySelector('.request-options button')?.textContent?.trim()).toBe('Settings');
    });
    host.querySelector<HTMLElement>('.feature-details summary')!.click();
    const feature = host.querySelector<HTMLButtonElement>('.feature-details > button')!;
    const control = host.querySelector<HTMLButtonElement>('.request-options button')!;
    feature.click();
    fixture.detectChanges();
    const request = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(request.value).toBe('What is Settings?');
    control.click();
    fixture.detectChanges();
    expect(request.value).toBe('Where is Settings?');
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const highlight = host.querySelector<HTMLElement>('.highlight');
      expect(bounds).toHaveBeenCalled();
      expect(highlight?.style.left).toBe('24px');
      expect(highlight?.style.width).toBe('120px');
    });

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        const feedback = host.querySelector('[role="dialog"][aria-label="Explanation feedback"]');
        expect(feedback?.textContent).toContain('Settings is where you manage app preferences.');
        expect(host.querySelector('.highlight')).toBeNull();
      },
      { timeout: 4000 },
    );
  });

  it('shows the Add Lead workflow and saves the sample only after confirmation', async () => {
    const { fixture, host } = await mountSmokeHost();
    const leadForm = host.querySelector<HTMLElement>('#navigator-smoke-lead-form')!;
    const saved = host.querySelector<HTMLElement>('#navigator-smoke-lead-saved')!;
    host.querySelector<HTMLButtonElement>('.launcher')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const workflow = host.querySelector('.workflow-details');
      expect(workflow?.querySelector('summary')?.textContent).toBe('Add a lead');
      expect(
        Array.from(workflow?.querySelectorAll('ol li') || [], (step) => step.textContent),
      ).toEqual(['Open the Add Lead form.', 'Review the prefilled sample lead and save it.']);
      expect(workflow?.textContent).toContain('Expected result');
      expect(workflow?.querySelector('.primary')?.textContent?.trim()).toBe('Run workflow');
    });

    const request = host.querySelector<HTMLTextAreaElement>('textarea')!;
    request.value = 'add lead';
    request.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(host.querySelector('.confirm')?.textContent).toContain('Save the sample lead?');
      },
      { timeout: 4000 },
    );
    expect(leadForm.hidden).toBe(false);
    expect(saved.hidden).toBe(true);
    host.querySelector<HTMLButtonElement>('.confirm .primary')!.click();

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(host.querySelector('.feedback')?.textContent).toContain(
          'The sample lead was saved for this page session.',
        );
        expect(saved.hidden).toBe(false);
        expect(leadForm.hidden).toBe(true);
      },
      { timeout: 6000 },
    );
  }, 12000);
});
