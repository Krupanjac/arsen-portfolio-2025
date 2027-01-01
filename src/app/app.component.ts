import { Component, afterNextRender } from '@angular/core';
import { NavComponent } from './layout/nav/nav.component';
import { CommonModule } from '@angular/common';
import { slideInAnimation } from './app.animation';
import { HeroComponent } from "./layout/hero/hero.component";
import { TranslateModule } from '@ngx-translate/core';
import { ContactComponent } from './contact/contact.component';
import { HomeComponent } from './home/home.component';
import { ProjectsComponent } from './projects/projects.component';
import { WorkComponent } from './experience/experience.component';
import { AboutComponent } from './about/about.component';
import { PlayStateService } from './play-state.service';
import { VisitsService } from './visits.service';
import { PlayButtonComponent } from './layout/play-button/play-button.component';
import { ResumeModalComponent } from './resume-modal/resume-modal.component';
import { FooterComponent } from './layout/footer/footer.component';
import { SiteRatingComponent } from './site-rating/site-rating.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    NavComponent,
    CommonModule,
    HeroComponent,
    TranslateModule,
    ContactComponent,
    HomeComponent,
    ProjectsComponent,
    WorkComponent,
  AboutComponent,
  PlayButtonComponent,
  ResumeModalComponent,
  
  FooterComponent,
  SiteRatingComponent
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
  animations: [slideInAnimation]
})
export class AppComponent {
  title = 'arsen-portfolio-2025';
  resumeVisible = false;

  constructor(readonly playState: PlayStateService, private visits: VisitsService) {
    afterNextRender(() => this.visits.start());
  }

  stopPlaying() {
    this.playState.isPlaying = false;
  }

  openResumeModal() { this.visits.count('action', 'resume'); this.resumeVisible = true; }
  closeResumeModal() { this.resumeVisible = false; }
}
