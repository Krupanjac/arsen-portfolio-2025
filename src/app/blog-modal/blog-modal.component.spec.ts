import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BlogModalComponent } from './blog-modal.component';
import { BlogPost } from '../blog.service';
import { provideTestDeps } from '../../testing/test-providers';

// Not ImageKit, so the viewer uses the addresses as they are and no test touches the network.
const image = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="${color}"/></svg>`)}`;
const POST: BlogPost = { id: 1, title: 'Island', description: 'Text with [a link](https://x.rs).', images: ['red', 'green', 'blue'].map(image) };

describe('BlogModalComponent', () => {
  let fixture: ComponentFixture<BlogModalComponent>;
  let component: BlogModalComponent;
  let opener: HTMLButtonElement;
  let dialog: HTMLDialogElement;

  const open = (post: BlogPost) => {
    fixture = TestBed.createComponent(BlogModalComponent);
    component = fixture.componentInstance;
    component.post = post;
    fixture.detectChanges();
    dialog = fixture.nativeElement.querySelector('dialog');
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.activeElement!.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [BlogModalComponent], providers: [provideTestDeps()] }).compileComponents();
    opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
  });

  afterEach(() => opener.remove());

  it('is a modal dialog named by its title, with the focus inside (A11Y-3)', () => {
    open(POST);
    expect(dialog.matches(':modal')).toBeTrue();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!)!;
    expect(title.textContent).toBe('Island');
    expect(document.activeElement).toBe(title);
  });

  it('keeps Tab inside, both ways round', () => {
    open(POST);
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]'));
    const [first, last] = [stops[0], stops[stops.length - 1]];
    last.focus();
    expect(press('Tab').defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(first);
    expect(press('Tab', { shiftKey: true }).defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(last);
    // Between the ends the browser moves the focus itself.
    stops[1].focus();
    expect(press('Tab').defaultPrevented).toBeFalse();
  });

  it('gives the focus and the page scroll back when it goes', () => {
    open(POST);
    expect(document.documentElement.style.overflow).toBe('hidden');
    fixture.destroy();
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });

  it('asks to be closed on Escape, the button and a press outside, but not when a selection ends outside', () => {
    open(POST);
    let asked = 0;
    component.closeModal.subscribe(() => asked++);
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBeTrue();
    dialog.querySelector<HTMLElement>('.bar button')!.click();
    dialog.dispatchEvent(new PointerEvent('pointerdown'));
    dialog.click();
    expect(asked).toBe(3);

    dialog.querySelector('.text')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    dialog.click();
    expect(asked).toBe(3);
  });

  it('steps through the images with the arrow keys, round both ends, and marks the current one', () => {
    open(POST);
    const current = () => Array.from(dialog.querySelectorAll('.thumb')).findIndex((thumb) => thumb.getAttribute('aria-current') === 'true');
    expect(current()).toBe(0);
    press('ArrowRight');
    expect(current()).toBe(1);
    press('ArrowLeft');
    press('ArrowLeft');
    expect(current()).toBe(2);
    press('ArrowRight');
    expect(current()).toBe(0);
  });

  it('keeps the image on the stage until the next one is ready, then leaves only that one', async () => {
    open(POST);
    const stage = () => Array.from(dialog.querySelectorAll<HTMLElement>('.picture'));
    const step = component.show(1);
    fixture.detectChanges();
    expect(stage().map((picture) => getComputedStyle(picture).visibility)).toEqual(['visible', 'hidden']);
    expect(stage()[1].style.backgroundImage).toBe(''); // no small version in its place
    await step;
    fixture.detectChanges();
    expect(stage().map((picture) => picture.querySelector('img')!.src)).toEqual([POST.images![1]]);
  });

  it('ends on the last image asked for when the steps come fast', async () => {
    open(POST);
    await Promise.all([component.show(1), component.show(2), component.show(1)]);
    fixture.detectChanges();
    expect(Array.from(dialog.querySelectorAll<HTMLImageElement>('.frame img'), (img) => img.src)).toEqual([POST.images![1]]);
  });

  it('shows a relief and no image controls for a project without images', () => {
    open({ ...POST, images: [] });
    expect(dialog.querySelector('app-relief path')).not.toBeNull();
    expect(dialog.querySelector('.tools')).toBeNull();
    expect(press('ArrowRight').defaultPrevented).toBeFalse();
  });

  it('takes its labels from the catalogs (BUG-4)', () => {
    open(POST);
    const labels = Array.from(dialog.querySelectorAll('[aria-label]'), (e) => e.getAttribute('aria-label'));
    expect(labels.length).toBeGreaterThan(4);
    for (const label of labels) expect(label).toMatch(/^PROJECTS\.VIEWER\./);
  });
});
