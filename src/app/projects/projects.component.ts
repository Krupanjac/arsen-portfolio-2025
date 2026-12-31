import { ChangeDetectorRef, Component, Inject, NgZone, OnInit, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';
import { RailComponent } from '../layout/rail/rail.component';
import { VisitsService } from '../visits.service';
import { BlogService } from '../blog.service';
import { BlogModalComponent } from '../blog-modal/blog-modal.component';
import { ImagekitService } from '../imagekit.service';
import { ReliefComponent } from '../shared/relief.component';
import { MonthPipe } from '../shared/month.pipe';
import { ProjectCard, ProjectYear, projectYears } from './project-cards';

/** The name the opened plate and the viewer's first image share while one turns into the other. */
const PLATE = 'project-plate';

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface OpenProject {
  card: ProjectCard;
  /** The card's button: focus goes back to it. */
  button: HTMLElement;
  /** The cover as the card already shows it, so the viewer has a picture from its first frame. */
  preview: string;
}

@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [TranslateModule, RailComponent, TerminalTypingDirective, ReliefComponent, MonthPipe, BlogModalComponent],
  templateUrl: './projects.component.html',
  styleUrls: ['./projects.component.scss']
})
export class ProjectsComponent implements OnInit {
  /** The server renders `loading`, and so does the browser until the posts are in. */
  state: 'loading' | 'ready' | 'empty' | 'failed' = 'loading';
  years: ProjectYear[] = [];
  open: OpenProject | null = null;

  /** Plate shapes that hold the section's height while the posts load. */
  readonly placeholders: ReadonlyArray<ReadonlyArray<{ ratio: number }>> = [
    [1.78, 1.6, 1.78], [1.78, 1.78, 1.82], [2.01, 1.78, 2.07], [1.78], [0.95, 1.78, 1.78], [1.6], [0.83, 1.34],
  ].map((row) => row.map((ratio) => ({ ratio })));

  private viewerOpened: (() => void) | null = null;

  constructor(
    private blogService: BlogService,
    private imagekit: ImagekitService,
    private translate: TranslateService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    private visits: VisitsService,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  get lang(): string {
    return this.translate.getCurrentLang();
  }

  ngOnInit() {
    // Only in the browser: the server has no /api to ask.
    if (isPlatformBrowser(this.platformId)) this.load();
  }

  load() {
    this.state = 'loading';
    this.blogService.list().subscribe({
      next: async (posts) => {
        this.years = projectYears(posts.filter((post) => post.category === 'project'));
        // The plates take the shape of their images, so ask for the shapes first and swap the
        // placeholders once. A slow image host only costs the wait, never the projects. Covers
        // without a tiny version count as 16:9 until they load: asking would fetch them all.
        const shapes = this.years.flatMap(({ rows }) => rows.flat()).flatMap((card) => {
          const tiny = card.cover && this.tiny(card.cover);
          return tiny ? [this.measure(card, tiny)] : [];
        });
        if (shapes.length) await Promise.race([Promise.all(shapes), pause(1500)]);
        this.state = this.years.length ? 'ready' : 'empty';
      },
      error: () => { this.state = 'failed'; },
    });
  }

  // Images ------------------------------------------------------------------

  /** The sum of a row's shapes gives the height at which its images fit side by side. */
  rowRatio(row: ReadonlyArray<{ ratio: number }>): number {
    return row.reduce((sum, { ratio }) => sum + ratio, 0);
  }

  image(url: string, width: number): string {
    return this.imagekit.sized(url, width);
  }

  srcset(url: string): string | null {
    return this.imagekit.srcset(url, [480, 800, 1200, 1600]);
  }

  /** The 64 px version, shown blurred until the real one is in; null where there is only the full file. */
  tiny(url: string): string | null {
    return this.imagekit.hasVariants(url) ? this.image(url, 64) : null;
  }

  /** The plate takes the shape of the image it got. */
  onCover(card: ProjectCard, { target }: Event) {
    const { naturalWidth, naturalHeight } = target as HTMLImageElement;
    if (naturalWidth && naturalHeight) card.ratio = naturalWidth / naturalHeight;
  }

  /** A cover that doesn't load: the project gets a relief like the ones without images. */
  dropCover(card: ProjectCard) {
    card.cover = null;
    card.ratio = 1.6;
  }

  /** Reads the cover's shape from its tiny version before the plate is drawn. */
  private async measure(card: ProjectCard, tiny: string) {
    const probe = new Image();
    probe.src = tiny;
    try {
      await probe.decode();
      card.ratio = probe.naturalWidth / probe.naturalHeight;
    } catch {
      this.dropCover(card);
    }
  }

  // Viewer ------------------------------------------------------------------

  async openProject(card: ProjectCard, button: HTMLElement) {
    if (this.open) return;
    if (card.post.id) this.visits.count('project', card.post.id);
    // Its chunk first (the grid prefetches it on hover): the page stands still while a view
    // transition waits, and that must not depend on the network.
    await import('../blog-modal/blog-modal.component');
    const plate = this.plateOf(button);
    const preview = plate?.querySelector<HTMLImageElement>('.plate__img')?.currentSrc ?? '';
    await this.morph(plate, null, async () => {
      const opened = new Promise<void>((resolve) => { this.viewerOpened = resolve; });
      this.open = { card, button, preview };
      this.cdr.detectChanges();
      // The @defer block renders a moment later the first time.
      await Promise.race([opened, pause(1000)]);
    });
  }

  onViewerOpened() {
    this.viewerOpened?.();
    this.viewerOpened = null;
  }

  async closeProject() {
    if (!this.open) return;
    const plate = this.plateOf(this.open.button);
    await this.morph(null, plate, () => {
      this.open = null;
      this.cdr.detectChanges();
    });
  }

  private plateOf(button: HTMLElement): HTMLElement | null {
    return button.closest('.card')?.querySelector<HTMLElement>('.plate') ?? null;
  }

  /**
   * Runs `change` as a view transition in which the plate and the viewer's image are one
   * element, so it grows into place and shrinks back. Without support, or with reduced
   * motion, the change simply happens.
   */
  private async morph(before: HTMLElement | null, after: HTMLElement | null, change: () => void | Promise<void>) {
    if (!('startViewTransition' in document) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await change();
      return;
    }
    before?.style.setProperty('view-transition-name', PLATE);
    const transition = document.startViewTransition(async () => {
      before?.style.removeProperty('view-transition-name');
      // The browser calls this outside the zone; the viewer has to be created inside it,
      // or nothing its listeners change would ever render.
      await this.zone.run(change);
      after?.style.setProperty('view-transition-name', PLATE);
    });
    // `finished` settles even when the browser skips the animation; the change still ran.
    await transition.finished.catch(() => undefined);
    after?.style.removeProperty('view-transition-name');
  }
}
