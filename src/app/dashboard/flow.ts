import { sourceName } from './sources';

/** One row of GET /api/visits; `did` is ' section:experience project:7 action:resume', in the order it happened. */
export interface Visit { created_at: number; source: string; country: string; device: string; lang: string; did: string }

export interface FlowNode { id: string; label: string; n: number; x: number; y: number; height: number; visits: Set<Visit> }
export interface FlowLink { path: string; width: number; visits: Visit[]; x1: number; y1: number; x2: number; y2: number }
export interface Flow { nodes: FlowNode[]; links: FlowLink[]; height: number }

export const WIDTH = 1000;
const HEIGHT = 340;
const THICKEST = 26; // one visit, when there are only a few
export const BAR = 10;
export const COLUMNS = [{ title: 'Came from', x: 0 }, { title: 'Got to', x: 270 }, { title: 'Opened', x: 540 }, { title: 'Then', x: 810 }];
const GAP = 24; // room for the label of a thin bar
const SOURCES = 6;
const SECTIONS = ['experience', 'projects', 'about', 'contact'];
const REACHED = ['Only the top', 'Experience', 'Projects', 'About', 'Contact'];
const OPENED = ['A project', 'No project'];
const THEN = ['Email or address', 'Résumé', 'My profiles or a link', 'Left'];

/** The thing a visit did in every column after the first. */
function steps(did: string): string[] {
  const reached = Math.max(-1, ...SECTIONS.map((s, i) => (did.includes(`section:${s}`) ? i : -1)));
  const then = /action:(email|copy)\b/.test(did) ? 0 : did.includes('action:resume') ? 1 : /action:(github|linkedin|instagram|steam|link)\b/.test(did) ? 2 : 3;
  return [REACHED[reached + 1], OPENED[did.includes('project:') ? 0 : 1], THEN[then]];
}

/** The line between two bars. */
export const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;

/** A bar for every place and step, as tall as the visits through it, and the lines between them. */
export function flow(visits: Visit[]): Flow {
  if (!visits.length) return { nodes: [], links: [], height: 0 };
  const counts = new Map<string, number>();
  for (const { source } of visits) counts.set(sourceName(source), (counts.get(sourceName(source)) ?? 0) + 1);
  const ranked = Array.from(counts).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const named = ranked.length > SOURCES ? ranked.slice(0, SOURCES - 1) : ranked;
  const rest = 'Everywhere else';
  const ways = visits.map((visit) => {
    const from = sourceName(visit.source);
    return { visit, way: [named.includes(from) ? from : rest, ...steps(visit.did)] };
  });

  const orders = [[...named, rest], REACHED, OPENED, THEN];
  const columns = orders.map((order, c) => order
    .map((label) => ({ label, visits: new Set(ways.filter(({ way }) => way[c] === label).map(({ visit }) => visit)) }))
    .filter((node) => node.visits.size));
  const gaps = GAP * (Math.max(...columns.map((c) => c.length)) - 1);
  const scale = Math.min(THICKEST, (HEIGHT - gaps) / visits.length);
  const full = visits.length * scale + gaps;
  const placed = columns.map((column, c) => {
    const tall = visits.length * scale + GAP * (column.length - 1);
    let y = (full - tall) / 2;
    return column.map((node): FlowNode => {
      const height = node.visits.size * scale;
      const at = { id: `${c}/${node.label}`, label: node.label, n: node.visits.size, x: COLUMNS[c].x, y, height, visits: node.visits };
      y += height + GAP;
      return at;
    });
  });

  const links: FlowLink[] = [];
  for (let c = 0; c < placed.length - 1; c++) {
    const filled = new Map(placed[c + 1].map((node) => [node, node.y]));
    for (const from of placed[c]) {
      let y = from.y;
      for (const to of placed[c + 1]) {
        const both = Array.from(from.visits).filter((visit) => to.visits.has(visit));
        if (!both.length) continue;
        const width = both.length * scale;
        const end = filled.get(to)!;
        const [x1, y1, x2, y2] = [from.x + BAR, y + width / 2, to.x, end + width / 2];
        links.push({ path: curve(x1, y1, x2, y2), width, visits: both, x1, y1, x2, y2 });
        y += width;
        filled.set(to, end + width);
      }
    }
  }
  return { nodes: placed.flat(), links, height: full };
}
