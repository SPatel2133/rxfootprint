import { Source } from "./ui";

const SIDDIQUE_URL = "https://doi.org/10.1007/s40572-026-00565-3";

/** Lines are broken by hand: SVG text does not wrap. `held` says what this site holds for the step. */
interface Step {
  title: string[];
  body: string[];
  held: string;
}

const STAGES: Step[] = [
  { title: ["API manufacturing"], body: ["Synthesis or fermentation,", "then formulation"], held: "FDA labels and registrations" },
  { title: ["Effluent containing API"], body: ["Washing, spills and", "process losses"], held: "No factory measurements" },
  { title: ["Inadequate CETP /", "WWTP treatment"], body: ["Not designed to remove", "every antibiotic"], held: "US permits, no antibiotics" },
  { title: ["Surface water, ground-", "water and sediment"], body: ["Rivers, lakes, wells", "and the beds below them"], held: "Published regional studies" },
];

const IMPACTS: Step[] = [
  { title: ["AMR selection"], body: ["Resistant bacteria survive", "and pass on their genes"], held: "Target: PNECres" },
  { title: ["Ecological toxicity"], body: ["Harm to algae, invertebrates", "and fish"], held: "Target: PNECeco" },
  { title: ["Human exposure"], body: ["Through drinking water,", "food and direct contact"], held: "No target on this site" },
];

function Box({ x, y, w, h, step, n }: { x: number; y: number; w: number; h: number; step: Step; n?: number }) {
  const left = x + 16;
  const bodyTop = y + 30 + step.title.length * 20;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} className={n ? "fill-canvas stroke-ink" : "fill-surface stroke-line-strong"} strokeWidth={1.25} />
      <text className="fill-ink text-[16px] font-semibold">
        {step.title.map((t, i) => (
          <tspan key={t} x={left} y={y + 28 + i * 20}>
            {n && i === 0 ? `${n}  ${t}` : t}
          </tspan>
        ))}
      </text>
      <text className="fill-ink-2 text-[13.5px]">
        {step.body.map((t, i) => (
          <tspan key={t} x={left} y={bodyTop + i * 18}>
            {t}
          </tspan>
        ))}
      </text>
      <line x1={left} x2={x + w - 16} y1={y + h - 34} y2={y + h - 34} className="stroke-line" />
      <text x={left} y={y + h - 13} className="fill-ink text-[13px] font-medium">
        {step.held}
      </text>
    </g>
  );
}

/** Each drawing needs its own arrowhead: one that belongs to a hidden SVG does not render. */
type Layout = "wide" | "tall";

function Arrow({ d, layout }: { d: string; layout: Layout }) {
  return <path d={d} className="fill-none stroke-ink" strokeWidth={1.5} markerEnd={`url(#pathway-arrow-${layout})`} />;
}

const Head = ({ layout }: { layout: Layout }) => (
  <defs>
    <marker id={`pathway-arrow-${layout}`} viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto">
      <path d="M0,0.5 L7,4 L0,7.5 Z" className="fill-ink" />
    </marker>
  </defs>
);

/** Four stages across, then three outcomes. */
function Wide() {
  const w = 244;
  const gap = 41;
  const h = 146;
  const iw = 338;
  const igap = (1100 - 3 * iw) / 2;
  const x = (i: number) => 1 + i * (w + gap);
  const ix = (i: number) => 1 + i * (iw + igap);
  const bus = 184;
  const from = x(3) + w / 2;
  return (
    <svg viewBox="0 0 1102 354" className="hidden h-auto w-full lg:block" aria-hidden="true">
      <Head layout="wide" />
      {STAGES.map((s, i) => (
        <Box key={s.held} x={x(i)} y={1} w={w} h={h} step={s} />
      ))}
      {[0, 1, 2].map((i) => (
        <Arrow key={i} layout="wide" d={`M${x(i) + w + 4},${h / 2} H${x(i + 1) - 4}`} />
      ))}
      <path d={`M${from},${h + 4} V${bus} H${ix(0) + iw / 2}`} className="fill-none stroke-ink" strokeWidth={1.5} />
      {IMPACTS.map((s, i) => (
        <g key={s.held}>
          <Arrow layout="wide" d={`M${ix(i) + iw / 2},${bus} V218`} />
          <Box x={ix(i)} y={223} w={iw} h={130} step={s} n={i + 1} />
        </g>
      ))}
    </svg>
  );
}

/** The same chain top to bottom, so the text stays readable on a phone. */
function Tall() {
  const w = 338;
  const h = 138;
  const gap = 34;
  const y = (i: number) => 1 + i * (h + gap);
  const start = y(4) - 6;
  const iy = (i: number) => start + 24 + i * 144;
  return (
    <svg viewBox={`0 0 340 ${iy(2) + 132}`} className="mx-auto block h-auto w-full max-w-[420px] lg:hidden" aria-hidden="true">
      <Head layout="tall" />
      {STAGES.map((s, i) => (
        <g key={s.held}>
          <Box x={1} y={y(i)} w={w} h={h} step={s} />
          {i < 3 && <Arrow layout="tall" d={`M170,${y(i) + h + 4} V${y(i + 1) - 4}`} />}
        </g>
      ))}
      <path d={`M10,${y(3) + h + 4} V${iy(2) + 65}`} className="fill-none stroke-ink" strokeWidth={1.5} />
      {IMPACTS.map((s, i) => (
        <g key={s.held}>
          <Arrow layout="tall" d={`M10,${iy(i) + 65} H36`} />
          <Box x={41} y={iy(i)} w={298} h={130} step={s} n={i + 1} />
        </g>
      ))}
    </svg>
  );
}

export function PathwayDiagram() {
  return (
    <section id="pathway" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">How a factory’s wastewater can reach people</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        The last line in each box says what this site holds for that step. The public record is thinnest at the second one, where
        a measurement would matter most.
      </p>
      <figure className="mt-6">
        <div role="img" aria-labelledby="pathway-text">
          <Wide />
          <Tall />
        </div>
        <p id="pathway-text" className="sr-only">
          Pathway diagram. {STAGES.map((s) => s.title.join(" ").replace("ground- water", "groundwater")).join(", which leads to ")}, which leads to three
          outcomes: {IMPACTS.map((s, i) => `${i + 1}, ${s.title.join(" ")}`).join("; ")}.
        </p>
        <figcaption className="mt-4 max-w-[80ch] text-sm text-ink-2">
          Our drawing of the pathway from manufacturing clusters in India to health effects, after{" "}
          <Source href={SIDDIQUE_URL}>Siddique et al. (2026), Current Environmental Health Reports</Source>. The notes on what this
          site holds are ours. Factories are one source among several: sewage, hospitals and livestock also release antibiotics.
        </figcaption>
      </figure>
    </section>
  );
}
