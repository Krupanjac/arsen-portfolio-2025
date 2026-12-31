import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Two mountain ranges, eight years apart, in one frame: the painted one behind the 2018 Snake
 * and the computed one behind this page. A range input drags the edge between them, which gives
 * it touch, mouse and keyboard for free.
 */
@Component({
  selector: 'app-mountains',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './mountains.component.html',
  styleUrls: ['./mountains.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MountainsComponent {
  /** How much of the frame shows 2018, in percent. */
  readonly edge = signal(50);

  onInput(event: Event): void {
    this.edge.set(Number((event.target as HTMLInputElement).value));
  }
}
