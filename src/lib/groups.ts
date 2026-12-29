// Which muscle group each logged exercise counts towards: its group in the programme, or a guess
// from its name for exercises logged outside it.
import { DAY_LIST, itemGroup, type Group, type Programme } from "./programme";

/** Words in an exercise's name that give away its group, checked in order. */
const GUESSES: [RegExp, Group][] = [
  [/plank|crunch|\babs?\b|sit-?up|leg raise|hollow|ab wheel|pallof|russian twist|core/i, "core"],
  [/squat|lunge|leg press|leg curl|leg ext|deadlift|\brdl\b|hip thrust|calf|step-?up|glute|hamstring|quad/i, "legs"],
  [/row|pull|chin|lat |lats|pulldown|pullover|curl|face pull|shrug|rear delt/i, "pull"],
  [/press|bench|push|dip|fly|flye|raise|tricep|skull|extension|ohp/i, "push"],
];

/** Exercise names (lower case) to their group, from the programme. */
export function programmeGroups(programme: Programme): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const day of DAY_LIST) {
    for (const item of programme[day]) {
      const g = itemGroup(item);
      if (g && !out.has(item.name.toLowerCase())) out.set(item.name.toLowerCase(), g);
    }
  }
  return out;
}

export function groupOf(exercise: string, known: Map<string, Group>): Group | null {
  const name = exercise.trim().toLowerCase();
  return known.get(name) ?? GUESSES.find(([re]) => re.test(name))?.[1] ?? null;
}
