/**
 * The coal plate that opens the home page: the question and the search box on the
 * left, the globe on the right. The prerendered page and the live one both draw
 * it, so nothing moves when the search takes over. While a search is under way
 * it shrinks to the title and the box, which leaves the screen to the results.
 */
export function HomePlate({ children, globe }: { children: React.ReactNode; globe: React.ReactNode }) {
  return (
    <div className="on-obsidian">
      <div className="shell grid items-center gap-x-10 gap-y-5 pt-5 pb-5 group-has-data-searching/home:block group-has-data-searching/home:pt-3 group-has-data-searching/home:pb-1 sm:pt-8 sm:group-has-data-searching/home:pt-5 sm:group-has-data-searching/home:pb-3 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        <div className="min-w-0">
          <p className="kicker text-press group-has-data-searching/home:hidden">US prescription supply chains</p>
          <h1 className="mt-2 max-w-[16ch] text-[clamp(30px,8.6vw,34px)] leading-[1.08] group-has-data-searching/home:mt-0 group-has-data-searching/home:max-w-none group-has-data-searching/home:text-lg sm:text-[46px] sm:group-has-data-searching/home:text-2xl xl:text-[54px]">
            Who made the medicine in your cabinet?
          </h1>
          <p className="mt-3 max-w-[46ch] text-[15px] leading-normal text-ink-2 group-has-data-searching/home:hidden sm:text-base">
            Look up a US prescription drug to see which factories FDA data links to it, and where the public record stops.
          </p>
          {children}
        </div>
        <div className="min-w-0 group-has-data-searching/home:hidden">
          <div className="h-[300px] sm:h-[400px] lg:h-[480px]">{globe}</div>
          <div className="mt-2 border-t border-line pt-2 text-ink-2">
            <p className="kicker text-[10px] leading-4">Natural Earth · Mapped FDA sites · Drag to rotate</p>
            <p className="mt-0.5 text-[12.5px] leading-[18px]">Dashed arcs join linked sites abroad to a point in the US. They are not shipping routes.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The knife edge between coal and paper, and the two columns that open the paper: one specimen, and the whole record. */
export function PaperBand({ specimen, record }: { specimen: React.ReactNode; record: React.ReactNode }) {
  return (
    <div className="shell grid gap-x-7 gap-y-9 pt-7 pb-10 sm:pt-9 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
      {/* The record beside it is longer, so the specimen stays in view while that scrolls. */}
      <div className="min-w-0 self-start lg:sticky lg:top-20">{specimen}</div>
      <div className="min-w-0 border-t border-line pt-7 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">{record}</div>
    </div>
  );
}
