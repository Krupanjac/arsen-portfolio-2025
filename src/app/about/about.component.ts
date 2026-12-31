import { Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RailComponent } from '../layout/rail/rail.component';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';

@Component({
  selector: 'app-about',
  standalone: true,
  imports: [TranslateModule, RailComponent, TerminalTypingDirective],
  templateUrl: './about.component.html',
  styleUrls: ['./about.component.scss'],
})
export class AboutComponent {
  /** ABOUT.WORK.<key> has a name and a sentence for each. */
  readonly work = ['LAMBDAX', 'WONDER', 'ARMA', 'LOADING', 'TERRAIN'];
}
