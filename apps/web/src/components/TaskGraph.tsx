import dagre from "@dagrejs/dagre";
import type { TaskStatus } from "@pipeline/shared";
import {
  Background,
  Controls,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";
import { StatusBadge } from "./Status.tsx";

export interface GraphTask {
  id: string;
  name: string;
  dependsOn: string[];
  status?: TaskStatus;
}

type TaskNode = Node<{ name: string; status?: TaskStatus }, "task">;

const NODE = { width: 180, height: 56 };
const FIT = { maxZoom: 1, padding: 0.15 };
const nodeTypes = { task: TaskNodeView };

function TaskNodeView({ data }: NodeProps<TaskNode>) {
  return (
    <div className="task-node" data-status={data.status} title={data.name}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="task-node-name">{data.name || "Unnamed task"}</span>
      {data.status && <StatusBadge status={data.status} />}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

function layout(tasks: GraphTask[]): { nodes: TaskNode[]; edges: Edge[] } {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 24, ranksep: 64 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const task of tasks) graph.setNode(task.id, { ...NODE });

  const edges = tasks.flatMap((task) =>
    task.dependsOn.map((source): Edge => {
      graph.setEdge(source, task.id);
      return {
        id: JSON.stringify([source, task.id]),
        source,
        target: task.id,
        animated: task.status === "running",
      };
    }),
  );
  dagre.layout(graph);

  const nodes = tasks.map((task): TaskNode => {
    const { x, y } = graph.node(task.id);
    return {
      id: task.id,
      type: "task",
      position: { x: x - NODE.width / 2, y: y - NODE.height / 2 },
      ...NODE,
      data: { name: task.name, status: task.status },
    };
  });
  return { nodes, edges };
}

/** Read-only drawing of the dependency graph. The same facts are always also shown as text. */
export function TaskGraph({ tasks }: { tasks: GraphTask[] }) {
  return (
    <ReactFlowProvider>
      <Canvas tasks={tasks} />
    </ReactFlowProvider>
  );
}

function Canvas({ tasks }: { tasks: GraphTask[] }) {
  const { nodes, edges } = useMemo(() => layout(tasks), [tasks]);
  const { fitView } = useReactFlow();

  const container = useRef<HTMLDivElement>(null);

  // Refit when the graph or its container changes shape, but not on status
  // updates, which would undo the user's panning.
  const shape = JSON.stringify(tasks.map((task) => [task.id, task.dependsOn]));
  useEffect(() => {
    let frame = 0;
    // Also fires once on observe, which covers the change of shape.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void fitView(FIT));
    });
    observer.observe(container.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [shape, fitView]);

  return (
    <div className="graph" ref={container}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={FIT}
        minZoom={0.1}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
