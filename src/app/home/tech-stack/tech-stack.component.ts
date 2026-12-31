import { Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

interface TechItem {
  /** HOME.STACK.ITEMS.<key> is the name. */
  key: string;
  /** A logo in public/stack, in its own colours. */
  logo?: string;
  /** A one-colour logo in public/stack, drawn in the text colour. */
  mark?: string;
  /** Where there is no logo to show: the path of a 24 px line icon. */
  icon?: string;
}

const DATABASE = 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3';

/** The tech stack: every group on its own row, every item with its logo and name. */
@Component({
  selector: 'app-tech-stack',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './tech-stack.component.html',
  styleUrls: ['./tech-stack.component.scss'],
})
export class TechStackComponent {
  readonly groups: Array<{ key: string; items: TechItem[] }> = [
    {
      key: 'LANGUAGES',
      items: [
        { key: 'C', logo: 'c' },
        { key: 'CPP', logo: 'cpp' },
        { key: 'PYTHON', logo: 'python' },
        { key: 'JAVA', logo: 'java' },
        { key: 'CSHARP', logo: 'csharp' },
        { key: 'PHP', logo: 'php' },
        { key: 'TYPESCRIPT', logo: 'typescript' },
        { key: 'JAVASCRIPT', logo: 'javascript' },
        { key: 'GO', logo: 'go' },
        { key: 'SQL', icon: DATABASE },
      ],
    },
    {
      key: 'FRAMEWORKS',
      items: [
        { key: 'ANGULAR', logo: 'angular' },
        { key: 'SVELTE', logo: 'svelte' },
        { key: 'PIXI', logo: 'pixijs' },
        { key: 'NODE', logo: 'node' },
        { key: 'TAILWIND', logo: 'tailwind' },
      ],
    },
    {
      key: 'PLATFORM',
      items: [
        { key: 'SQLITE', logo: 'sqlite' },
        { key: 'REL_SQL', icon: DATABASE },
        { key: 'CLOUDFLARE', logo: 'cloudflare' },
        { key: 'AZURE', logo: 'azure' },
        { key: 'GCP', logo: 'gcp' },
        { key: 'LINUX', mark: 'linux' },
      ],
    },
    {
      key: 'TOOLING',
      items: [
        { key: 'GIT', logo: 'git' },
        { key: 'PIPELINES', icon: 'M3 4h6v6H3zM15 14h6v6h-6zM6 10v4a3 3 0 0 0 3 3h6' },
        { key: 'ALGO_DS', icon: 'M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM11 7l-4 10M13 7l4 10' },
        { key: 'DESIGN_PATTERNS', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
      ],
    },
    {
      key: 'AI',
      items: [
        { key: 'PAIR', icon: 'm8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14' },
        { key: 'LLM', icon: 'M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 9h8M8 12.5h5' },
        { key: 'OLLAMA', mark: 'ollama' },
      ],
    },
    {
      key: 'CREATIVE',
      items: [
        { key: 'PHOTO', icon: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8.5 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM21 15l-5-5L6 20' },
        { key: 'VIDEO', icon: 'M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM16 11l6-4v10l-6-4' },
        { key: 'TERRAIN', icon: 'm2 20 7-14 4.5 8L16 10l6 10Z' },
      ],
    },
  ];
}
