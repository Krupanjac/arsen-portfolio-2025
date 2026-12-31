import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { TerminalTypingDirective } from '../shared/terminal-typing.directive';
import { RailComponent } from '../layout/rail/rail.component';
import { ClipComponent } from './clip/clip.component';
import { MountainsComponent } from './mountains/mountains.component';

interface Release {
  /** The month's own number, for <time>. */
  date: string;
  monthKey: string;
  bodyKey: string;
  url: string;
}

interface Rebuilt {
  original: string;
  name: string;
  url: string;
  /** public/work/<image>-560.webp and -960.webp, 16:9. */
  image: string;
  altKey: string;
  bodyKey: string;
  stack: string;
}

/**
 * The hand-written part of the page: Wonder, what is being built now, the things rebuilt to see
 * how they work. Unlike Projects and Experience, which come from D1, it is prerendered copy.
 */
@Component({
  selector: 'app-work',
  standalone: true,
  imports: [CommonModule, TranslateModule, TerminalTypingDirective, RailComponent, ClipComponent, MountainsComponent],
  templateUrl: './work.component.html',
  styleUrls: ['./work.component.scss'],
})
export class WorkSectionComponent {
  readonly releases: readonly Release[] = [
    { date: '2026-04', monthKey: 'WORK.WONDER.APR', bodyKey: 'WORK.WONDER.APR_BODY', url: 'https://wonder.design/changelog/launch-week' },
    { date: '2026-07', monthKey: 'WORK.WONDER.JUL', bodyKey: 'WORK.WONDER.JUL_BODY', url: 'https://wonder.design/changelog/github-and-desktop' },
    { date: '2026-08', monthKey: 'WORK.WONDER.AUG', bodyKey: 'WORK.WONDER.AUG_BODY', url: 'https://wonder.design/changelog/gradients-and-presence' },
    { date: '2026-09', monthKey: 'WORK.WONDER.SEP', bodyKey: 'WORK.WONDER.SEP_BODY', url: 'https://wonder.design/changelog/grid-capture-and-mcp' },
  ];

  readonly rebuilt: readonly Rebuilt[] = [
    {
      original: 'Minecraft', name: 'minecraft-cpp', url: 'https://github.com/Krupanjac/minecraft-cpp',
      image: 'minecraft-cpp', altKey: 'WORK.REBUILT.MINECRAFT_ALT', bodyKey: 'WORK.REBUILT.MINECRAFT', stack: 'C++20, OpenGL 4.5',
    },
    {
      original: 'Figma', name: 'wigma', url: 'https://github.com/Krupanjac/wigma',
      image: 'wigma', altKey: 'WORK.REBUILT.FIGMA_ALT', bodyKey: 'WORK.REBUILT.FIGMA', stack: 'Angular, PixiJS, Yjs, C, C++',
    },
    {
      original: 'Super Mario', name: 'Super Dule Bros', url: 'https://github.com/Krupanjac/super-dule-saves-tenerife',
      image: 'super-dule', altKey: 'WORK.REBUILT.MARIO_ALT', bodyKey: 'WORK.REBUILT.MARIO', stack: 'TypeScript, React',
    },
    {
      original: 'Markdown', name: 'Markpad', url: 'https://github.com/Krupanjac/Markpad',
      image: 'markpad', altKey: 'WORK.REBUILT.MARKDOWN_ALT', bodyKey: 'WORK.REBUILT.MARKDOWN', stack: 'C3, Raylib',
    },
  ];

  readonly more: ReadonlyArray<{ name: string; url: string; bodyKey: string }> = [
    { name: 'xor-neural-network-in-c', url: 'https://github.com/Krupanjac/xor-neural-network-in-c', bodyKey: 'WORK.REBUILT.XOR' },
    { name: 'counter-strike-cpp', url: 'https://github.com/Krupanjac/counter-strike-cpp', bodyKey: 'WORK.REBUILT.CS' },
    { name: 'ai-usage', url: 'https://github.com/Krupanjac/ai-usage', bodyKey: 'WORK.REBUILT.AI_USAGE' },
  ];
}
