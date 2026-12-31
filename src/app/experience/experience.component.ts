import { Component, OnInit, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';
import { MonthPipe } from '../shared/month.pipe';
import { RailComponent } from '../layout/rail/rail.component';
import { BlogService, BlogPost } from '../blog.service';

interface ExperienceYear {
  /** null for entries without a date; they come last. */
  year: number | null;
  posts: BlogPost[];
}

@Component({
  selector: 'app-experience',
  standalone: true,
  imports: [TranslateModule, RailComponent, TerminalTypingDirective, MonthPipe],
  templateUrl: './experience.component.html',
  styleUrls: ['./experience.component.scss']
})
export class WorkComponent implements OnInit {
  /** Posts of category 'experience', newest first, by year; null until they are in. */
  years: ExperienceYear[] | null = null;

  constructor(
    private blogService: BlogService,
    private translate: TranslateService,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  get lang(): string {
    return this.translate.getCurrentLang();
  }

  ngOnInit() {
    // Only load blog posts in the browser, not during SSR
    if (isPlatformBrowser(this.platformId)) {
      this.loadBlogPosts();
    }
  }

  loadBlogPosts() {
    this.blogService.list().subscribe({
      next: (posts) => { this.years = this.byYear(posts.filter((post) => post.category === 'experience')); },
      error: () => { this.years = []; },
    });
  }

  private byYear(posts: BlogPost[]): ExperienceYear[] {
    const years: ExperienceYear[] = [];
    for (const post of [...posts].sort((a, b) => (b.created_at || 0) - (a.created_at || 0))) {
      const year = post.created_at ? new Date(post.created_at * 1000).getFullYear() : null;
      const last = years[years.length - 1];
      if (last?.year === year) last.posts.push(post);
      else years.push({ year, posts: [post] });
    }
    return years;
  }
}
