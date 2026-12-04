import { Routes } from '@angular/router';
import { CourseStore } from './course.store';
import { LearnerShellComponent } from './learner-shell.component';

export const LEARNER_ROUTES: Routes = [
  {
    path: '',
    component: LearnerShellComponent,
    providers: [CourseStore],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'seccion/0' },
      { path: 'seccion/:pos', loadComponent: () => import('./section.component').then(m => m.SectionComponent) },
      { path: 'evaluacion', loadComponent: () => import('./evaluation.component').then(m => m.EvaluationComponent) },
      { path: 'certificado', loadComponent: () => import('./certificate.component').then(m => m.CertificateComponent) }
    ]
  }
];
