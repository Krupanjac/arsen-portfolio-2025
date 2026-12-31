import { Component, OnDestroy } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RailComponent } from '../layout/rail/rail.component';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';

@Component({
  selector: 'app-contact',
  standalone: true,
  imports: [TranslateModule, RailComponent, TerminalTypingDirective],
  templateUrl: './contact.component.html',
  styleUrls: ['./contact.component.scss'],
})
export class ContactComponent implements OnDestroy {
  readonly email = 'contact@krupanjac.dev';
  /** What the button beside the address says: what it does, then what it did. */
  copyState: 'CONTACT.COPY' | 'CONTACT.COPIED' | 'CONTACT.COPY_FAILED' = 'CONTACT.COPY';
  private reset?: ReturnType<typeof setTimeout>;

  async copy() {
    try {
      await navigator.clipboard.writeText(this.email);
      this.copyState = 'CONTACT.COPIED';
    } catch {
      this.copyState = 'CONTACT.COPY_FAILED';
    }
    clearTimeout(this.reset);
    this.reset = setTimeout(() => { this.copyState = 'CONTACT.COPY'; }, 2000);
  }

  ngOnDestroy() {
    clearTimeout(this.reset);
  }
}
