import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MarkdownBodyComponent } from '../shared/markdown-body.component';
import { MonthPipe } from '../shared/month.pipe';
import { ReliefComponent } from '../shared/relief.component';
import { BlogPost } from '../blog.service';
import { ImagekitService } from '../imagekit.service';
import { MotionPreference } from '../gfx/motion-preference';

const SWIPE = 50; // px
const WIPE: KeyframeAnimationOptions = { duration: 560, easing: 'cubic-bezier(0.45, 0, 0.1, 1)' };
const DISSOLVE: KeyframeAnimationOptions = { duration: 260, easing: 'ease-in-out' };
/** How long the next image may take before the stage says it is on its way. */
const PATIENCE = 250; // ms

/** An image on the stage. There are two while one gives way to the other. */
interface Picture {
  key: number;
  url: string;
  loaded: boolean;
}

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
export class BlogModalComponent implements OnInit, AfterViewInit, OnDestroy {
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
  @ViewChild('frame') private frame?: ElementRef<HTMLElement>;

  /** The image asked for. The stage follows once that image is ready. */
  index = 0;
  pictures: Picture[] = [];
  shown: Picture | null = null;
  /** The next image is taking a while. */
  waiting = false;
  /** How one image is giving way to the other right now. */
  turning: 'wipe' | 'dissolve' | null = null;
  /** A press that starts in the text and ends outside is a selection, not a wish to close. */
  pressedOutside = false;
  private ratios = new Map<string, number>();
  /** Counts the changes of image: an older one that is still waiting gives up. */
  private turn = 0;
  private animations: Animation[] = [];
  private patience?: ReturnType<typeof setTimeout>;
  /** Images fetched ahead, held so that the browser keeps them. */
  private ahead = new Map<string, HTMLImageElement>();
  private motion = new MotionPreference(() => {});
  private touch: { x: number; y: number } | null = null;

  constructor(private imagekit: ImagekitService, private translate: TranslateService, private cdr: ChangeDetectorRef) {}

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
    return this.ratios.get(this.shown?.url ?? '') ?? (this.shown?.key === 0 ? this.previewRatio : 16 / 9);
  }

  ngOnInit(): void {
    if (!this.images.length) return;
    this.shown = { key: 0, url: this.images[0], loaded: false };
    this.pictures = [this.shown];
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
    this.turn++;
    clearTimeout(this.patience);
    this.motion.dispose();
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

  /**
   * Goes to an image; one past either end wraps round. The image on the stage stays until the
   * next one is decoded at full size, so no small version is ever stretched in its place.
   */
  async show(index: number): Promise<void> {
    const count = this.images.length;
    const direction = Math.sign(index - this.index);
    if (!count || !direction) return;
    this.index = (index + count) % count;

    const turn = ++this.turn;
    this.settle();
    const outgoing = this.shown!;
    if (outgoing.url === this.current) return; // back before the other one was ready

    const incoming: Picture = { key: turn, url: this.current, loaded: false };
    this.pictures = [outgoing, incoming];
    this.cdr.detectChanges();
    const frame = this.frame!.nativeElement;
    const [from, to] = Array.from(frame.querySelectorAll<HTMLElement>('.picture'));
    const image = to.querySelector('img')!;
    this.patience = setTimeout(() => { this.waiting = true; }, PATIENCE);
    // One that fails takes the stage too, with its alternative text.
    await image.decode().catch(() => undefined);
    if (turn !== this.turn) return;
    clearTimeout(this.patience);
    this.waiting = false;
    this.fetchAround();

    const before = { width: `${frame.offsetWidth}px`, height: `${frame.offsetHeight}px` };
    this.measure(incoming.url, image);
    this.shown = incoming;
    this.turning = this.motion.enabled ? 'wipe' : 'dissolve';
    this.cdr.detectChanges();
    this.animations = this.turning === 'wipe' ? this.wipe(frame, from, to, before, direction) : this.dissolve(from, to, before);
    await Promise.all(this.animations.map((animation) => animation.finished)).catch(() => undefined);
    if (turn === this.turn) this.settle();
  }

  /** Ends whatever is under way, leaving the shown image alone on the stage. */
  private settle(): void {
    clearTimeout(this.patience);
    this.waiting = false;
    this.animations.forEach((animation) => animation.cancel());
    this.animations = [];
    this.turning = null;
    if (this.shown) this.pictures = [this.shown];
  }

  /** An edge crosses the frame in the direction of travel, while the frame takes the new shape. */
  private wipe(frame: HTMLElement, from: HTMLElement, to: HTMLElement, before: { width: string; height: string }, direction: number): Animation[] {
    const after = { width: `${frame.offsetWidth}px`, height: `${frame.offsetHeight}px` };
    const forward = direction > 0;
    return [
      frame.animate([before, after], WIPE),
      from.animate({ transform: ['none', `translateX(${-8 * direction}%)`], opacity: [1, 0.45] }, WIPE),
      to.animate({ clipPath: [forward ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)', 'inset(0 0 0 0)'] }, WIPE),
      to.querySelector('img')!.animate({ transform: [`translateX(${8 * direction}%)`, 'none'] }, WIPE),
      frame.querySelector('.edge')!.animate({ left: forward ? ['100%', '0%'] : ['0%', '100%'] }, WIPE),
      frame.querySelector('.edge')!.animate({ opacity: [0, 1, 1, 0], offset: [0, 0.1, 0.6, 1] }, { duration: WIPE.duration }),
    ];
  }

  /** Reduced motion: nothing travels or changes size, one image fades into the other. */
  private dissolve(from: HTMLElement, to: HTMLElement, before: { width: string; height: string }): Animation[] {
    Object.assign(from.style, before);
    return [
      from.animate({ opacity: [1, 1, 0] }, DISSOLVE),
      to.animate({ opacity: [0, 1] }, DISSOLVE),
    ];
  }

  onLoad(picture: Picture, event: Event): void {
    picture.loaded = true;
    if (picture !== this.shown) return;
    this.measure(picture.url, event.target as HTMLImageElement);
    this.fetchAround();
  }

  /** The images on either side, so that a step rarely has to wait. */
  private fetchAround(): void {
    const count = this.images.length;
    for (const step of [1, -1]) this.fetchAhead(this.images[(this.index + step + count) % count]);
  }

  /** Asks for the very file the stage will ask for. */
  fetchAhead(url: string): void {
    if (this.ahead.has(url) || this.pictures.some((picture) => picture.url === url)) return;
    const image = new Image();
    image.sizes = this.sizes;
    image.srcset = this.srcset(url) ?? '';
    image.src = this.image(url, 1600);
    this.ahead.set(url, image);
  }

  readonly sizes = '(min-width: 960px) 62vw, 100vw';

  image(url: string, width: number): string {
    return this.imagekit.sized(url, width, 82);
  }

  srcset(url: string): string | null {
    return this.imagekit.srcset(url, [640, 1000, 1600, 2200], 82);
  }

  /** The first image stands on the picture its card already had; the others arrive complete. */
  placeholder(picture: Picture): string | null {
    return picture.key === 0 && this.preview ? `url("${this.preview.replace(/["\\]/g, '\\$&')}")` : null;
  }

  private measure(url: string, { naturalWidth, naturalHeight }: HTMLImageElement): void {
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
