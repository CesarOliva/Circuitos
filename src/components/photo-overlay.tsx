import type { SamResult } from "./photo-import";

const COLORS: Record<string, string> = {
  resistor: "#e0a030", led: "#e5484d", capacitor: "#3e8fdf", ic: "#8e4ec6", diode: "#30a46c",
};

// La foto original con la segmentación de SAM 3 dibujada encima: contorno, tipo y confianza de cada componente.
export function PhotoOverlay({ url, sam }: { url: string; sam: SamResult | null }) {
  if (!sam) {
    return <div className="photo-overlay"><img src={url} alt="Foto importada" className="photo-overlay-plain" />
      <p className="photo-overlay-note">No hay segmentación de SAM para esta foto.</p></div>;
  }
  const { width, height } = sam.image;
  const font = Math.max(12, width / 70);
  return <div className="photo-overlay">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Foto con los componentes segmentados">
      <image href={url} width={width} height={height} />
      {sam.components.map(item => {
        const color = COLORS[item.type] ?? "#8a8f98";
        const [x, y, w, h] = item.bbox;
        const confidence = item.type_confidence ?? item.confidence;
        const label = `${item.type} ${Math.round(confidence * 100)} %`;
        const points = item.mask_polygon?.map(([px, py]) => `${px},${py}`).join(" ");
        return <g key={item.id}>
          {points ? <polygon points={points} fill={color} fillOpacity={0.28} stroke={color} strokeWidth={font / 6} />
            : <rect x={x} y={y} width={w} height={h} fill="none" stroke={color} strokeWidth={font / 6} />}
          <rect x={x} y={Math.max(0, y - font * 1.4)} width={label.length * font * 0.58 + font * 0.6} height={font * 1.4} fill={color} />
          <text x={x + font * 0.3} y={Math.max(0, y - font * 1.4) + font * 1.05} fontSize={font} fill="#fff" fontFamily="system-ui, sans-serif">{label}</text>
        </g>;
      })}
    </svg>
  </div>;
}