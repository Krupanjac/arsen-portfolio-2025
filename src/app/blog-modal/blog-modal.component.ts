import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MarkdownBodyComponent } from '../shared/markdown-body.component';
import { MonthPipe } from '../shared/month.pipe';
import { ReliefComponent } from '../shared/relief.component';
import { BlogPost } from '../blog.service';
import { ImagekitService } from '../imagekit.service';

const SWIPE = 50; // px

/**
 * Project viewer: the images on a stage, the write-up beside them. A native modal <dialog>:
 * the browser gives it the role, makes the page behind it inert and handles Escape. It is
 * open for as long as it exists; the parent creates it with a post and removes it on `closeModal`.
 */
@Component({
  selector: 'app-blog-modal',
  standalone: true,
  imports: [TranslateModule, MarkdownBodyComponent, MonthPipe, ReliefComponent],
  templateUrl: './blog-modal.component.html',
  styleUrls: ['./blog-modal.component.scss'],
})
export class BlogModalComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) post!: BlogPost;
  /** The first image as the page already has it, and its shape: shown until the large one arrives. */
  @Input() preview = '';
  @Input() previewRatio = 16 / 9;
  /** Gets the focus back; otherwise whatever had it when the viewer opened does. */
  @Input() returnFocusTo: HTMLElement | null = null;
  @Output() closeModal = new EventEmitter<void>();
  /** The dialog is on screen, with its first image in place. */
  @Output() opened = new EventEmitter<void>();

  @ViewChild('dialog') private dialog!: ElementRef<HTMLDialogElement>;
  @ViewChild('title') private title!: ElementRef<HTMLElement>;

  index = 0;
  /** The image whose full size has arrived. */
  loaded = '';
  /** A press that starts in the text and ends outside is a selection, not a wish to close. */
  pressedOutside = false;
  private ratios = new Map<string, number>();
  private touch: { x: number; y: number } | null = null;

  constructor(private imagekit: ImagekitService, private translate: TranslateService) {}

  get images(): string[] {
    return this.post.images ?? [];
  }

  get current(): string {
    return this.images[this.index];
  }

  get lang(): string {
    return this.translate.getCurrentLang();
  }

  get ratio(): number {
    return this.ratios.get(this.current) ?? (this.index === 0 ? this.previewRatio : 16 / 9);
  }

  ngAfterViewInit(): void {
    this.returnFocusTo ??= document.activeElement as HTMLElement | null;
    // The page is locked in place, not pinned with position: fixed: the scroll position
    // drives the renderer and the nav behind the viewer, and it must not jump to 0.
    document.documentElement.style.overflow = 'hidden';
    this.dialog.nativeElement.showModal();
    this.title.nativeElement.focus({ preventScroll: true });
    this.opened.emit();
  }

  ngOnDestroy(): void {
    document.documentElement.style.overflow = '';
    // Closed first: while it is modal, nothing outside it can take the focus.
    this.dialog?.nativeElement.close();
    this.returnFocusTo?.focus({ preventScroll: true });
  }

  // Closing -----------------------------------------------------------------

  onCancel(event: Event): void {
    event.preventDefault(); // the parent closes it, with the way back to the card
    this.closeModal.emit();
  }

  onDialogClick(event: MouseEvent): void {
    if (this.pressedOutside && event.target === this.dialog.nativeElement) this.closeModal.emit();
  }

  // Images ------------------------------------------------------------------

  show(index: number): void {
    const count = this.images.length;
    if (count) this.index = (index + count) % count;
  }

  image(url: string, width: number): string {
    return url.includes('ik.imagekit.io')
      ? this.imagekit.getImageUrl(url, [{ w: `${width},c-at_max` }, { q: 82 }, { f: 'auto' }])
      : url;
  }

  srcset(url: string): string | null {
    return url.includes('ik.imagekit.io')
      ? [640, 1000, 1600, 2200].map((width) => `${this.image(url, width)} ${width}w`).join(', ')
      : null;
  }

  /** What stands in for the image until it loads. */
  placeholder(url: string): string {
    const src = (this.index === 0 && this.preview) || (this.images.length > 1 ? this.image(url, 160) : '');
    return src ? `url("${src.replace(/["\\]/g, '\\$&')}")` : 'none';
  }

  measure(url: string, event: Event): void {
    const { naturalWidth, naturalHeight } = event.target as HTMLImageElement;
    if (naturalWidth && naturalHeight) this.ratios.set(url, naturalWidth / naturalHeight);
  }

  // Input -------------------------------------------------------------------

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (this.images.length < 2) return;
      event.preventDefault();
      this.show(this.index + (event.key === 'ArrowRight' ? 1 : -1));
    } else if (event.key === 'Tab') {
      this.keepFocusInside(event);
    }
  }

  /** Wraps Tab at both ends, so it doesn't leave for the browser's own controls. */
  private keepFocusInside(event: KeyboardEvent): void {
    const stops = Array.from(this.dialog.nativeElement.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]'));
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
  }

  onTouchStart(event: TouchEvent): void {
    this.touch = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }

  onTouchEnd(event: TouchEvent): void {
    if (!this.touch) return;
    const dx = event.changedTouches[0].clientX - this.touch.x;
    const dy = event.changedTouches[0].clientY - this.touch.y;
    this.touch = null;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) this.show(this.index + (dx < 0 ? 1 : -1));
  }
}
