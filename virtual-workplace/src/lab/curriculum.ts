/**
 * Curriculum shape for the offline preview. Real titles come from a git-ignored file built from the
 * private curriculum bundle (scripts/build-demo-curriculum.py); without it, generic placeholders are
 * used. In the connected portal the same shape comes from the lab_curriculum RPC.
 */
import type { ProgrammeCode } from '../prototype/registry';

export const LEVEL_NAMES = ['Beginner', 'Intermediate', 'Professional', 'Specialist', 'Master Practitioner'] as const;
export const levelName = (n: number) => LEVEL_NAMES[n - 1] ?? `Level ${n}`;

export interface CurriculumSourceLesson { id: string; p: ProgrammeCode; lv: number; m: number; n: number; t: string; min: number | null; app: string | null; pre: string[] }
interface Source { source_version?: string; programmes: { code: ProgrammeCode; name: string; levels: { level: number; name: string; hours: number | null; project: string | null }[] }[]; lessons: CurriculumSourceLesson[] }

const found = import.meta.glob('../demo/curriculum.local.json', { eager: true, import: 'default' }) as Record<string, Source>;
const local = Object.values(found)[0];

const SLUG: Record<ProgrammeCode, string> = { VA: 'virtual-assistance', SA: 'sales-lead-generation', DM: 'digital-marketing', CR: 'crm-operations', AI: 'automation-ai' };
function placeholder(): Source {
  const codes: ProgrammeCode[] = ['VA', 'SA', 'DM', 'CR', 'AI'];
  const lessons: CurriculumSourceLesson[] = [];
  for (const p of codes) for (let m = 1; m <= 25; m++) for (let n = 1; n <= 5; n++) {
    const id = `${SLUG[p]}-m${m}-l${n}`;
    lessons.push({ id, p, lv: Math.ceil(m / 5), m, n, t: `Module ${m}, lesson ${n} (placeholder title)`, min: null, app: null, pre: n > 1 ? [`${SLUG[p]}-m${m}-l${n - 1}`] : [] });
  }
  return { programmes: codes.map((code) => ({ code, name: code, levels: [1, 2, 3, 4, 5].map((level) => ({ level, name: levelName(level), hours: null, project: null })) })), lessons };
}

export const CURRICULUM: Source & { real_titles: boolean } = local ? { ...local, real_titles: true } : { ...placeholder(), real_titles: false };
export const curriculumLesson = (id: string) => CURRICULUM.lessons.find((l) => l.id === id);
export const programmeLessons = (p: ProgrammeCode) => CURRICULUM.lessons.filter((l) => l.p === p);
