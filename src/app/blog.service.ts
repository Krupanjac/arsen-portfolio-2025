import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay, tap } from 'rxjs';

export interface BlogPost {
  id?: number;
  title: string;
  description?: string;
  tags?: string[];
  images?: string[];
  created_by?: string;
  created_at?: number;
  updated_at?: number | null;
  /** Place among the pinned projects, lowest first; null when it isn't pinned. */
  pinned?: number | null;
  category?: 'project' | 'experience'; // New category field
}

@Injectable({ providedIn: 'root' })
export class BlogService {
  private base = '/api/posts';
  private posts$: Observable<BlogPost[]> | null = null;
  constructor(private http: HttpClient) {}

  /**
   * Every post. Projects, Experience and the Dashboard all ask, and one request
   * answers them; a write drops the copy, so the next list() fetches again. A
   * failed request is not kept: the next subscriber retries it.
   */
  list(): Observable<BlogPost[]> {
    return (this.posts$ ??= this.http.get<BlogPost[]>(this.base).pipe(shareReplay(1)));
  }
  get(id: number): Observable<BlogPost> { return this.http.get<BlogPost>(`${this.base}?id=${id}`); }
  create(post: BlogPost) { return this.http.post(this.base, post).pipe(this.forget()); }
  update(post: BlogPost) { return this.http.put(this.base, post).pipe(this.forget()); }
  delete(id: number) { return this.http.delete(`${this.base}?id=${id}`).pipe(this.forget()); }

  private forget = <T>() => tap<T>(() => { this.posts$ = null; });
}
