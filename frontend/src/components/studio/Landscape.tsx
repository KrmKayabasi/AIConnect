import { memo, useId } from 'react';
import type { Scene } from './studio';

// Deterministic silhouettes keep each skyline stable across renders and theme changes.
const sequence = (count: number) => Array.from({ length: count }, (_, i) => i);
function Pines({
  x,
  y,
  count,
  step,
  scale,
}: {
  x: number;
  y: number;
  count: number;
  step: number;
  scale: number;
}) {
  return (
    <g fill="currentColor">
      {sequence(count).map((i) => (
        <path
          key={i}
          transform={`translate(${x + i * step} ${y}) scale(${scale * (0.48 + ((i * 47) % 17) / 24)})`}
          d="M0 -92l-10 30 5 -2 -11 23 7 -3 -14 26 10 -4 -14 19 25 -4v10h4v-10l24 4 -14 -21 10 5 -15 -27 7 4 -10 -23 5 3Z"
        />
      ))}
    </g>
  );
}

function Alpine() {
  return (
    <>
      <path
        fill="var(--far)"
        d="M0 185L220 72 384 144 498 102 557 146 627 125 713 174 813 138 845 150 934 99 1000 142V224H0Z"
      />
      <path
        fill="var(--ridge)"
        d="M0 57L285 160 422 118 450 119 528 61 553 93 581 106 611 145 632 139 702 189 730 189 835 154 895 109 912 118 972 64 1000 78V229H0Z"
      />
      <path
        fill="var(--snow)"
        d="M426 122L528 61 553 93 581 106 611 145 552 111 533 88 541 114 516 97 485 124 502 91Z M897 109L972 64 1000 78 989 96 974 82 948 118 955 91 916 119Z"
      />
      <path
        fill="var(--middle)"
        d="M0 100L379 134 447 160 494 155 565 174 615 166 716 207H1000V238H0Z"
      />
      <g color="var(--middle)">
        <Pines x={445} y={195} count={30} step={7} scale={0.29} />
      </g>
      <path
        fill="var(--near)"
        d="M0 121Q122 92 338 175T664 220L527 247H0Z M750 221Q785 218 847 180L1000 124V243Z"
      />
      <g color="var(--near)">
        <Pines x={860} y={198} count={28} step={6} scale={0.55} />
        <Pines x={355} y={208} count={28} step={8} scale={0.37} />
      </g>
      <path
        fill="var(--ink)"
        d="M0 242L290 191 560 251 638 261 467 273 841 320H0Z M714 283L840 255 936 212 1000 183V320H669L583 304Z"
      />
      <g color="var(--ink)">
        <Pines x={425} y={252} count={12} step={12} scale={0.83} />
        <Pines x={894} y={244} count={8} step={15} scale={1.18} />
      </g>
      <g transform="translate(797 199)">
        <path fill="var(--ink)" d="M0 57V20L32 0H83L113 23V57Z" />
        <path fill="#4254a1" d="M32 0H83L113 23H61Z" />
        <path
          className="lodge-light"
          fill="#ffd7a3"
          d="M9 26H21V44H9Z M24 26H36V44H24Z M39 26H51V44H39Z M76 31H94V40H76Z"
        />
        <path fill="none" stroke="var(--snow)" strokeWidth="3" d="M-5 23L32 -2 64 23" />
      </g>
    </>
  );
}
function Coast() {
  return (
    <>
      <path
        fill="var(--far)"
        d="M0 99L455 144 568 186 645 193 685 204H0ZM786 204L888 174 1000 160V205Z"
      />
      <path fill="var(--middle)" d="M0 150L364 141 530 193 577 201 618 217H0Z" />
      <g className="sail" transform="translate(627 201)">
        <path fill="white" d="M0 0L21 -46V0ZM24 -38L38 0H24Z" />
        <path fill="var(--ink)" d="M-6 3H43L36 11H2Z" />
      </g>
      <path fill="var(--near)" d="M696 270L736 255 766 223 843 207 902 176 1000 150V320H819Z" />
      <g transform="translate(833 97)">
        <path className="beacon" fill="#fff8ca" opacity=".25" d="M0 0L-350 60 -350 -11Z" />
        <path fill="#faf7f2" d="M-8 12H8L20 119H-20Z" />
        <path fill="#e96563" d="M-10 32H10L13 55H-13Z M-15 76H15L18 96H-18Z" />
        <path fill="#142660" opacity=".32" d="M3 12H8L20 119H4Z" />
        <path fill="var(--ink)" d="M-15 7H15V14H-15ZM-14 -8L0 -21 14 -8Z M-6 118V101H5V118Z" />
        <path stroke="var(--ink)" strokeWidth="3" fill="#ffefaa" d="M-9 -8H9V7H-9Z" />
        <path fill="#ffe1bc" d="M27 87H69V111H27Z" />
        <path fill="#e96563" d="M20 87L36 74H60L75 87Z" />
      </g>
      <path
        fill="var(--ink)"
        d="M0 192L433 229 509 264 623 277 664 320H0ZM702 320L801 268 843 266 899 211 1000 187V320Z"
      />
      <path
        fill="none"
        stroke="var(--snow)"
        strokeWidth="3"
        opacity=".65"
        d="M565 252q22 3 46 0t58 0m-11 34q17 -4 39 -2m-139 -54h24"
      />
    </>
  );
}
function Skyline() {
  return (
    <>
      {[0, 1, 2].map((row) => (
        <g key={row} fill={['var(--far)', 'var(--ridge)', 'var(--near)'][row]}>
          {sequence(25).map((i) => {
            const h = 50 + ((i * 37 + i * i * 7 + row * 41) % 83) + (i === 20 ? 70 : 0);
            return (
              <g key={i} transform={`translate(${i * 43 - 12 + row * 5} ${194 + row * 35 - h})`}>
                <path d={`M0 0H37V${h + 30}H0Z`} />
                <path fill="var(--ink)" opacity=".26" d={`M24 0L43 8V${h + 30}H24Z`} />
                {row > 0 && (
                  <path
                    stroke="#ffdcad"
                    strokeDasharray="7 5 3 8 3 13"
                    strokeDashoffset={i * 7}
                    strokeWidth="4"
                    opacity=".82"
                    d={`M7 10v${h - 22}M17 16v${h - 28}`}
                  />
                )}
              </g>
            );
          })}
        </g>
      ))}
      <path
        fill="var(--ink)"
        d="M0 264L1000 214V240L0 288Z M507 268L523 263V320H507ZM900 235H924V320H900Z"
      />
      <g transform="rotate(-2.85 0 264)">
        <g className="train">
          <rect width="233" height="26" x="0" y="238" rx="12" fill="var(--ink)" />
          <path d="M12 249H225" stroke="#fff5c2" strokeWidth="8" strokeDasharray="12 4" />
        </g>
      </g>
    </>
  );
}

function Balloons() {
  return (
    <>
      <path fill="var(--far)" d="M0 66Q340 31 575 163L804 113 1000 196V320H0Z" />
      <path fill="var(--ridge)" d="M0 108Q290 52 619 191L1000 139V320H0Z" />
      {[
        [498, 87, 0.56],
        [840, 83, 1.18],
        [614, 143, 0.32],
        [758, 150, 0.45],
        [930, 51, 0.32],
      ].map(([x, y, s], i) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
          <g className="airship" style={{ animationDelay: -i + 's' }}>
            <path
              fill={i % 2 ? '#e45163' : '#5a45b2'}
              d="M-9 42C-14 31-44 9-38-18C-30-55 30-55 38-18C44 9 14 31 9 42Z"
            />
            <path fill="#ffdfa5" d="M-7 42C-56-66 56-66 7 42L3 42Q23-120-3 42Z" />
            <path d="M-8 42l3 10h10l3-10M-6 55H6" stroke="var(--ink)" strokeWidth="3" fill="none" />
          </g>
        </g>
      ))}
      <path fill="var(--middle)" d="M0 123L490 151Q700 243 1000 168V320H0Z" />
      {sequence(18).map((i) => (
        <path
          key={i}
          transform={`translate(${378 + 38 * i} ${220 + ((i * 51) % 37)}) scale(${0.5 + ((i * 13) % 7) / 7})`}
          fill="var(--near)"
          d="M-38 34L-9-16L-13-18L1-66L13-23L8-19L43 42Z"
        />
      ))}
      <path fill="var(--ink)" d="M0 187Q515 209 651 280Q883 256 1000 197V320H0Z" />
    </>
  );
}
function Islands() {
  return (
    <>
      <path fill="var(--far)" d="M0 163Q404 92 615 201H0ZM788 201Q863 120 922 180L1000 142V201Z" />
      <path
        fill="var(--near)"
        d="M0 72L371 137Q497 215 614 226H0ZM783 258Q973 193 1000 204V320H748Z"
      />
      <path fill="var(--ink)" d="M0 207Q472 212 668 319L850 258L1000 243V320H0Z" />
      {[
        [534, 259, -0.9],
        [903, 262, 1.22],
        [938, 265, -0.75],
      ].map(([x, y, s]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${s} ${Math.abs(s)})`} fill="var(--ink)">
          <path d="M-8 1Q-9-102-57-128Q-3-105 6 0Z" />
          <g className="frond">
            {[-62, -18, 20, 65, 117, 157, 211].map((a) => (
              <path
                key={a}
                transform={`rotate(${a} -54 -124)`}
                d="M-54-125Q-22-164 14-117Q-5-130-18-128L-20-136L-24-129Z"
              />
            ))}
          </g>
        </g>
      ))}
      <g className="sail">
        <path fill="var(--ink)" d="M679 230h55l-13 10h-30Z" />
        <path fill="#fff3d1" d="M704 191v36h-21ZM708 202l20 25h-20Z" />
      </g>
    </>
  );
}
function Fuji() {
  return (
    <>
      <path fill="var(--ridge)" d="M0 192Q430 212 564 55L611 55Q729 190 970 201V221H0Z" />
      <path
        fill="var(--snow)"
        d="M496 115L564 55L611 55L678 112L627 97L637 119L591 81L562 104L563 90Z"
      />
      <path fill="var(--near)" d="M0 88L523 200L660 222H0ZM674 219L1000 152V227Z" />
      <path fill="var(--ink)" d="M0 176L500 242L726 320L1000 210V320H0Z" />
      <g transform="translate(842 206)" fill="var(--ink)">
        <path d="M-38 40L-23-110H23L38 40Z M-3-112V-177H3V-112Z" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(0 ${-116 + i * 39}) scale(${0.65 + i * 0.14})`}>
            <path d="M0-36Q36-2 75-9L55 6H-55L-75-9Q-36-2 0-36Z" />
            <path stroke="#ffc18d" strokeWidth="13" strokeDasharray="6 6" d="M-20 17H22" />
          </g>
        ))}
      </g>
      <g className="petals" fill="#ffc3d5">
        {sequence(32).map((i) => (
          <ellipse key={i} cx={400 + ((i * 117) % 600)} cy={(i * 89) % 310} rx="4" ry="2" />
        ))}
      </g>
    </>
  );
}
function Wind() {
  return (
    <>
      <path fill="var(--ridge)" d="M0 184Q429 55 735 213L1000 159V320H0Z" />
      <path fill="var(--middle)" d="M0 112Q640 262 1000 126V320H0Z" />
      {[
        [548, 151, 0.57],
        [759, 113, 1.1],
        [920, 144, 0.7],
      ].map(([x, y, k]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
          <path fill="#fff6d8" d="M-3 0H3L6 117H-6Z" />
          <g className="turbine">
            {[0, 120, 240].map((a) => (
              <path key={a} transform={`rotate(${a})`} fill="#fff6d8" d="M-3 0Q-14-27 1-83L3 0Z" />
            ))}
          </g>
          <circle r="6" fill="var(--ink)" />
        </g>
      ))}
      <path fill="var(--near)" d="M0 186Q521 269 1000 186V320H0Z" />
      <path fill="var(--ink)" d="M0 165Q439 212 1000 288V320H0Z" />
      <g fill="#ffda7a">
        {sequence(97).map((i) => (
          <circle key={i} cx={460 + ((i * 157) % 540)} cy={283 + ((i * 37) % 38)} r={1 + (i % 3)} />
        ))}
      </g>
    </>
  );
}
function Bridge() {
  return (
    <>
      <path fill="var(--far)" d="M0 78L540 179L639 201H0ZM760 201L1000 117V201Z" />
      <path fill="var(--near)" d="M0 133L514 242H0ZM820 241L1000 142V280Z" />
      <g stroke="var(--ink)" fill="none">
        <path strokeWidth="5" d="M308 174Q460 166 536 65Q684 252 855 65Q890 128 1000 156" />
        {[536, 855].map((x) => (
          <g key={x} transform={`translate(${x} 0)`} strokeWidth="7">
            <path d="M-10 49L-15 247H15L10 49M-10 73H10M-12 112H12M-12 151H12M-12 210H12" />
          </g>
        ))}
        {sequence(19).map((i) => (
          <path
            strokeWidth="2"
            key={i}
            d={`M${552 + 16 * i} ${66 + (350 * (i + 1) * (19 - i)) / 400}V177`}
          />
        ))}
        <path strokeWidth="11" d="M0 180H1000" />
        <path
          className="car-lights"
          stroke="#ffee9c"
          strokeWidth="4"
          strokeDasharray="6 74 7 18"
          d="M0 172H1000"
        />
      </g>
      <path fill="var(--ink)" d="M0 160L687 320L1000 223V320H0Z" />
    </>
  );
}
function Polar() {
  return (
    <>
      <g className="aurora">
        {sequence(38).map((i) => (
          <path
            key={i}
            fill="none"
            stroke={i % 3 ? '#68fdd9' : '#94baff'}
            opacity=".06"
            strokeWidth="5"
            d={`M0 ${i * 3} Q390 ${180 + i} 585 ${i * 2}T840 ${i * 2 + 48}T1040 ${i * 3}`}
          />
        ))}
      </g>
      <path
        fill="var(--ridge)"
        d="M0 122L446 98L518 133L578 91L690 201H0ZM740 201L919 67L1000 135V201Z"
      />
      <path
        fill="var(--snow)"
        d="M516 152L578 91L636 151L595 129L574 136L583 117ZM850 119L919 67L1000 135L916 103L942 146L891 104Z"
      />
      <g fill="var(--near)">
        <Pines x={390} y={208} count={31} step={7} scale={0.65} />
        <Pines x={820} y={213} count={25} step={9} scale={0.9} />
      </g>
      <path fill="var(--ink)" d="M0 167L604 212L777 320L1000 170V320H0Z" />
      <path fill="var(--snow)" d="M524 228L628 219L681 232H591ZM732 265L853 238L820 266H803Z" />
      <g fill="white" className="snowfall">
        {sequence(68).map((i) => (
          <circle key={i} cx={(i * 191) % 997} cy={((i * 89) % 370) - 50} r={1 + (i % 3)} />
        ))}
      </g>
    </>
  );
}
function Orbit() {
  return (
    <>
      <g className="airship" transform="translate(865 55)">
        <path fill="#1c235f" d="M-70-12h42v24h-42ZM28-12h42v24H28Z" />
        <path
          stroke="#96d6ff"
          strokeWidth="2"
          d="M-70 0H70M-55-12v24M-42-12v24M55-12v24M42-12v24"
        />
        <rect x="-20" y="-17" width="40" height="34" fill="#edf3ff" rx="8" />
        <circle r="10" fill="#5135b7" />
        <path d="M-9 18q10 19 23 0" fill="#ffb47d" />
      </g>
      <path fill="var(--middle)" d="M0 87Q672 294 1000 122V320H0Z" />
      <path fill="var(--near)" d="M0 152Q674 331 1000 181V320H0Z" />
      <path fill="var(--ink)" d="M0 251L445 211L635 232L757 287L1000 226V320H0Z" />
      <g transform="translate(580 185)">
        <path fill="#c9c3ff" d="M-18 39L-11 4H11L18 39Z" />
        <path fill="#94b7ff" d="M-45-3Q11 27 35-46Z" />
        <path stroke="white" strokeWidth="3" d="M-5-18L-19-52" />
        <circle cx="-19" cy="-52" r="5" fill="#ff929a" />
      </g>
      <g fill="#7160b6">
        {sequence(8).map((i) => (
          <ellipse
            key={i}
            cx={460 + ((i * 139) % 500)}
            cy={276 + ((i * 19) % 45)}
            rx={12 + 3 * i}
            ry="4"
          />
        ))}
      </g>
    </>
  );
}
function Falls() {
  return (
    <>
      <path fill="var(--far)" d="M0 28L640 118L794 121L1000 43V225H0Z" />
      <path fill="var(--middle)" d="M0 91L480 116L631 99L870 127L1000 69V222H0Z" />
      <path fill="var(--water)" d="M731 115H819Q808 211 843 243H701Q735 209 731 115Z" />
      <path
        className="cascades"
        fill="none"
        stroke="white"
        opacity=".64"
        strokeWidth="6"
        strokeDasharray="24 18 7 21"
        d="M749 121L741 231M786 126L793 241M768 127L762 218M805 126L820 232"
      />
      <path fill="var(--near)" d="M0 34L510 80L621 123L652 236H0ZM1000 32L882 112L865 244H1000Z" />
      <g fill="#cdf8ff" opacity=".6" className="ripples">
        {sequence(16).map((i) => (
          <circle key={i} cx={698 + i * 11} cy={236 + ((i * 23) % 17)} r={9 + (i % 9)} />
        ))}
      </g>
      <path
        fill="var(--ink)"
        d="M0 112L611 232L647 282L787 320H0ZM1000 110L902 199L864 276L750 320H1000Z"
      />
      <g color="var(--ink)">
        <Pines x={484} y={220} count={10} step={15} scale={1.36} />
        <Pines x={914} y={195} count={6} step={17} scale={1.46} />
      </g>
    </>
  );
}
function Desert() {
  return (
    <>
      <path fill="var(--far)" d="M0 185L370 99Q697 242 1000 121V320H0Z" />
      <path fill="var(--middle)" d="M0 209L648 187L760 63L870 189L923 125L1000 198V320H0Z" />
      <path fill="var(--ridge)" d="M760 63L792 203H631ZM923 125L940 202H858Z" />
      <path fill="var(--near)" d="M0 108Q603 305 1000 156V320H0Z" />
      <path fill="var(--ink)" d="M0 182Q632 213 845 300L1000 230V320H0Z" />
      <g className="caravan" fill="var(--ink)">
        {sequence(4).map((i) => (
          <path
            key={i}
            transform={`translate(${600 + 44 * i} ${218 + i * 3})`}
            d="M0 0v-15l7-7 8 5 3 1 4-12h7v5h-4l-2 20h-4v-8H4v11Z"
          />
        ))}
      </g>
    </>
  );
}
function Savanna() {
  return (
    <>
      <path fill="var(--far)" d="M0 162L411 189L568 140L830 198L1000 90V320H0Z" />
      <path fill="var(--middle)" d="M0 129Q820 262 1000 160V320H0Z" />
      <path fill="var(--near)" d="M0 160L1000 228V320H0Z" />
      <path fill="var(--ink)" d="M0 140Q592 285 1000 193V320H0Z" />
      {[
        [501, 235, 0.75],
        [863, 241, 1.18],
        [651, 249, 0.31],
      ].map(([x, y, s]) => (
        <g key={x} fill="var(--ink)" transform={`translate(${x} ${y}) scale(${s})`}>
          <path d="M-16 0Q9-89-65-111L-5-94L32-135L11-86L85-125Q-5-67 12 0Z" />
          <path
            className="canopy"
            d="M-113-105Q-128-134-78-138Q-61-154-34-144Q13-183 44-151Q103-159 109-114Q66-96 31-117Q-1-94-63-110Z"
          />
        </g>
      ))}
    </>
  );
}
const views: Record<Scene, () => React.JSX.Element> = {
  summit: Alpine,
  coast: Coast,
  city: Skyline,
  balloons: Balloons,
  wind: Wind,
  fuji: Fuji,
  desert: Desert,
  polar: Polar,
  islands: Islands,
  bridge: Bridge,
  orbit: Orbit,
  savanna: Savanna,
  falls: Falls,
};
export const Landscape = memo(function Landscape({
  scene,
  previous,
}: {
  scene: Scene;
  previous?: Scene;
}) {
  const View = views[scene];
  const Old = previous ? views[previous] : null;
  const uid = useId().replaceAll(':', '');
  return (
    <svg
      className="vista"
      data-scene={scene}
      viewBox="0 0 1000 320"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={uid + 'sky'} x2="0" y2="1">
          <stop stopColor="var(--zenith)" />
          <stop offset=".54" stopColor="var(--dawn)" />
          <stop offset="1" stopColor="var(--glow)" />
        </linearGradient>
        <linearGradient id={uid + 'water'} x2="0" y2="1">
          <stop stopColor="var(--water)" />
          <stop offset="1" stopColor="var(--deep)" />
        </linearGradient>
        <radialGradient id={uid + 'halo'}>
          <stop stopColor="var(--sun)" stopOpacity=".72" />
          <stop offset="1" stopColor="var(--sun)" stopOpacity="0" />
        </radialGradient>
        <mask id={uid + 'moon'} maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="320">
          <rect width="1000" height="320" fill="white" />
          <circle cx="709" cy="111" r="52" fill="black" className="moon-cut" />
        </mask>
      </defs>
      <rect width="1000" height="210" fill={`url(#${uid}sky)`} />
      <g className="celestial">
        <circle cx="709" cy="111" r="192" fill={`url(#${uid}halo)`} />
        <path
          className="planet-ring"
          d="M619 111a90 20 0 0 1 180 0"
          transform="rotate(-19 709 111)"
          stroke="#c6addd"
          strokeWidth="8"
          fill="none"
        />
        <circle
          className="sun-disc"
          cx="709"
          cy="111"
          r="51"
          fill="var(--sun)"
          mask={`url(#${uid}moon)`}
        />
        <path
          className="planet-ring"
          d="M619 111a90 20 0 0 0 180 0"
          transform="rotate(-19 709 111)"
          stroke="#fae4ff"
          strokeWidth="8"
          fill="none"
        />
      </g>
      <g className="stars" fill="white">
        {sequence(55).map((i) => (
          <circle
            key={i}
            cx={(i * 179) % 999}
            cy={(i * i + 43 * i) % 145}
            r={i % 4 === 0 ? 1.85 : 0.94}
          />
        ))}
      </g>
      <g className="clouds" fill="white" opacity=".35">
        <path d="M263 61Q266 50 321 54Q389 27 445 54L524 60ZM739 123Q784 116 811 119Q839 102 891 118L952 123ZM483 128L651 131Q629 119 572 124Q526 104 483 128Z" />
      </g>
      <rect y="202" width="1000" height="118" fill={`url(#${uid}water)`} />
      <g className="ripples" fill="var(--sun)">
        {sequence(21).map((i) => (
          <rect
            key={i}
            x={665 + ((i * 37) % 71)}
            y={206 + 4 * i}
            width={14 + ((i * 67) % 42)}
            height={i % 3 === 0 ? 3 : 1.2}
            rx="2"
          />
        ))}
      </g>
      <g className="near-plane">
        {Old && (
          <g key={previous} className="leaving">
            <Old />
          </g>
        )}
        <g key={scene} className={previous ? 'entering' : undefined}>
          <View />
        </g>
      </g>
      <g className="birds" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round">
        <path d="M590 64q8 -1 13 7q2 -10 12 -13M627 41q7 0 9 6q3 -7 9 -8M604 34q4 0 6 4q2 -5 6 -5" />
      </g>
    </svg>
  );
});
