/**
 * Deterministic Interleaved Practice Shuffler (Section 18).
 * Round-robins questions across distinct topics/lectures so consecutive questions
 * test different concepts, forcing active discrimination of which method applies.
 */
export function interleaveQuestionsByTopic<T extends { topic: string }>(
  items: T[],
  limit: number
): T[] {
  if (items.length === 0 || limit <= 0) return [];

  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.topic.trim().toLowerCase() || "general";
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  // Sort buckets largest-first so well-covered topics interleave evenly
  const queues = Array.from(groups.values()).sort((a, b) => b.length - a.length);
  const result: T[] = [];

  while (result.length < limit) {
    let addedInRound = false;
    for (const q of queues) {
      if (result.length >= limit) break;
      const next = q.shift();
      if (next) {
        result.push(next);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
  }

  return result;
}
