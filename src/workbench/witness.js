import { isDeepStrictEqual } from "node:util";

// replay returns the first mismatch signature without absolute cycle/time,
// null for success, and throws for infrastructure or compilation failures.
export async function reduceWitness(sequence, replay, { budget = 128 } = {}) {
  if (
    !Array.isArray(sequence) ||
    sequence.length < 2 ||
    !Number.isSafeInteger(budget) ||
    budget < 2 ||
    budget > 1024
  )
    throw Error("Expected reset, stimuli and a finite replay budget");
  let steps = sequence.slice(),
    calls = 1;
  const first = await replay(steps);
  if (!first?.check || first.expected == null || first.actual == null)
    throw Error("Missing first mismatch");
  let i = 1;
  while (i < steps.length && calls < budget - 1) {
    if (steps[i].reset) {
      i++;
      continue;
    }
    const reduced = steps.toSpliced(i, 1);
    calls++;
    if (isDeepStrictEqual(await replay(reduced), first)) steps = reduced;
    else i++;
  }
  if (!isDeepStrictEqual(await replay(steps), first))
    throw Error("Unstable witness");
  return { steps, first, calls: calls + 1, exhausted: i < steps.length };
}
