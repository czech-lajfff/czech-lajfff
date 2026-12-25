import { describe, expect, it } from 'vitest';
import { FIXED_PARKOUR_COURSES, buildFixedParkourCourse } from './parkourCourses';
import { validateParkourCourse } from './parkourCode';

describe('městské parkourové trasy', () => {
  it('nabízí právě čtyři samostatné doložené trasy a každou lze projít v daném směru', () => {
    expect(FIXED_PARKOUR_COURSES.map(course => course.id)).toEqual([
      'letna-promenada', 'naplavka-schody', 'vysehrad-hradbami', 'kampa-schody',
    ]);
    expect(new Set(FIXED_PARKOUR_COURSES.map(course => course.id)).size).toBe(4);
    for (const definition of FIXED_PARKOUR_COURSES) {
      const course = buildFixedParkourCourse(definition, () => 10);
      expect(course.gates.length).toBeGreaterThanOrEqual(3);
      expect(validateParkourCourse(course)).toBeNull();
    }
  });
});
