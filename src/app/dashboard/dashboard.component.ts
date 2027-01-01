import { Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { AdminEditorComponent } from '../admin-editor/admin-editor.component';
import { BlogPost, BlogService } from '../blog.service';
import { FeedbackComponent } from './feedback.component';
import { LinksComponent } from './links.component';
import { OverviewComponent } from './overview.component';
import { ResultsComponent } from './results.component';

/**
 * The owner's panel, inside the nav's modal: the numbers, what came of each source, the links to share, the posts and the feedback. Its text is English
 * only and stays out of the i18n catalogs, which every visitor downloads.
 */
@Component({
  selector: 'app-dashboard',
  imports: [OverviewComponent, ResultsComponent, LinksComponent, FeedbackComponent, AdminEditorComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  @Input() username: string | null = null;
  @Output() signOut = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();
  private readonly blog = inject(BlogService);

  tab: 'overview' | 'results' | 'links' | 'posts' | 'feedback' = 'overview';
  posts: BlogPost[] = [];

  ngOnInit() { this.blog.list().subscribe({ next: (posts) => { this.posts = posts; }, error: () => {} }); }
}
