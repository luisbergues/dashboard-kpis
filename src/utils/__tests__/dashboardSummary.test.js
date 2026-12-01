import { describe, it, expect } from 'vitest';
import { stageOf, computeDashboardCounts, projectsInCheck, buildDashboardSummary } from '../dashboardSummary';

const projects = [
  { so: '1', status: 'CHECK', eng: 'Luis' },
  { so: '2', status: 'Check', eng: 'Andres' },
  { so: '3', status: 'REVIEW', eng: 'Julieta' },
  { so: '4', status: 'ENGINEERING', eng: 'Luis' },
  { so: '5', status: 'ON HOLD', eng: 'Luis' },
  { so: '6', status: '', eng: '' },
];

describe('dashboardSummary', () => {
  it('clasifica ENG CHECK como Check, no Engineering', () => {
    expect(stageOf('ENG CHECK')).toBe('check');
    expect(stageOf(undefined)).toBe('other');
  });

  it('cuenta por etapa y separa On Hold de activos', () => {
    const c = computeDashboardCounts(projects, 4);
    expect(c).toMatchObject({ active: 5, onHold: 1, check: 2, review: 1, engineering: 1, completedThisWeek: 4 });
    // Solo quien tiene un proyecto en Review, no todos los ingenieros.
    expect(c.reviewEngineers).toEqual(['Julieta']);
  });

  it('lista todos los proyectos en Check', () => {
    expect(projectsInCheck(projects).map(p => p.so)).toEqual(['1', '2']);
  });

  it('el texto usa los conteos tal cual y no inventa completados', () => {
    const c = computeDashboardCounts(projects, null);
    const en = buildDashboardSummary(c, 'en');
    expect(en.executive).toContain('2 in Check');
    expect(en.weekly).toContain('no data yet');
    expect(en.weekly).toContain('Julieta');
    expect(en.weekly).not.toContain('Andres');
    expect(buildDashboardSummary({ ...c, reviewEngineers: [] }, 'es').weekly).toContain('No hay proyectos en Review');
  });
});
