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

  it('lists the sections in page order, the same on desktop and mobile (BUG-9)', () => {
    // Page order (app.component.html): #start, #home, #resume, #experience,
    // #projects, #about, #contact. Home and the resume bridge have no link.
    const order = ['start', 'experience', 'projects', 'about', 'contact'];
    const el: HTMLElement = fixture.nativeElement;

    const desktop = Array.from(el.querySelectorAll('.nav__links a')).map((a) => a.getAttribute('href'));
    expect(desktop).toEqual(order.map((id) => `#${id}`));

    component.isNavOpen = true;
    fixture.detectChanges();
    const mobile = Array.from(el.querySelectorAll('#mobile-nav a')).map((a) => a.textContent?.trim());
    expect(mobile).toEqual(order.map((id) => `NAV.${id.toUpperCase()}`));
  });

  it('takes every aria-label and title from the catalogs (R8-6)', () => {
    component.isNavOpen = true;
    fixture.detectChanges();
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

  it('re-enters the zone only when its state has to change (R8-7)', () => {
    const scrollY = spyOnProperty(window, 'scrollY').and.returnValue(0);
    window.dispatchEvent(new Event('scroll'));
    const run = spyOn(TestBed.inject(NgZone), 'run').and.callThrough();

    window.dispatchEvent(new Event('scroll'));
    expect(run).not.toHaveBeenCalled();

    scrollY.and.returnValue(1000);
    window.dispatchEvent(new Event('scroll'));
    expect(run).toHaveBeenCalled();
    expect(component.pastHero).toBeTrue();

    // Further scrolling past the hero changes nothing, so stays outside.
    run.calls.reset();
    scrollY.and.returnValue(1400);
    window.dispatchEvent(new Event('scroll'));
    expect(run).not.toHaveBeenCalled();
  });

  describe('on a page', () => {
    let page: HTMLElement;
    const header = () => (fixture.nativeElement as HTMLElement).querySelector('header')!;
    const marked = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.nav__links [aria-current]'), (a) => a.getAttribute('href'));
    const scrollTo = (top: number) => {
      window.scrollTo({ top, behavior: 'instant' });
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };

    beforeEach(() => {
      page = document.createElement('div');
      page.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%';
      // The hero's name at 300, then a short, a very tall and two short sections.
      page.innerHTML = `
        <section id="start" style="height: 900px; padding-top: 300px; box-sizing: border-box"><h1 style="margin: 0">Name</h1></section>
        <section id="home" style="height: 700px"></section>
        <section id="experience" style="height: 200px"></section>
        <section id="projects" style="height: 6000px"></section>
        <section id="about" style="height: 200px"></section>
        <section id="contact" style="height: 150px"></section>`;
      document.body.append(page);
    });
    afterEach(() => {
      page.remove();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });

    it('marks the section under the header, however tall or short it is', () => {
      const seen = [0, 1550, 1800, 4500, 7000].map((y) => { scrollTo(y); return marked().join(); });
      expect(seen).toEqual(['#start', '#experience', '#projects', '#projects', '#projects']);
      scrollTo(99999);
      expect(marked()).toEqual(['#contact']);
    });

    it('marks nothing in a section without a link', () => {
      scrollTo(100);
      expect(marked()).toEqual(['#start']);
      scrollTo(1000);
      expect(marked()).toEqual([]);
    });

    it('changes where the name in the hero would reach it, and back a little later', () => {
      const states = [150, 250, 150, 90].map((y) => { scrollTo(y); return header().classList.contains('nav--landed'); });
      expect(states).toEqual([false, true, true, false]);
    });

    it('keeps its state while the dashboard pins the page', () => {
      scrollTo(3000);
      document.body.classList.add('modal-open');
      scrollTo(0);
      expect(header().classList).toContain('nav--landed');
      expect(marked()).toEqual(['#projects']);
      document.body.classList.remove('modal-open');
    });
  });

  it('starts over the hero, as the server renders it', () => {
    expect((fixture.nativeElement as HTMLElement).querySelector('header')!.classList).not.toContain('nav--landed');
  });
});
