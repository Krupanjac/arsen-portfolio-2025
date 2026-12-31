import {
  AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Inject, Input, NgZone,
  OnDestroy, PLATFORM_ID, ViewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * A silent looping clip that behaves: nothing downloads until it nears the viewport, it plays only
 * while visible, starts paused under prefers-reduced-motion, and has a button either way.
 */
@Component({
  selector: 'app-clip',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './clip.component.html',
  styleUrls: ['./clip.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClipComponent implements AfterViewInit, OnDestroy {
  @Input({ required: true }) src = '';
  @Input({ required: true }) poster = '';
  @Input({ required: true }) width = 0;
  @Input({ required: true }) height = 0;
  /** What the clip shows, for people who can't see it. */
  @Input({ required: true }) label = '';

  @ViewChild('video') private video!: ElementRef<HTMLVideoElement>;

  playing = false;
  /** Near enough to the viewport for the poster to be worth fetching. */
  near = false;
  /** What the visitor chose with the button; null follows the system's motion setting. */
  private wanted: boolean | null = null;
  private visible = false;
  private observers: IntersectionObserver[] = [];
  private readonly isBrowser: boolean;

  constructor(
    @Inject(PLATFORM_ID) platformId: object,
    private zone: NgZone,
    private cdr: ChangeDetectorRef,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser || typeof IntersectionObserver === 'undefined') return;
    const video = this.video.nativeElement;
    // The attribute alone isn't enough: a script-created muted attribute doesn't mute.
    video.muted = true;
    this.zone.runOutsideAngular(() => {
      const near = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        this.near = true;
        this.cdr.markForCheck();
        this.cdr.detectChanges();
      }, { rootMargin: '600px' });
      const inView = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.sync();
      }, { threshold: 0.35 });
      this.observers = [near, inView];
      for (const observer of this.observers) observer.observe(video);
    });
  }

  toggle(): void {
    this.wanted = !this.playing;
    // Pressed by hand, it plays even if only a sliver is showing.
    if (this.wanted) this.visible = true;
    this.sync();
  }

  private sync(): void {
    const motion = this.wanted ?? !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const play = motion && this.visible;
    const video = this.video.nativeElement;
    if (play) {
      // Refused in some battery-saving modes: the poster and the button stay.
      void Promise.resolve(video.play()).catch(() => this.setPlaying(false));
    } else {
      video.pause();
    }
    this.setPlaying(play);
  }

  private setPlaying(playing: boolean): void {
    if (this.playing === playing) return;
    this.playing = playing;
    this.cdr.detectChanges();
  }

  ngOnDestroy(): void {
    for (const observer of this.observers) observer.disconnect();
  }
}
