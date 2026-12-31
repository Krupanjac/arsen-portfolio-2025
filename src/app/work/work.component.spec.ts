import { ComponentFixture, TestBed } from '@angular/core/testing';

import { WorkSectionComponent } from './work.component';
import { provideTestDeps } from '../../testing/test-providers';

describe('WorkSectionComponent', () => {
  let fixture: ComponentFixture<WorkSectionComponent>;
  let host: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WorkSectionComponent],
      providers: [provideTestDeps()],
    }).compileComponents();
    fixture = TestBed.createComponent(WorkSectionComponent);
    fixture.detectChanges();
    host = fixture.nativeElement;
  });

  it('opens every link in a new tab without handing over the opener', () => {
    const links = Array.from(host.querySelectorAll('a'));
    expect(links.length).toBeGreaterThan(10);
    for (const link of links) {
      expect(link.href).withContext(link.outerHTML).toMatch(/^https:/);
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
    }
  });

  it('gives every picture its size and leaves it out of the first load', () => {
    for (const image of Array.from(host.querySelectorAll('img'))) {
      expect(image.getAttribute('loading')).toBe('lazy');
      expect(Number(image.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(image.getAttribute('height'))).toBeGreaterThan(0);
    }
  });
});
