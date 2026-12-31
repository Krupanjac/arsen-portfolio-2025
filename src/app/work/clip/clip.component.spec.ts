import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ClipComponent } from './clip.component';
import { provideTestDeps } from '../../../testing/test-providers';

describe('ClipComponent', () => {
  let fixture: ComponentFixture<ClipComponent>;
  let video: HTMLVideoElement;
  let button: HTMLButtonElement;
  let reduced: boolean;
  let show: (visible: boolean) => void;
  const realObserver = window.IntersectionObserver;

  beforeEach(async () => {
    reduced = false;
    const callbacks: IntersectionObserverCallback[] = [];
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) { callbacks.push(callback); }
      observe(): void {}
      disconnect(): void {}
    };
    show = (visible) => {
      for (const callback of callbacks) {
        callback([{ isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver);
      }
    };
    spyOn(window, 'matchMedia').and.callFake(() => ({ matches: reduced }) as MediaQueryList);

    await TestBed.configureTestingModule({ imports: [ClipComponent], providers: [provideTestDeps()] }).compileComponents();
    fixture = TestBed.createComponent(ClipComponent);
    fixture.componentRef.setInput('src', '');
    fixture.componentRef.setInput('poster', 'data:,');
    fixture.componentRef.setInput('width', 16);
    fixture.componentRef.setInput('height', 9);
    fixture.componentRef.setInput('label', 'A clip');
    fixture.detectChanges();
    video = fixture.nativeElement.querySelector('video');
    button = fixture.nativeElement.querySelector('button');
    spyOn(video, 'play').and.resolveTo();
    spyOn(video, 'pause');
  });

  afterEach(() => { window.IntersectionObserver = realObserver; });

  it('loads nothing until it nears the viewport', () => {
    expect(video.preload).toBe('none');
    expect(video.hasAttribute('poster')).toBeFalse();
    show(true);
    expect(video.getAttribute('poster')).toBe('data:,');
  });

  it('plays only while it is on screen', () => {
    show(true);
    expect(video.play).toHaveBeenCalledTimes(1);
    show(false);
    expect(video.pause).toHaveBeenCalled();
    expect(fixture.componentInstance.playing).toBeFalse();
  });

  it('waits for the button under reduced motion', () => {
    reduced = true;
    show(true);
    expect(video.play).not.toHaveBeenCalled();
    button.click();
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.playing).toBeTrue();
  });

  it('stays paused after the visitor pauses it', () => {
    show(true);
    button.click();
    show(false);
    show(true);
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.playing).toBeFalse();
  });
});
