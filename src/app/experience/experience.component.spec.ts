import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';

import { WorkComponent } from './experience.component';
import { provideTestDeps } from '../../testing/test-providers';

describe('WorkComponent', () => {
  let component: WorkComponent;
  let fixture: ComponentFixture<WorkComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WorkComponent],
      providers: [provideTestDeps()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(WorkComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('holds its place until the posts are in, then puts each entry at its year, newest first', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.entry--blank').length).toBeGreaterThan(0);
    expect(el.textContent).not.toContain('EXPERIENCE.EMPTY');

    const at = (year: number) => Date.UTC(year, 5, 15, 12) / 1000;
    TestBed.inject(HttpTestingController).expectOne('/api/posts').flush([
      { id: 1, title: 'School', category: 'experience', created_at: at(2013), tags: ['Education'] },
      { id: 2, title: 'Engineer', category: 'experience', created_at: at(2022) },
      { id: 3, title: 'A project', category: 'project', created_at: at(2025) },
    ]);
    fixture.detectChanges();
    expect(Array.from(el.querySelectorAll('.rail-mark, .entry__title'), (e) => e.textContent)).toEqual(['2022', 'Engineer', '2013', 'School']);
    expect(el.querySelector('.entry__meta')?.textContent?.trim()).toBe('June');
  });

  it('points to the résumé when there are no entries or they fail to load', () => {
    TestBed.inject(HttpTestingController).expectOne('/api/posts').flush('', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(component.years).toEqual([]);
    expect(fixture.nativeElement.querySelector('.entries__link')?.getAttribute('href')).toContain('.pdf');
  });
});
