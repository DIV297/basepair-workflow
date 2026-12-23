export interface GraphNode {
  name: string;
  dependsOn: string[];
}

/**
 * Returns the tasks forming one dependency cycle, in order and with the first
 * task repeated at the end (`[a, b, a]`), or null when the graph is acyclic.
 * Dependencies on unknown tasks are ignored; they are reported separately.
 */
export function findCycle(nodes: GraphNode[]): string[] | null {
  const dependencies = new Map(nodes.map((node) => [node.name, node.dependsOn]));
  const done = new Set<string>();
  const path: string[] = [];

  function visit(name: string): string[] | null {
    if (done.has(name)) return null;
    const seenAt = path.indexOf(name);
    if (seenAt !== -1) return [...path.slice(seenAt), name];

    path.push(name);
    for (const dependency of dependencies.get(name) ?? []) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    done.add(name);
    return null;
  }

  for (const node of nodes) {
    const cycle = visit(node.name);
    if (cycle) return cycle;
  }
  return null;
}
