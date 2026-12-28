const icon = (inner: string, stroke = '#765037') =>
  `<svg viewBox="0 0 80 80" fill="none" stroke="${stroke}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
export const portrait = icon(`
<path fill="#ffd65f" d="M12 82Q15 61 40 61T69 82"/>
<path fill="#814931" d="M9 53Q1 16 36 13Q28 7 33 5Q40 3 44 12Q72 8 72 50"/>
<rect x="12" y="24" width="55" height="44" rx="21" fill="#ffe0bc"/>
<path fill="#87503a" d="M10 46Q0 24 26 15Q62 3 70 33L66 46Q51 40 48 28Q41 39 29 39L33 32Q22 43 10 46Z"/>
<path stroke="#ffcf5c" stroke-width="5" d="M7 44C1 2 74 1 73 46"/>
<rect x="4" y="38" width="11" height="20" rx="5" fill="#ffbf4c"/><rect x="65" y="38" width="11" height="20" rx="5" fill="#ffbf4c"/>
<path d="M27 46v4m25-4v4m-16 6q4 4 8 0" stroke="#4f3225"/>
<path d="M20 54h5m30 0h5" stroke="#ff9e86" stroke-width="5"/>
<path d="M19 26l4-3m5-3 3-1" stroke="#bd8060"/>`)
export const weather = icon(
  `<path d="M34 3v7m0 48v7M3 34h7m48 0h7M12 12l5 5m34 34 5 5m0-44-5 5M17 51l-5 5" stroke="#fca832" stroke-width="6"/>
<circle cx="34" cy="34" r="17" fill="#ffcf4a"/>
<path fill="#fff" stroke="#96bfcd" d="M27 65a10 10 0 0 1-2-20q5-18 21-13 10 3 11 13 18-2 18 11 0 9-12 9Z"/>`,
  '#ffa93a',
)
export const cup = icon(
  `<g transform="rotate(-10 40 40)">
<path fill="#ddfaff" d="M52 27Q80 22 74 44Q70 54 54 54V46Q67 48 67 37Q67 33 53 35Z"/>
<path fill="#edfffe" d="M11 20H61L57 61Q55 71 36 71T15 61Z"/>
<path fill="#74d5fb" stroke="none" d="M16 36Q26 31 37 36T57 36L53 60Q34 70 19 60Z"/>
<ellipse cx="36" cy="20" rx="25" ry="7" fill="#acecff"/>
<path d="M22 33l2 18" stroke="#fff" stroke-width="5"/>
<path fill="#55bdf4" stroke="#398dbc" d="M37 49q0-4 7-13 7 9 7 13a7 7 0 1 1-14 0Z"/></g>`,
  '#44758c',
)
export const book = icon(`<g transform="rotate(-12 40 40)">
<rect x="12" y="11" width="49" height="60" rx="7" fill="#eb9b43"/><rect x="16" y="56" width="46" height="11" rx="5" fill="ivory"/>
<rect x="12" y="8" width="49" height="51" rx="6" fill="#ffcc60"/>
<path d="M22 10v47M37 59v14l6-5 6 5V59" fill="#fa7956"/>
<rect x="29" y="17" width="24" height="15" rx="3" fill="#fff8df"/>
<path d="M35 25h11"/></g>
<circle cx="59" cy="56" r="16" fill="#7bb778" stroke="#4c8255"/><path stroke="white" stroke-width="5" d="M59 48v16m-8-8h16"/>`)
export const rest = icon(`<g transform="rotate(10 40 40)">
<path fill="#ecbd76" d="M10 37Q29 18 64 37Q84 58 62 67Q37 77 10 65Q1 57 10 37Z"/>
<path fill="#fff1cf" d="M10 32L14 13L28 24Q36 21 44 24L60 12L62 38Q65 57 38 57Q3 57 10 32Z"/>
<path fill="#efa85b" stroke="none" d="M12 35L15 16L29 26L36 25L29 35ZM59 16L60 34L46 26Z"/>
<path d="M18 39q6 5 10 0m14 0q6 5 10 0M33 44h4l-2 2ZM42 65q16-10 25-3" /></g>
<path stroke="#688c9e" stroke-width="4" d="M46 15h8l-8 9h8M61 5h12L61 17h12"/>`)
