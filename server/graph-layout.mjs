/**
 * Place nodes in directed layers using a topological traversal.
 * Back-edges/cycles and very long linear graphs use a compact grid fallback.
 * Geometry is independent of rendering, so the nodes remain ordinary CRDT objects.
 */
export function layoutGraph(nodes, rawEdges, originX, originY) {
  const edges = rawEdges.filter(
    (e) =>
      Array.isArray(e) &&
      Number.isInteger(e[0]) &&
      Number.isInteger(e[1]) &&
      e[0] >= 0 &&
      e[1] >= 0 &&
      e[0] < nodes.length &&
      e[1] < nodes.length &&
      e[0] !== e[1],
  );
  const indegree = nodes.map(() => 0),
    levels = nodes.map(() => 0);
  const adjacent = nodes.map(() => []);
  for (const [a, b] of edges) {
    indegree[b]++;
    adjacent[a].push(b);
  }
  const queue = indegree.flatMap((degree, index) => (degree === 0 ? [index] : []));
  let visited = 0;
  while (queue.length) {
    const from = queue.shift();
    visited++;
    for (const to of adjacent[from]) {
      levels[to] = Math.max(levels[to], levels[from] + 1);
      if (--indegree[to] === 0) queue.push(to);
    }
  }
  const maxLevel = Math.max(0, ...levels);
  if (visited !== nodes.length || maxLevel > 7 || maxLevel === 0) {
    return {
      edges,
      positions: nodes.map((_, i) => ({
        x: originX + Math.floor(i / 3) * 280,
        y: originY + (i % 3) * 150,
      })),
    };
  }
  const columns = Array.from({ length: maxLevel + 1 }, () => []);
  levels.forEach((level, i) => columns[level].push(i));
  const height = Math.max(...columns.map((c) => c.length));
  const positions = nodes.map(() => ({ x: originX, y: originY }));
  columns.forEach((column, i) =>
    column.forEach((node, j) => {
      positions[node] = {
        x: originX + i * 300,
        y: originY + (height - column.length) * 75 + j * 150,
      };
    }),
  );
  return { edges, positions };
}
