import { Component, booleanAttribute, input } from '@angular/core';
import { AutoNavigatorComponent } from 'auto-navigator';
import { navigatorProvider } from './navigator.config';

@Component({
  selector: 'ehr-navigator',
  standalone: true,
  imports: [AutoNavigatorComponent],
  providers: [navigatorProvider],
  template: `<auto-navigator [recording]="recording()" [dialog]="dialog()"
    [voice]="voice()" [microphone]="microphone()" [voiceCall]="voiceCall()"
    [pause]="pause()" [stop]="stop()" [screenGuide]="screenGuide()" />`,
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
}
