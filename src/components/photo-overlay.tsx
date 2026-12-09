import Image from "next/image";
import { complementaryDetections, MIN_CONFIDENCE, overlapsWire, type PhotoAnalysis, type SamResult } from "./photo-import";

const COLORS: Record<string, string> = {
  resistor: "#e0a030", led: "#e5484d", capacitor: "#3e8fdf", ic: "#8e4ec6", diode: "#30a46c",
};

// La foto original con la segmentación de SAM 3 dibujada encima: contorno, tipo y confianza de cada componente.
export function PhotoOverlay({ url, sam, analysis }: { url: string; sam: SamResult | null; analysis: PhotoAnalysis }) {
  const size = sam?.image ?? analysis.image;
  if (!size) {
    return <div className="photo-overlay"><div className="photo-overlay-plain-wrap">
      <Image src={url} alt="Foto importada" fill sizes="100vw" unoptimized className="photo-overlay-plain" />
    </div>
      <p className="photo-overlay-note">No hay segmentación de SAM para esta foto.</p></div>;
  }
  const { width, height } = size;
  const local = sam ? complementaryDetections(sam, analysis) : analysis.components;
  const font = Math.max(12, width / 70);
  return <div className="photo-overlay">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Foto con los componentes segmentados">
      <image href={url} width={width} height={height} />
      {sam?.components.map(item => {
        const wire = overlapsWire(item, sam, analysis);
        const color = wire ? "#8a8f98" : COLORS[item.type] ?? "#8a8f98";
        const [x, y, w, h] = item.bbox;
        const confidence = item.type_confidence ?? item.confidence;
        const lowConfidence = confidence < MIN_CONFIDENCE;
        const label = wire ? "Posible cable · por revisar" : lowConfidence ? `Por revisar · ${item.type}` : `${item.type} ${Math.round(confidence * 100)} %`;
        const outline = item.mask_polygon?.length ? item.mask_polygon : item.boxPolygon;
        const points = outline?.map(([px, py]) => `${px},${py}`).join(" ");
        return <g key={item.id} opacity={lowConfidence ? 0.55 : 1} strokeDasharray={lowConfidence ? `${font / 3} ${font / 4}` : undefined}>
          {points ? <polygon points={points} fill={color} fillOpacity={0.28} stroke={color} strokeWidth={font / 6} />
            : <rect x={x} y={y} width={w} height={h} fill="none" stroke={color} strokeWidth={font / 6} />}
          <rect x={x} y={Math.max(0, y - font * 1.4)} width={label.length * font * 0.58 + font * 0.6} height={font * 1.4} fill={color} />
          <text x={x + font * 0.3} y={Math.max(0, y - font * 1.4) + font * 1.05} fontSize={font} fill="#fff" fontFamily="system-ui, sans-serif">{label}</text>
        </g>;
      })}
      {local.map(({ box, label }, index) => {
        if (!box || !analysis.image) return null;
        const sx = width / analysis.image.width;
        const sy = height / analysis.image.height;
        const [left, top, right, bottom] = box;
        const x = left * sx;
        const y = top * sy;
        const caption = label === "integrated circuit" ? "Posible chip · local"
          : label === "switch" ? "Posible interruptor · local"
          : label === "push button" ? "Posible pulsador · local"
          : `${label} · local`;
        const labelY = Math.max(0, y - font * 1.4);
        return <g key={index}>
          <rect x={x} y={y} width={(right - left) * sx} height={(bottom - top) * sy} fill="none" stroke="#8a5dc7" strokeWidth={font / 6} strokeDasharray={`${font / 3} ${font / 4}`} />
          <rect x={x} y={labelY} width={caption.length * font * 0.6} height={font * 1.4} fill="#643aa2" />
          <text x={x + font * 0.3} y={labelY + font * 1.05} fontSize={font} fill="#fff" fontFamily="system-ui, sans-serif">{caption}</text>
        </g>;
      })}
    </svg>
    <p className="photo-overlay-note">Los contornos punteados marcan propuestas por revisar, incluidas las del analizador local.</p>
  </div>;
}
