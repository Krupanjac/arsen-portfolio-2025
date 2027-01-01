import { Routes } from '@angular/router';
import { ProjectsComponent } from './projects/projects.component';
import { WorkComponent } from './experience/experience.component';
import { AboutComponent } from './about/about.component';
import { ContactComponent } from './contact/contact.component';
import { HomeComponent } from './home/home.component';
import { authGuard } from './auth.guard';

// Nothing renders these (there is no router outlet), so the two that only the Dashboard's
// code needs stay out of the initial bundle.
export const appRoutes: Routes = [
  { path: '', component: HomeComponent, data: { animation: 'HomePage' } },
  // The page in one language, whatever the visitor picked before (LanguageService).
  { path: 'sr', component: HomeComponent },
  { path: 'en', component: HomeComponent },
  { path: 'projects', component: ProjectsComponent, data: { animation: 'ProjectsPage' } },
  { path: 'experience', component: WorkComponent, data: { animation: 'WorkPage' } },
  { path: 'about', component: AboutComponent, data: { animation: 'AboutPage' } },
  { path: 'blog', loadComponent: () => import('./blog-list/blog-list.component').then((m) => m.BlogListComponent), data: { animation: 'BlogPage' } },
  { path: 'contact', component: ContactComponent, data: { animation: 'ContactPage' } },
  { path: 'admin', loadComponent: () => import('./admin/admin.component').then((m) => m.AdminComponent), canActivate: [authGuard], data: { animation: 'AdminPage' } },
  // Direct PDF routes
  { path: 'resume', redirectTo: '/Arsen_Djurdjev_Resume.pdf', pathMatch: 'full' },
  { path: 'cv', redirectTo: '/Arsen_Djurdjev_Resume.pdf', pathMatch: 'full' },
  { path: '**', redirectTo: '' }
];
