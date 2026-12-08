import type { Part } from "@/components/playground-circuit";
import { PartPicture } from "@/components/part-picture";

const boardFrame = 520;

function previewFrame(parts: Pick<Part, "kind" | "x" | "y">[]) {
  const board = parts.find(part => part.kind === "breadboard");
  if (board) {
    return `${board.x - boardFrame / 2} ${board.y - boardFrame / 2} ${boardFrame} ${boardFrame}`;
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { x, y } of parts) {
    left = Math.min(left, x - 52);
    top = Math.min(top, y - 52);
    right = Math.max(right, x + 52);
    bottom = Math.max(bottom, y + 52);
  }
  return `${left} ${top} ${right - left} ${bottom - top}`;
}

export function ProjectPreview({ parts }: { parts: Part[] }) {
  const previewParts: Pick<Part, "id" | "kind" | "x" | "y" | "rotation" | "vertical">[] = parts.length
    ? parts
    : [{ id: "preview-board", kind: "breadboard", x: 0, y: 0, rotation: 0 }];
  const boards = previewParts.filter(part => part.kind === "breadboard");
  const components = previewParts.filter(part => part.kind !== "breadboard");

  return (
    <svg viewBox={previewFrame(previewParts)} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {[...boards, ...components].map(part => {
        const breadboard = part.kind === "breadboard";
        const size = breadboard ? 460 : 88;
        const rotation = part.rotation || Number(Boolean(part.vertical));
        // The centre of the board drawing is half a unit below the centre of its 48-unit frame.
        const pictureY = breadboard ? -size * 24.5 / 48 : -size / 2;
        return (
          <g key={part.id} transform={`translate(${part.x} ${part.y}) rotate(${rotation * 90})`}>
            <foreignObject x={-size / 2} y={pictureY} width={size} height={size}>
              <PartPicture kind={part.kind} />
            </foreignObject>
          </g>
        );
      })}
    </svg>
  );
}
