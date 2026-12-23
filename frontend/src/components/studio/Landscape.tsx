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

export const Landscape = memo(function Landscape({ scene }: { scene: Scene }) {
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
      </defs>
      <rect width="1000" height="210" fill={`url(#${uid}sky)`} />
      <circle cx="709" cy="111" r="192" fill={`url(#${uid}halo)`} />
      <circle className="sun-disc" cx="709" cy="111" r="51" fill="var(--sun)" />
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
        {scene === 'summit' ? <Alpine /> : scene === 'coast' ? <Coast /> : <Skyline />}
      </g>
      <g className="birds" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round">
        <path d="M590 64q8 -1 13 7q2 -10 12 -13M627 41q7 0 9 6q3 -7 9 -8M604 34q4 0 6 4q2 -5 6 -5" />
      </g>
    </svg>
  );
});
