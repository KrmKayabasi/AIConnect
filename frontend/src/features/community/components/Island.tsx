import { useId } from 'react';
const kinds = [
  /robot|hardware|mechanic|arm|workshop|copper/i,
  /camera|image|vision|photo|detect|optic|lens|pixel/i,
  /lingu|llm|word|book|language|shelf/i,
  /lab|model|data|gpu|neural|server|bench/i,
  /gam|play|simulat|echo|audio|speech|sound|voice/i,
];
const hues = ['#785bdb', '#218aaa', '#cd5a49', '#415ad9', '#963ec3'];
export function Island({ name, joined }: { name: string; joined?: boolean }) {
  const uid = useId().replaceAll(':', '');
  const match = kinds.findIndex((r) => r.test(name));
  const theme =
    match >= 0 ? match : [...name].reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) % 5, 1);
  const sound = /echo|audio|speech|sound|voice/i.test(name);
  const paint = (s: string) => 'url(#' + uid + s + ')';
  return (
    <svg aria-hidden="true" className="flying-island" data-habitat={theme} viewBox="0 0 360 158">
      <defs>
        <linearGradient id={uid + 'edge'} x2="0" y2="1">
          <stop stopColor="#7380c5" />
          <stop offset="1" stopColor="#282a65" />
        </linearGradient>
        <linearGradient id={uid + 'lawn'} x2=".4" y2="1">
          <stop stopColor="#e3ffca" />
          <stop offset="1" stopColor="#3dcba6" />
        </linearGradient>
        <linearGradient id={uid + 'dome'} x2=".9" y2=".4">
          <stop stopColor="white" />
          <stop offset="1" stopColor="#91b9fe" />
        </linearGradient>
        <g id={uid + 'fir'}>
          <path d="M0 0v-18" stroke="#655084" strokeWidth="3" />
          <path fill="#138c85" d="M-10-9L0-41 10-9 0-6Z" />
          <path fill="#56ebac" d="M0-41 0-6-10-9Z" />
        </g>
        <g id={uid + 'cloud'} fill="#fff">
          <circle r="10" cx="-12" />
          <circle r="16" cy="-5" />
          <circle r="11" cx="16" />
          <rect x="-14" y="-3" width="29" height="13" />
        </g>
      </defs>
      <circle cx="236" cy="52" r="35" fill="#fff2be" opacity=".92" />
      <g className="cloud-pass" opacity=".64">
        <use href={'#' + uid + 'cloud'} transform="translate(67 65) scale(1.3 .74)" />
        <use href={'#' + uid + 'cloud'} transform="translate(305 97) scale(1.8 .92)" />
        <use href={'#' + uid + 'cloud'} transform="translate(286 26) scale(.8 .45)" />
      </g>
      <g className="isle-body">
        <path
          d="M76 88L170 58 281 88 256 116 233 120 213 141 190 138 166 154 139 126 115 129Z"
          fill={paint('edge')}
        />
        <path d="M76 88l89 20 1 46-27-28-24 3Z" fill="#8797ed" />
        <path d="M76 88l56 13-17 28ZM165 108l25 30-24 16Z" fill="#6069c2" />
        <path
          d="M181 60Q203 59 265 78Q300 87 263 99L195 118Q176 124 141 113L91 98Q58 87 95 78Z"
          fill="#187f8f"
        />
        <path
          d="M181 55Q203 54 265 73Q300 82 263 94L195 113Q176 119 141 108L91 93Q58 82 95 73Z"
          fill={paint('lawn')}
        />
        <path d="M193 74q60 6 2 20t-22 22l-37-9q-10-12 37-17t20-16" fill="#bbf7ff" />
        <path d="M139 108l27 6-2 38-9-26-5 13-8-15Z" fill="#73cfff" />
        {[99, 113, 124, 235, 250, 261].map((x, i) => (
          <use
            key={x}
            href={'#' + uid + 'fir'}
            transform={
              'translate(' + x + ' ' + (i % 2 ? 78 : 88) + ') scale(' + (i % 2 ? 0.95 : 0.68) + ')'
            }
          />
        ))}
        <ellipse cx="177" cy="81" rx="57" ry="12" fill="#224b8152" />
        <g fill={hues[theme]}>
          {theme === 0 ? (
            <>
              <path d="M134 79v-12l25-6 27 8v11l-24 6Z" fill="#413982" />
              <g className="mech">
                <path
                  d="M158 67 145 40 185 26 210 44"
                  stroke="#343964"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <path
                  d="M158 67 145 40 185 26 210 44"
                  stroke="#ffbd64"
                  strokeWidth="11"
                  strokeLinejoin="round"
                  fill="none"
                />
                <path
                  d="M202 51l-6 10 6 5m13-16 6 12-6 4"
                  stroke="#485c9f"
                  strokeWidth="5"
                  fill="none"
                />
                {[
                  [145, 40],
                  [185, 26],
                  [210, 44],
                ].map(([x, y]) => (
                  <circle key={x} cx={x} cy={y} r="7" stroke="white" strokeWidth="3" />
                ))}
              </g>
              <path d="M198 75l12-5 12 5v9l-12 4-12-4Z" fill="#ff9979" />
            </>
          ) : theme === 1 ? (
            <>
              <path d="M135 76V57a42 42 0 0 1 84 0v19Q183 92 135 76" fill={paint('dome')} />
              <ellipse cx="177" cy="61" rx="42" ry="7" />
              <path d="M165 82V68q13-6 17 1v14" fill="#394777" />
              <g className="mech">
                <path d="M178 42l42-21" stroke="#293571" strokeWidth="19" />
                <path d="M188 37l30-15" stroke="#f2f5ff" strokeWidth="25" />
                <ellipse
                  cx="220"
                  cy="21"
                  rx="9"
                  ry="16"
                  fill="#4f6dd6"
                  stroke="#243776"
                  strokeWidth="5"
                  transform="rotate(-28 220 21)"
                />
                <circle cx="216" cy="16" r="4" fill="#adfaff" />
              </g>
            </>
          ) : theme === 2 ? (
            <>
              <path d="M137 75V44h80v32l-39 9Z" fill="#fff2d9" />
              <path d="M178 85V51l39-7v32Z" fill="#ffb069" />
              <path d="M126 44l47-23 53 21-48 15Z" />
              <path d="M133 43l41-19 44 17-40 11Z" fill="#ff8875" />
              <path d="M148 77V61h10v18m31-16h6v10h-6zm13-3h6v10h-6Z" fill="#663269" />
              <g className="float-book" stroke="#c44263" strokeWidth="2">
                <path d="M163 14q10-5 18 2 8-7 17-2v18q-9-1-17 4-8-5-18-4Z" fill="#fffde1" />
                <path d="M181 16v20" />
              </g>
            </>
          ) : theme === 3 ? (
            <>
              {[136, 166, 196].map((x, i) => (
                <g key={x} transform={'translate(' + x + ' ' + (i === 1 ? 14 : 32) + ')'}>
                  <rect width="26" height={i === 1 ? 72 : 46} rx="4" fill="#354983" />
                  <path d="M0 0 9-5H32L26 0Z" fill="#bedcff" />
                  <path d={'M26 0l6-5v' + (i === 1 ? 70 : 45) + 'l-6 5Z'} />
                  {Array.from({ length: i === 1 ? 7 : 4 }, (_, j) => (
                    <g key={j}>
                      <rect x="4" y={6 + j * 9} width="13" height="4" rx="2" fill="#839dde" />
                      <circle
                        className="rack-led"
                        cx="21"
                        cy={8 + j * 9}
                        r="2"
                        fill="#7bf9df"
                        style={{ animationDelay: -j * 0.36 + 's' }}
                      />
                    </g>
                  ))}
                </g>
              ))}
            </>
          ) : (
            <>
              <rect x="136" y="31" rx="8" width="81" height="52" fill="#443370" />
              <rect x="141" y="25" width="73" height="49" rx="6" fill="#fff5ef" />
              <rect x="147" y="31" width="61" height="37" rx="4" fill="#253366" />
              {sound ? (
                <g fill="#7df8d4">
                  {[6, 14, 8, 19, 28, 13, 22, 12, 6].map((height, index) => (
                    <rect
                      className="island-eq"
                      key={index}
                      rx="1.5"
                      x={152 + index * 6}
                      y={50 - height / 2}
                      width="3.8"
                      height={height}
                      style={{ animationDelay: -index * 0.13 + 's' }}
                    />
                  ))}
                </g>
              ) : (
                <path
                  className="float-book"
                  d="M162 47h5v-5h6v4h9v-4h6v5h5v12h-6v-4h-19v4h-6Z"
                  fill="#70fcd9"
                />
              )}
              <path d="M139 83h58l-8 9h-60Z" />
              <circle cx="150" cy="81" r="6" fill="#ff6a64" />
              <circle cx="178" cy="87" r="3" fill="#f9bf5f" />
            </>
          )}
        </g>
        {joined && (
          <g className="member-flag">
            <path d="M230 99V52" stroke="#2a3567" strokeWidth="3" />
            <path d="M230 52q9-4 17 0t19 0v19q-10 3-19 0t-17 0Z" fill="#3342ee" />
            <path d="M241 61l5 5 9-10" stroke="white" strokeWidth="3" fill="none" />
          </g>
        )}
      </g>
    </svg>
  );
}
