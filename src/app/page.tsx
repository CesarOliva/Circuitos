import { Fragment, type CSSProperties } from "react";
import Link from "next/link";
import { Reveal } from "@/components/landing/reveal";
import { IntroScreen } from "@/components/landing/intro-screen";
import HeroCircuit3D from "@/components/landing/hero-circuit-3d";
import { HowItWorks } from "@/components/landing/how-it-works";
import { CtaZoom } from "@/components/landing/cta-zoom";
import "@/components/landing/landing.css";

const HERO_LINES: Array<Array<{ word: string; accent?: boolean }>> = [
  [{ word: "Arma," }, { word: "simula" }],
  [{ word: "y" }, { word: "entiende", accent: true }, { word: "tus" }],
  [{ word: "circuitos." }],
];
const HERO_WORDS = HERO_LINES.flat();
// Posición de la primera letra de cada palabra en la frase, para escalonar las letras con --i.
const HERO_STARTS = HERO_WORDS.map(
  (_, index) => HERO_WORDS.slice(0, index).map((item) => item.word).join(" ").length + (index ? 1 : 0),
);

export default function Home() {
  let wordCursor = 0;
  return (
    <>
      <IntroScreen />

      <main className="landing">
        <section className="hero">
          <div className="hero-copy">
            <h1 aria-label="Arma, simula y entiende tus circuitos.">
              {HERO_LINES.map((line, lineIndex) => (
                <span
                  key={lineIndex}
                  className={`hero-line${lineIndex > 0 ? " hero-line-overlap" : ""}`}
                >
                  {line.map((item, idx) => {
                    const globalIndex = wordCursor++;
                    return (
                      <Fragment key={item.word}>
                        <span className={`hw${item.accent ? " hero-accent" : ""}`} aria-hidden="true">
                          {[...item.word].map((letter, position) => (
                            <span
                              key={position}
                              style={{ "--i": HERO_STARTS[globalIndex] + position } as CSSProperties}
                            >
                              {letter}
                            </span>
                          ))}
                        </span>
                        {idx < line.length - 1 ? " " : null}
                      </Fragment>
                    );
                  })}
                </span>
              ))}
            </h1>
            <p className="hero-lead">
              Coloca componentes en la protoboard, cablea y mira el circuito funcionar al instante.
            </p>
            <div className="hero-ctas">
              <Link className="cta-primary" href="/simulador">
                <span aria-hidden="true">▶</span> Abrir el simulador
              </Link>
              <Link className="cta-secondary" href="/componentes">
                Ver los componentes
              </Link>
            </div>
          </div>
          <HeroCircuit3D />
        </section>

      </main>

      <div className="landing">
        <Reveal>
          <section className="features" aria-label="Secciones del sitio">
            <h2>Elige el modo de laboratorio que quieras</h2>
            <div className="features-grid">
              <Link className="spotlight feature-card" href="/simulador">
                <span className="fv fv-sim" aria-hidden="true">
                  <svg viewBox="0 0 180 120">
                    <path className="sim-wire" pathLength="1" d="M25 34 V20 H150 V48" />
                    <path className="sim-wire" pathLength="1" d="M25 80 V100 H150 V72" />
                    <rect className="sim-battery" x="12" y="40" width="26" height="40" rx="4" />
                    <rect className="sim-battery-cap" x="20" y="34" width="10" height="6" rx="2" />
                    <text className="sim-label" x="25" y="63" textAnchor="middle">+</text>
                    <text className="sim-label" x="25" y="114" textAnchor="middle">9 V</text>
                    <circle className="sim-led-glow" cx="150" cy="60" r="22" />
                    <circle className="sim-led-body" cx="150" cy="60" r="11" />
                    <circle className="sim-led-on" cx="150" cy="60" r="11" />
                    <path className="sim-led-symbol" d="M144 54 H156 L150 65 Z M144 67 H156" />
                  </svg>
                </span>
                <span className="feature-head">
                  <span className="feature-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path pathLength="1" d="M3 12h4l1.6-4 2.8 8 1.6-4H21" />
                    </svg>
                  </span>
                  <h3>Simulador</h3>
                </span>
                <p>
                  Arrastra componentes a la protoboard, conéctalos con cables y pulsa Simular para ver el circuito
                  funcionando.
                </p>
                <span className="feature-go">Abrir el simulador →</span>
              </Link>
              <Link className="spotlight feature-card" href="/componentes">
                <span className="fv fv-comp" aria-hidden="true">
                  <span className="carousel">
                    <span style={{ "--i": 0 } as CSSProperties}>R</span>
                    <span style={{ "--i": 1 } as CSSProperties}>C</span>
                    <span style={{ "--i": 2 } as CSSProperties}>L</span>
                    <span style={{ "--i": 3 } as CSSProperties}>LED</span>
                  </span>
                </span>
                <span className="feature-head">
                  <span className="feature-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect pathLength="1" x="3.5" y="3.5" width="7" height="7" rx="1.5" />
                      <rect pathLength="1" x="13.5" y="3.5" width="7" height="7" rx="1.5" />
                      <rect pathLength="1" x="3.5" y="13.5" width="7" height="7" rx="1.5" />
                      <rect pathLength="1" x="13.5" y="13.5" width="7" height="7" rx="1.5" />
                    </svg>
                  </span>
                  <h3>Componentes</h3>
                </span>
                <p>
                  Explora los modelos 2D de componentes y placas. Identifica sus terminales y consulta la ficha técnica de cada uno.
                </p>
                <span className="feature-go">Ver la galería →</span>
              </Link>
              <Link className="spotlight feature-card" href="/componentes/3d">
                <span className="fv fv-3d" aria-hidden="true">
                  <span className="cube">
                    <span />
                    <span />
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                </span>
                <span className="feature-head">
                  <span className="feature-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path pathLength="1" d="M12 2.8 20.2 7.4v9.2L12 21.2 3.8 16.6V7.4Z" />
                      <path pathLength="1" d="M3.8 7.4 12 12l8.2-4.6M12 12v9.2" />
                    </svg>
                  </span>
                  <h3>En 3D</h3>
                </span>
                <p>
                  Gira cada componente en 3D con el mouse y acércate para ver sus terminales.
                </p>
                <span className="feature-go">Girar los modelos →</span>
              </Link>
              <Link className="spotlight feature-card" href="/simulador">
                <span className="fv fv-tutorial" aria-hidden="true">
                  <svg viewBox="0 0 180 120" fill="none">
                    <path className="tutorial-line" d="M38 30h104M38 60h104M38 90h104" />
                    <circle className="tutorial-step" cx="38" cy="30" r="12" /><circle className="tutorial-step" cx="38" cy="60" r="12" /><circle className="tutorial-step" cx="38" cy="90" r="12" />
                    <path className="tutorial-check" d="m33 30 4 4 7-8m-11 34 4 4 7-8m-11 34 4 4 7-8" />
                    <rect className="tutorial-part" x="91" y="22" width="28" height="16" rx="4" /><path className="tutorial-wire" d="M119 30h18" />
                    <rect className="tutorial-part" x="91" y="52" width="40" height="16" rx="4" /><path className="tutorial-wire" d="M131 60h6" />
                    <rect className="tutorial-part" x="91" y="82" width="50" height="16" rx="4" /><path className="tutorial-wire" d="M141 90h-4" />
                  </svg>
                </span>
                <span className="feature-head">
                  <span className="feature-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M7 3.5h8l4 4v13H7z" /><path d="M15 3.5v5h4M10 13h6M10 17h6" />
                    </svg>
                  </span>
                  <h3>Tutoriales</h3>
                </span>
                <p>Aprende a armar circuitos con ejemplos guiados paso a paso, con o sin protoboard, directamente en el simulador.</p>
                <span className="feature-go">Explorar tutoriales →</span>
              </Link>
              {/* <Link className="spotlight feature-card" href="/componentes/fallos">
                <span className="fv fv-fault" aria-hidden="true">
                  <svg viewBox="0 0 80 70">
                    <path className="fault-tri" d="M40 6 L74 64 H6 Z" />
                    <path className="fault-crack" pathLength="1" d="M36 30 L42 40 L37 48 L44 60" />
                  </svg>
                </span>
                <span className="feature-head">
                  <span className="feature-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path pathLength="1" d="M12 3.2 22 20H2Z" />
                      <path pathLength="1" d="M12 9.5v5M12 17.4v.2" />
                    </svg>
                  </span>
                  <h3>Fallos</h3>
                </span>
                <p>
                  Los modos de fallo de las fichas técnicas, dibujados sobre la pieza: una patilla cortada, un puente de
                  cobre, una grieta, una señal irregular o el cuerpo quemado.
                </p>
                <span className="feature-go">Estudiar los fallos →</span>
              </Link> */}
            </div>
          </section>
        </Reveal>
      </div>

      <HowItWorks />

      <CtaZoom />
    </>
  );
}
