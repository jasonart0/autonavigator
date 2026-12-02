import { Component } from '@angular/core';
import { AutoNavigatorComponent } from 'auto-navigator';
import { navigatorProvider } from './navigator.config';

@Component({
  selector: 'app-navigator-smoke',
  standalone: true,
  imports: [AutoNavigatorComponent],
  providers: [navigatorProvider],
  templateUrl: './navigator-header.fragment.html',
})
export class NavigatorSmokeComponent {}
