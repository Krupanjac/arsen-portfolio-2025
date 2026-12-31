import { TestBed } from '@angular/core/testing';

import { MountainsComponent } from './mountains.component';
import { provideTestDeps } from '../../../testing/test-providers';

describe('MountainsComponent', () => {
  it('moves the edge between the two pictures with the slider', async () => {
    await TestBed.configureTestingModule({ imports: [MountainsComponent], providers: [provideTestDeps()] }).compileComponents();
    const fixture = TestBed.createComponent(MountainsComponent);
    fixture.detectChanges();
    const frame: HTMLElement = fixture.nativeElement.querySelector('.mountains__frame');
    const range: HTMLInputElement = fixture.nativeElement.querySelector('input[type=range]');
    expect(range.value).toBe('50');
    expect(frame.style.getPropertyValue('--edge')).toBe('50%');

    range.value = '20';
    range.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(frame.style.getPropertyValue('--edge')).toBe('20%');
  });
});
