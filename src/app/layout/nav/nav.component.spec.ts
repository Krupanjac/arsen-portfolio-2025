import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgZone } from '@angular/core';

import { NavComponent } from './nav.component';
import { provideTestDeps } from '../../../testing/test-providers';

/** Translation keys render as-is in tests, so a translated label looks like this. */
const KEY = /^[A-Z][A-Z0-9_]*(\.[A-Z0-9_]+)+$/;

describe('NavComponent', () => {
  let component: NavComponent;
  let fixture: ComponentFixture<NavComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NavComponent],
      providers: [provideTestDeps()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(NavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('lists the sections in page order, the same in the bar, the column and the dock (BUG-9)', () => {
    // Page order (app.component.html): #start, #home, #resume, #experience, #projects,
    // #about, #contact. The name leads back to the start; the resume bridge has no link.
    const order = ['home', 'experience', 'projects', 'about', 'contact'].map((id) => `#${id}`);
    for (const links of ['.bar__link', '.nav__link', '.dock__link']) {
      const listed = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll(links), (a) => a.getAttribute('href'));
      expect(listed).withContext(links).toEqual(order);
    }
  });

  it('takes every aria-label and title from the catalogs (R8-6)', () => {
    const labelled = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('[aria-label], [title]'));
    expect(labelled.length).toBeGreaterThan(0);
    for (const el of labelled) {
      for (const attr of ['aria-label', 'title']) {
        const value = el.getAttribute(attr);
        if (value) expect(value).withContext(`${el.tagName} ${attr}`).toMatch(KEY);
      }
    }
  });

  it('registers its scroll listener outside the Angular zone (R8-7)', () => {
    const zones: boolean[] = [];
    const add = window.addEventListener.bind(window);
    spyOn(window, 'addEventListener').and.callFake(((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'scroll') zones.push(NgZone.isInAngularZone());
      add(type, listener, options);
    }) as typeof window.addEventListener);

    TestBed.createComponent(NavComponent).detectChanges();
    expect(zones).toEqual([false]);
  });

  describe('on a page', () => {
    let page: HTMLElement;
    const el = () => fixture.nativeElement as HTMLElement;
    const marked = (inside = '.nav__index') => Array.from(el().querySelectorAll(`${inside} [aria-current]`), (a) => a.getAttribute('href'));
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const scroll = (top: number) => {
      window.scrollTo({ top, behavior: 'instant' });
      window.dispatchEvent(new Event('scroll'));
    };
    const scrollTo = (top: number) => { scroll(top); fixture.detectChanges(); };

    beforeEach(async () => {
      page = document.createElement('div');
      page.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%';
      // The hero's copy at 300, then a tall, a short, a very tall and two short sections.
      page.innerHTML = `
        <section id="start" style="height: 900px; padding-top: 300px; box-sizing: border-box"><p class="hero-eyebrow">Copy</p></section>
        <section id="home" style="height: 700px"></section>
        <section id="experience" style="height: 200px"></section>
        <section id="projects" style="height: 6000px">
          <h3 class="rail-mark" id="projects-2026">2026</h3><h3 class="rail-mark" id="projects-2025" style="margin-top: 3000px">2025</h3>
        </section>
        <section id="about" style="height: 200px"></section>
        <section id="contact" style="height: 150px"></section>`;
      document.body.append(page);
      // The resize observer finds the page.
      await frame();
      await frame();
      await frame();
    });
    afterEach(() => {
      page.remove();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });

    it('marks the section being read, however tall or short it is, and none in the hero', () => {
      const seen = [0, 900, 1550, 99999].map((y) => { scrollTo(y); return marked().join(); });
      expect(seen).toEqual(['', '#home', '#experience', '#contact']);
    });

    it('marks the year under its section, in the column and in the dock', () => {
      scrollTo(2500);
      expect(component.activeMark).toBe('projects-2026');
      expect(marked('.dock')).toEqual(['#projects-2026', '#projects']);
      scrollTo(6000);
      expect(component.activeMark).toBe('projects-2025');
    });

    it('re-enters the zone only when its state has to change (R8-7)', () => {
      scrollTo(2500);
      const run = spyOn(TestBed.inject(NgZone), 'run').and.callThrough();
      // Without the fixture's detectChanges(), which runs in the zone itself.
      scroll(2600);
      expect(run).not.toHaveBeenCalled();
      scroll(6000);
      expect(run).toHaveBeenCalled();
    });

    it('keeps its state while the dashboard pins the page', () => {
      scrollTo(3000);
      document.body.classList.add('modal-open');
      scrollTo(0);
      expect(component.activeId).toBe('projects');
      document.body.classList.remove('modal-open');
    });
  });

  it('starts over the hero, as the server renders it', () => {
    expect((fixture.nativeElement as HTMLElement).classList).not.toContain('out');
    expect(component.docked).toBeFalse();
  });
});
