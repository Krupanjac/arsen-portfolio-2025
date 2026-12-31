import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { BlogService, type BlogPost } from './blog.service';
import { provideTestDeps } from '../testing/test-providers';

describe('BlogService', () => {
  let service: BlogService;
  let http: HttpTestingController;
  const posts: BlogPost[] = [{ id: 1, title: 'One' }];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideTestDeps()] });
    service = TestBed.inject(BlogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('answers every list() with one request (BUG-3)', () => {
    const got: BlogPost[][] = [];
    service.list().subscribe((p) => got.push(p));
    service.list().subscribe((p) => got.push(p));
    http.expectOne('/api/posts').flush(posts);
    service.list().subscribe((p) => got.push(p));
    expect(got).toEqual([posts, posts, posts]);
  });

  it('fetches again after a write', () => {
    service.list().subscribe();
    http.expectOne('/api/posts').flush(posts);

    service.delete(1).subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/posts?id=1' }).flush({});

    let after: BlogPost[] | null = null;
    service.list().subscribe((p) => (after = p));
    http.expectOne('/api/posts').flush([]);
    expect(after as BlogPost[] | null).toEqual([]);
  });

  it('retries after a failed request instead of repeating the error', () => {
    const failed = jasmine.createSpy('failed');
    service.list().subscribe({ error: failed });
    http.expectOne('/api/posts').flush('down', { status: 503, statusText: 'Service Unavailable' });
    expect(failed).toHaveBeenCalled();

    service.list().subscribe();
    http.expectOne('/api/posts').flush(posts);
  });
});
