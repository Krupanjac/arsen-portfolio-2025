import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';

import { ProjectsComponent } from './projects.component';
import { firstSentence, projectYears } from './project-cards';
import { BlogPost } from '../blog.service';
import { provideTestDeps } from '../../testing/test-providers';

/** Noon on the 15th, so no time zone moves it to another month. */
const at = (year: number, month: number) => Date.UTC(year, month - 1, 15, 12) / 1000;

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';

const POSTS: BlogPost[] = [
  { id: 1, title: 'Old game', category: 'project', created_at: at(2018, 1), tags: ['C++', 'SFML'] },
  { id: 2, title: 'Site', category: 'project', created_at: at(2025, 9), description: 'A site for **players**. More text.' },
  { id: 3, title: 'Job', category: 'experience', created_at: at(2024, 1) },
  { id: 4, title: 'Map', category: 'project', created_at: at(2025, 2) },
  { id: 5, title: 'Counter', category: 'project', created_at: at(2025, 1) },
];

describe('ProjectsComponent', () => {
  let component: ProjectsComponent;
  let fixture: ComponentFixture<ProjectsComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProjectsComponent],
      providers: [provideTestDeps()]
    })
    .compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProjectsComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    fixture.detectChanges();
  });

  const answer = async (posts: BlogPost[]) => {
    http.expectOne('/api/posts').flush(posts);
    // It waits for the shapes of the covers first.
    while (component.state === 'loading') await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };

  it('holds the section open until the posts are in, and never says it is empty meanwhile', async () => {
    expect(el.querySelectorAll('.plate').length).toBeGreaterThan(0);
    expect(el.querySelector('.notice')).toBeNull();
    await answer([]);
    expect(el.querySelector('.notice__title')?.textContent).toBe('PROJECTS.EMPTY.TITLE');
  });

  it('lists the projects by year, newest first, each one a button inside a heading', async () => {
    await answer(POSTS);
    expect(Array.from(el.querySelectorAll('.rail-mark'), (e) => e.textContent)).toEqual(['2025', '2018']);
    expect(Array.from(el.querySelectorAll('h4 button'), (e) => e.textContent)).toEqual(['Site', 'Map', 'Counter', 'Old game']);
    // Without images every plate is a relief.
    expect(el.querySelectorAll('.plate app-relief').length).toBe(4);
  });

  it('offers a retry when the posts fail to load', () => {
    http.expectOne('/api/posts').flush('', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(el.querySelector('.notice__title')?.textContent).toBe('PROJECTS.FAILED.TITLE');
    el.querySelector<HTMLElement>('button.notice__action')!.click();
    expect(component.state).toBe('loading');
    http.expectOne('/api/posts');
  });

  it('opens the viewer from a card and hands the focus back when it closes (A11Y-3)', async () => {
    await answer([{ ...POSTS[1], images: [PIXEL, `${PIXEL}#2`] }]);
    fixture.autoDetectChanges(); // the viewer's @defer block renders on its own
    const button = el.querySelector<HTMLElement>('.caption__open')!;
    await component.openProject(component.years[0].rows[0][0], button);
    const dialog = el.querySelector('dialog')!;
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toBe('Site');
    // Its own listeners re-render it, view transition or not.
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(dialog.querySelectorAll('.thumb')[1].getAttribute('aria-current')).toBe('true');

    await component.closeProject();
    expect(el.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe('projectYears', () => {
  it('sorts by date and puts undated projects last', () => {
    const years = projectYears([...POSTS, { id: 6, title: 'Undated' }]);
    expect(years.map(({ year }) => year)).toEqual([2025, 2024, 2018, null]);
    expect(years[0].rows.map((row) => row.map(({ post }) => post.id))).toEqual([[2, 4], [5]]);
  });
});

describe('the rows of a year', () => {
  it('take turns between pairs and single projects', () => {
    const shape = (count: number) => {
      const posts = Array.from({ length: count }, (_, i) => ({ id: i + 1, title: `P${i}`, created_at: Date.UTC(2026, 5, 20 - i, 12) / 1000 }));
      return projectYears(posts)[0].rows.map((row) => row.length).join('');
    };
    expect([1, 2, 3, 4, 5, 6, 7].map(shape)).toEqual(['1', '2', '21', '121', '212', '2121', '12121']);
  });
});

describe('firstSentence', () => {
  it('finds the first full sentence of prose and drops the Markdown', () => {
    expect(firstSentence('# Title\n\n---\n\n**Site** is a [web app](https://x.rs) on `Node.js`. It runs.')).toBe('Site is a web app on Node.js.');
  });

  it('skips link lines, lead-ins to lists and the lists themselves', () => {
    const text = '**Repository:** [a/b](https://x.rs)  \n**Paper:** [P](https://y.rs)\n\nIt does this:\n- One.\n- Two.\n\n**Description:**  \nMade for a job fair.';
    expect(firstSentence(text)).toBe('Made for a job fair.');
  });

  it('is empty when there is none', () => {
    expect(firstSentence(undefined)).toBe('');
    expect(firstSentence('- a\n- b')).toBe('');
  });
});
