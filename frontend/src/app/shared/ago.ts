import { Pipe, PipeTransform } from '@angular/core';

/** "now", "5 min", "3 h", then the date. */
export function ago(iso: string) {
  const d = new Date(iso), min = Math.floor((Date.now() - +d) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
@Pipe({ name: 'ago', standalone: true })
export class AgoPipe implements PipeTransform { transform(iso: string) { return ago(iso); } }
