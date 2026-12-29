export default function ParkMetric({ name }) {
  const [dark, mid, light] = {
    Zap: ['#008d82', '#25d6b9', '#b3f7df'],
    Activity: ['#2365d1', '#4ba6ff', '#b2e8ff'],
    Leaf: ['#169a64', '#58d688', '#cbfad4'],
    Users: ['#007cbf', '#33bcf5', '#adf4ff'],
    Car: ['#5154cf', '#8795ff', '#d6dbff'],
    Server: ['#008b91', '#1ccac2', '#98f3e6'],
  }[name]
  const id = 'metric' + name,
    f = 'url(#' + id + 'f)',
    s = 'url(#' + id + 's)',
    p = 'url(#' + id + 'p)'
  const shape = () => {
    if (name === 'Zap')
      return <path d="M29 6 Q30 4 33 4H45L38 20H49Q52 21 50 24L24 51Q21 53 22 49L28 30H16Q13 30 15 27Z" />
    if (name === 'Activity')
      return (
        <>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={'translate(' + (14 + 13 * i) + ' ' + (34 - i * 6) + ')'}>
              <path d={'M0 0 6 2 6 ' + (12 + 6 * i) + ' 0 ' + (10 + 6 * i) + 'Z'} />
              <path fill={s} d={'M6 2 11 0 11 ' + (10 + 6 * i) + ' 6 ' + (12 + 6 * i) + 'Z'} />
              <path d="m0 0 5-2 6 2-5 2Z" fill={light} />
            </g>
          ))}
          <path d="M12 24 24 14 33 17 47 6" fill="none" stroke={dark} strokeWidth="3.6" strokeLinecap="round" />
          <path d="m39 5 12-3-2 12Z" fill={dark} />
        </>
      )
    if (name === 'Leaf')
      return (
        <>
          <path d="M17 43 C1 13 38 17 48 4 C59 36 44 52 24 46Z" />
          <path
            d="M13 51 Q20 35 32 30 Q40 25 45 14 M28 33 29 23 M33 30 43 30"
            stroke="#e5ffeb"
            strokeWidth="2.2"
            fill="none"
            strokeLinecap="round"
          />
        </>
      )
    if (name === 'Users')
      return (
        <>
          <path d="M32 41C32 24 55 24 56 40Q56 47 42 45Z" />
          <circle cx="43" cy="21" r="8.5" />
          <path d="M9 43C9 24 42 22 43 43C42 53 10 53 9 43Z" />
          <circle cx="26" cy="15" r="11" />
        </>
      )
    if (name === 'Car')
      return (
        <>
          <path d="M9 31 14 20 18 12Q20 9 32 9Q44 9 46 12L55 31V43Q54 46 51 46H13Q9 46 9 42Z" />
          <path d="M16 26 21 15Q22 14 32 14Q42 14 43 15L48 26Z" fill="#f6f8ff" />
          <path d="M12 32 23 34 24 38 15 37Z M52 32 41 34 40 38 49 37Z" fill="white" />
          <path d="M26 41h12" stroke={dark} strokeWidth="2" strokeLinecap="round" />
        </>
      )
    return (
      <>
        {[2, 1, 0].map((i) => (
          <g key={i} transform={'translate(0 ' + i * 11 + ')'}>
            <path d="M12 14V23L33 30 53 23V14Z" fill={s} />
            <path d="M12 14V23L33 30V21Z" />
            <path d="M12 14 32 6 53 14 33 22Z" />
            <path d="m17 20 3 1m4 1.5 1 .4" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
          </g>
        ))}
      </>
    )
  }
  return (
    <svg width="62" height="62" viewBox="0 0 64 64" aria-hidden="true" className="park-metric">
      <defs>
        <linearGradient id={id + 'f'} x1="0" y1="0" x2=".5" y2="1">
          <stop stopColor={light} />
          <stop offset=".48" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={id + 's'} x1="0" y1="0" x2=".8" y2=".6">
          <stop stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={id + 'p'} x1=".1" y1=".1" x2=".8" y2=".85">
          <stop stopColor={light} stopOpacity=".52" />
          <stop offset="1" stopColor={mid} stopOpacity=".42" />
        </linearGradient>
      </defs>
      <path d="M6 47Q2 50 7 52L29 63Q32 64 36 62L58 52Q62 50 58 47L34 37Z" fill={mid} opacity=".2" />
      <path
        d="M6 42Q1 45 7 49L28 59Q32 61 36 59L57 49Q63 46 57 42L36 33Q32 31 28 33Z"
        fill={p}
        stroke="#fff"
        strokeWidth="1"
      />
      <g fill={s} stroke={dark} strokeWidth="1.1" strokeOpacity=".3" transform="translate(1 2)">
        {shape()}
      </g>
      <g fill={f} stroke="white" strokeOpacity=".3" strokeWidth=".8" strokeLinejoin="round">
        {shape()}
      </g>
    </svg>
  )
}
