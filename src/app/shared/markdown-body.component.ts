import { ChangeDetectionStrategy, Component, Input, ViewEncapsulation } from '@angular/core';
import { MarkdownPipe } from './markdown.pipe';

/**
 * Markdown as readable text. The rendered HTML carries none of Angular's scoping
 * attributes, so the styles are global and all sit under the element's own name.
 * Brings marked and DOMPurify with it: use it only in lazily loaded views.
 */
@Component({
  selector: 'app-markdown-body',
  standalone: true,
  imports: [MarkdownPipe],
  template: `<div [innerHTML]="text | markdown"></div>`,
  styleUrl: './markdown-body.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MarkdownBodyComponent {
  @Input({ required: true }) text = '';
}
