import { DOCUMENT } from '@angular/common';
import { Component, Injectable, booleanAttribute, inject, input, signal } from '@angular/core';
import {
  AutoNavigatorComponent, createConfiguredNavigator, provideAutoNavigator,
  type NavigatorConfiguredDemo,
} from 'auto-navigator';
import { AuthService } from '../authentication/auth-service';
import { LOOKUP_LIST } from '../providers/lookupList.module';
import demos from './demos.config.json';
import explainers from './explainers.config.json';
import combos from './combos.config.json';

const localOrigin = 'https://localhost:4361';

@Injectable()
class EhrNavigatorPreview {
  readonly active = signal<string | null>(null);
  readonly draftVisible = signal(false);

  show(id: string | null): void {
    this.draftVisible.set(false);
    this.active.set(id);
  }
}

const navigatorProvider = provideAutoNavigator(() => {
  const auth = inject(AuthService);
  const state = inject(LOOKUP_LIST);
  const preview = inject(EhrNavigatorPreview);
  return createConfiguredNavigator({
    document: inject(DOCUMENT), demos: demos as readonly NavigatorConfiguredDemo[], explainers, combos,
    applicationName: 'Maximus EHR',
    navigatorName: 'EHR Navigator',
    launcherLabel: 'EHR Navigator',
    placeholder: 'Ask about an EHR feature. Use synthetic questions only.',
    voiceInput: true,
    voiceCall: true,
    isAuthenticated: () => !!auth.getAccessToken() && state.isEhrDataLoad &&
      !state.isAdminPanelView && !state.isSwitchPractice && !state.appStatus.isEhrLocked &&
      !state.appStatus.isSessionExpired && !state.appStatus.isMaintenanceMode,
    hasPermission: (permission) => {
      if (permission === 'ai_assistant') {
        return state.isAICopilotEnabled === true && state.UserRights?.ai_assistant === true;
      }
      if (permission === 'scheduler_edit') return state.UserRights?.scheduler_edit === true;
      return permission === 'patient_edit' && state.UserRights?.patient_edit === true;
    },
    headers: () => ({
      Authorization: auth.getAuthorizationHeader(),
      'X-Device-Id': auth.getDeviceId(),
    }),
    onAccessChanged: (refresh) => {
      const subscription = auth.accessTokenChanged.subscribe(() => {
        preview.show(null);
        refresh();
      });
      return () => subscription.unsubscribe();
    },
    showPreview: (id) => preview.show(id),
  });
});

@Component({
  selector: 'ehr-navigator',
  imports: [AutoNavigatorComponent],
  providers: [EhrNavigatorPreview, navigatorProvider],
  template: `
    @if (local) {
      <auto-navigator
        [recording]="recording()" [dialog]="dialog()" [voice]="voice()"
        [microphone]="microphone()" [voiceCall]="voiceCall()"
        [pause]="pause()" [stop]="stop()" [screenGuide]="screenGuide()"
      />
      @if (preview.active() === 'ai-scribe-demo') {
        <section class="scribe-preview" data-ehr-scribe-preview aria-labelledby="scribe-preview-title">
          <header>
            <div>
              <span class="scribe-preview-label">Practice preview</span>
              <h2 id="scribe-preview-title">AI Scribe</h2>
            </div>
            <button type="button" (click)="preview.show(null)">Close preview</button>
          </header>
          <article data-ehr-scribe-input>
            <h3>1. Visit input</h3>
            <p>In a live visit, Transcribe opens the recorder after consent. This demo uses a prepared, fictional example.</p>
          </article>
          <article data-ehr-scribe-transcript>
            <h3>2. Review the transcript</h3>
            <p><strong>Staff:</strong> What would you like us to note today?</p>
            <p><strong>Sample patient:</strong> Please confirm that the follow-up appointment is on my calendar.</p>
          </article>
          <button type="button" data-ehr-scribe-show-draft (click)="preview.draftVisible.set(true)">
            Show sample draft
          </button>
          @if (preview.draftVisible()) {
            <article data-ehr-scribe-draft>
              <h3>3. Review the draft</h3>
              <p><strong>Visit summary:</strong> The sample patient asked to confirm the follow-up appointment.</p>
              <p>Check the draft against the transcript and correct anything before it goes into a chart.</p>
            </article>
          }
        </section>
      }
    }
  `,
  styles: [`
    .scribe-preview {
      position: fixed;
      z-index: 12000;
      inset: 90px 16px auto auto;
      width: min(480px, calc(100vw - 32px));
      max-height: calc(100dvh - 230px);
      overflow: auto;
      box-sizing: border-box;
      padding: 18px;
      border: 1px solid #d4e0eb;
      border-radius: 16px;
      background: #fff;
      color: #16344b;
      box-shadow: 0 12px 32px #152b4733;
      font-size: 14px;
    }
    .scribe-preview header { display: flex; justify-content: space-between; align-items: start; gap: 12px; }
    .scribe-preview article { margin: 12px 0; padding: 10px; border-radius: 8px; background: #eef5fa; }
    .scribe-preview h2 { font-size: 22px; margin: 3px 0; }
    .scribe-preview h3 { font-size: 16px; margin: 0 0 6px; }
    .scribe-preview p { margin: 4px 0; line-height: 1.45; }
    .scribe-preview button { padding: 6px 10px; border-radius: 7px; border: 1px solid #527492; background: #fff; color: inherit; }
    .scribe-preview button:focus-visible { outline: 2px solid #126c9e; outline-offset: 2px; }
    .scribe-preview-label { color: #426179; font-size: 13px; }
  `],
})
export class EhrNavigatorComponent {
  readonly recording = input(true, { transform: booleanAttribute });
  readonly dialog = input(true, { transform: booleanAttribute });
  readonly voice = input(true, { transform: booleanAttribute });
  readonly microphone = input(true, { transform: booleanAttribute });
  readonly voiceCall = input(true, { transform: booleanAttribute });
  readonly pause = input(true, { transform: booleanAttribute });
  readonly stop = input(true, { transform: booleanAttribute });
  readonly screenGuide = input(true, { transform: booleanAttribute });
  protected readonly local = inject(DOCUMENT).location?.origin === localOrigin;
  protected readonly preview = inject(EhrNavigatorPreview);
}
