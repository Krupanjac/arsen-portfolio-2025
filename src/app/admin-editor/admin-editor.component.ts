import { Component, EventEmitter, HostListener, OnInit, Output, Inject, PLATFORM_ID } from '@angular/core';
import { CommonModule } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { BlogService, BlogPost } from '../blog.service';
import { ImagekitService } from '../imagekit.service';
import { isPlatformBrowser } from '@angular/common';
import { MarkdownPipe } from '../shared/markdown.pipe';

/** Pictures shipped with the site, in public/posts/. */
const ON_SITE = 'https://krupanjac.dev/posts/';

const NOT_SAVED = 'Not saved. If you signed in more than an hour ago, copy your text, then sign out and in again.';

@Component({
  selector: 'app-admin-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, MarkdownPipe],
  templateUrl: './admin-editor.component.html',
  styleUrls: ['./admin-editor.component.scss']
})
export class AdminEditorComponent implements OnInit {
  @Output() changed = new EventEmitter<BlogPost[]>();
  posts: BlogPost[] = [];
  readonly filters = [{ key: '', label: 'All' }, { key: 'project', label: 'Projects' }, { key: 'experience', label: 'Work and education' }];
  filter = '';
  search = '';
  error = '';
  pinning = false;
  /** Progress of moveToImagekit(), empty when it isn't running. */
  moving = '';
  editing: BlogPost | null = null;
  loading = false;
  tagsText = '';
  images: string[] = []; // Changed from imagesText to images array

  constructor(private svc: BlogService, private imagekitSvc: ImagekitService, @Inject(PLATFORM_ID) private platformId: Object) {}

  ngOnInit() {
    // Only load posts in the browser, not during SSR
    if (isPlatformBrowser(this.platformId)) {
      this.reload();
    }
  }

  reload() {
    this.svc.list().subscribe({
      next: (r) => { this.posts = r; this.changed.emit(r); },
      error: () => { this.error = 'The posts didn\'t load. Close the dashboard and open it again.'; },
    });
  }

  get shown(): BlogPost[] {
    const words = this.search.trim().toLowerCase();
    return this.posts.filter((p) => (!this.filter || p.category === this.filter)
      && (!words || [p.title, ...(p.tags ?? [])].join(' ').toLowerCase().includes(words)));
  }

  count(category: string): number { return category ? this.posts.filter((p) => p.category === category).length : this.posts.length; }
  thumb(p: BlogPost): string | null { return p.images?.[0] ? this.imagekitSvc.sized(p.images[0], 160) : null; }

  /** Not Angular's date pipe: it would land in the chunk every visitor downloads. */
  date(seconds: number | null | undefined, format: Intl.DateTimeFormatOptions): string {
    return seconds ? new Date(seconds * 1000).toLocaleDateString('en-GB', { ...format, timeZone: 'UTC' }) : 'No date';
  }

  /** What a visitor would miss in a post. */
  missing(p: BlogPost): string {
    return [!p.description?.trim() && 'no text', p.category === 'project' && !p.images?.length && 'no pictures', !p.category && 'no category, so it isn\'t shown'].filter(Boolean).join(', ');
  }

  /** Escape leaves the form, not the whole dashboard. */
  @HostListener('keydown.escape', ['$event'])
  onEscape(event: Event) {
    if (!this.editing) return;
    event.stopPropagation();
    this.editing = null;
  }

  newPost() { 
  this.editing = { title: '', description: '', tags: [], images: [], category: undefined, created_at: Math.floor(Date.now()/1000) };
    this.images = [];
    this.tagsText = '';
    this.error = '';
  }

  edit(p: BlogPost) { 
  this.editing = { ...p }; 
    this.tagsText = (p.tags || []).join(', '); 
    this.images = [...(p.images || [])];
    this.error = '';
  }

  save() {
    if (!this.editing) return;
    // normalize tags from text field
    this.editing.tags = this.tagsText ? this.tagsText.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
    // If category is 'experience', ignore any images
    if (this.editing.category === 'experience') {
      this.images = [];
      this.editing.images = [];
    } else {
      this.editing.images = this.images;
    }
    const op = this.editing.id ? this.svc.update(this.editing) : this.svc.create(this.editing);
    this.error = '';
    op.subscribe({
      next: () => {
        this.editing = null;
        this.tagsText = '';
        this.images = [];
        this.reload();
      },
      error: () => { this.error = NOT_SAVED; },
    });
  }

  /** Pinned projects lead the archive in the order they were pinned: a new one goes to the end. */
  togglePin(p: BlogPost) {
    const last = Math.max(0, ...this.posts.map((post) => post.pinned ?? 0));
    this.error = '';
    this.pinning = true;
    this.svc.update({ ...p, pinned: p.pinned == null ? last + 1 : null }).subscribe({
      next: () => { this.pinning = false; this.reload(); },
      error: () => { this.pinning = false; this.error = NOT_SAVED; },
    });
  }

  get onSite(): string[] {
    return this.posts.flatMap((p) => p.images ?? []).filter((url) => url.startsWith(ON_SITE));
  }

  /** Uploads the pictures shipped with the site and points their posts at the uploads, one post at a time. */
  async moveToImagekit() {
    const total = this.onSite.length;
    let done = 0;
    this.error = '';
    this.moving = `Moving 1 of ${total}`;
    try {
      for (const post of this.posts.filter((p) => p.images?.some((url) => url.startsWith(ON_SITE)))) {
        const images: string[] = [];
        for (const url of post.images!) {
          if (!url.startsWith(ON_SITE)) { images.push(url); continue; }
          this.moving = `Moving ${++done} of ${total}`;
          const response = await fetch(new URL(url).pathname);
          const blob = await response.blob();
          // A missing file answers with the page itself.
          if (!response.ok || !blob.type.startsWith('image/')) throw new Error(`${url} is not a picture`);
          const name = url.slice(ON_SITE.length);
          images.push((await this.imagekitSvc.uploadImage(new File([blob], name, { type: blob.type }))).url);
        }
        await firstValueFrom(this.svc.update({ ...post, images }));
      }
    } catch (error) {
      console.error('Moving pictures failed:', error);
      this.error = 'Not every picture was moved. The rest still work as they are. Sign out and in again, then press the button once more.';
    }
    this.moving = '';
    this.reload();
  }

  remove(p: BlogPost) {
    if (!p.id || !confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    this.error = '';
    this.svc.delete(p.id).subscribe({ next: () => this.reload(), error: () => { this.error = NOT_SAVED; } });
  }

  // Image upload methods
  onFileSelected(event: any) {
    const files = event.target.files;
    if (files && files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        this.uploadImage(files[i]);
      }
    }
  }

  private async uploadImage(file: File) {
    try {
      this.loading = true;
      const result = await this.imagekitSvc.uploadImage(file);
      this.images.push(result.url);
    } catch (error) {
      console.error('Image upload failed:', error);
      alert('Image upload failed. Please try again.');
    } finally {
      this.loading = false;
    }
  }

  removeImage(index: number) {
    this.images.splice(index, 1);
  }

  addImageSlot() {
    // This will trigger the file input
    const fileInput = document.getElementById('imageInput') as HTMLInputElement;
    if (fileInput) {
      fileInput.click();
    }
  }
  
  isWorkCategory(): boolean { return this.editing?.category === 'experience'; }

  // Helpers for created_at binding
  get createdAtLocal(): string {
    if (!this.editing?.created_at) return '';
    try {
      return new Date(this.editing.created_at * 1000).toISOString().slice(0,16);
    } catch { return ''; }
  }

  onCreatedAtChange(v: string) {
    if (!this.editing) return;
    if (!v) { this.editing.created_at = undefined; return; }
    const ms = Date.parse(v);
    if (!isNaN(ms)) this.editing.created_at = Math.floor(ms / 1000);
  }
}
