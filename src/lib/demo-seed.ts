import type { CanvasDoc } from "./canvas";

const note = (id: string, x: number, y: number, text: string, extra: object = {}) => ({
  id,
  type: "text" as const,
  text,
  x,
  y,
  width: 260,
  height: 140,
  ...extra,
});

export const DEMO_SEED: { id: string; doc: CanvasDoc }[] = [
  {
    id: "welcome",
    doc: {
      name: "Welcome to crow",
      nodes: [
        note("intro", 0, 0, "# crow\nA canvas for research notes. This demo saves everything in **your browser**.", { width: 300, height: 120 }),
        note("make", 380, -60, "**Make notes**\n- Double-click empty space\n- Paste a link or image"),
        note("link", 380, 120, "**Connect notes**\n\nDrag from a dot on a note's edge to another note."),
        note("move", 0, 200, "**Move around**\n- Drag or scroll to pan\n- ⌘ + scroll or pinch to zoom\n- Shift-drag to select many"),
        note("todo", 760, 30, "**Todo lists work too**\n- [x] try the demo\n- [ ] drop an image here\n- [ ] open **?** for all shortcuts", { height: 150 }),
      ],
      edges: [
        { id: "e1", fromNode: "intro", toNode: "make", fromSide: "right", toSide: "left" },
        { id: "e2", fromNode: "intro", toNode: "link", fromSide: "right", toSide: "left" },
        { id: "e3", fromNode: "intro", toNode: "move", fromSide: "bottom", toSide: "top" },
        { id: "e4", fromNode: "link", toNode: "todo", fromSide: "right", toSide: "left", label: "then" },
      ],
    },
  },
  {
    id: "reading-list",
    doc: {
      name: "Reading list",
      nodes: [
        note("crdt", 0, 0, "## Local-first software\nApps that keep working offline and sync later."),
        note("canvas", 340, 0, "## JSON Canvas\nAn open file format for infinite canvas data. crow saves boards in it."),
        note("why", 170, 220, "Both ideas shape how crow and sparrow store data.", { height: 100 }),
      ],
      edges: [
        { id: "r1", fromNode: "crdt", toNode: "why", fromSide: "bottom", toSide: "top" },
        { id: "r2", fromNode: "canvas", toNode: "why", fromSide: "bottom", toSide: "top" },
      ],
    },
  },
];
