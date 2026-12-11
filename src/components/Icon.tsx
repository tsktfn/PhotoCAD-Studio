/* 16 px line icons, 1.5 stroke, drawn on a 16 grid. */
const P: Record<string, string> = {
  check: 'M3.5 8.5l3 3 6-7',
  x: 'M4 4l8 8M12 4l-8 8',
  warn: 'M8 2.5l6 11H2z M8 6.5v3.2 M8 11.6v.4',
  upload: 'M8 11V3 M4.8 6.2L8 3l3.2 3.2 M3 10.5v2.5h10v-2.5',
  image: 'M2.5 3.5h11v9h-11z M2.5 10.5l3-3 3 3 2-2 3 3 M10.5 6.3v.2',
  cube: 'M8 1.8l5.5 3.1v6.2L8 14.2 2.5 11.1V4.9z M2.5 4.9L8 8l5.5-3.1 M8 8v6.2',
  flow: 'M3 4h4v3H3z M9 9h4v3H9z M5 7v3.5h4',
  layers: 'M8 2.5l5.5 3-5.5 3-5.5-3z M2.5 8.5l5.5 3 5.5-3 M2.5 11l5.5 3 5.5-3',
  compare: 'M8 2v12 M3 4h3.5v8H3z M9.5 4H13v8H9.5z',
  doc: 'M4 2h5.5L12 4.5V14H4z M9.5 2v2.5H12 M6 8h4 M6 10.5h4',
  download: 'M8 2.5v8 M4.8 7.3L8 10.5l3.2-3.2 M3 13h10',
  sun: 'M8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6z M8 1.5v1.5 M8 13v1.5 M1.5 8H3 M13 8h1.5 M3.4 3.4l1 1 M11.6 11.6l1 1 M3.4 12.6l1-1 M11.6 4.4l1-1',
  moon: 'M12.8 10.2A5.6 5.6 0 0 1 5.8 3.2a5.6 5.6 0 1 0 7 7z',
  play: 'M5 3.5l7 4.5-7 4.5z',
  refresh: 'M12.5 6A4.8 4.8 0 0 0 3.6 5.2 M3.5 2.8v2.6h2.6 M3.5 10a4.8 4.8 0 0 0 8.9.8 M12.5 13.2v-2.6H9.9',
  arrowRight: 'M3 8h10 M9 4l4 4-4 4',
  arrowLeft: 'M13 8H3 M7 4L3 8l4 4',
  shield: 'M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4C5.2 13 3 10.8 3 7.8v-4z M5.6 8l1.7 1.7L10.6 6.4',
  link: 'M6.8 9.2l2.4-2.4 M7.6 4.6l1.1-1.1a2.4 2.4 0 0 1 3.4 3.4L11 8 M8.4 11.4l-1.1 1.1a2.4 2.4 0 0 1-3.4-3.4L5 8',
  hand: 'M5.5 8.5V3.8a1 1 0 0 1 2 0V8 M7.5 7.5V2.8a1 1 0 0 1 2 0v4.7 M9.5 7.5V3.8a1 1 0 0 1 2 0v5.4c0 2.8-1.8 4.8-4.3 4.8-1.6 0-2.6-.7-3.5-2L2.2 9.3a1 1 0 0 1 1.6-1.2l1.7 1.6',
  ruler: 'M2 10.5L10.5 2 14 5.5 5.5 14z M5 7.5l1.2 1.2 M7 5.5l1.2 1.2 M9 3.5l1.2 1.2',
  scissors: 'M5 4.5a1.8 1.8 0 1 1-2.5 2.6A1.8 1.8 0 0 1 5 4.5z M5 11.5a1.8 1.8 0 1 0-2.5-2.6A1.8 1.8 0 0 0 5 11.5z M5.3 6.8L14 12 M5.3 9.2L14 4',
  grid: 'M2.5 2.5h11v11h-11z M2.5 6.2h11 M2.5 9.8h11 M6.2 2.5v11 M9.8 2.5v11',
  eye: 'M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z M8 6.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z',
  zoomIn: 'M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z M10.3 10.3L14 14 M7 5v4 M5 7h4',
  zoomOut: 'M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z M10.3 10.3L14 14 M5 7h4',
  fit: 'M2.5 6V2.5H6 M10 2.5h3.5V6 M13.5 10v3.5H10 M6 13.5H2.5V10',
  external: 'M9 2.5h4.5V7 M13.5 2.5L7.5 8.5 M11.5 9.5v4h-9v-9h4',
  copy: 'M5.5 5.5h8v8h-8z M10.5 5.5v-3h-8v8h3',
  terminal: 'M2.5 3h11v10h-11z M4.8 6.2L7 8l-2.2 1.8 M8.4 10h2.8',
  lock: 'M4 7.5h8v6H4z M5.8 7.5V5.2a2.2 2.2 0 0 1 4.4 0v2.3',
  close: 'M4 4l8 8M12 4l-8 8',
  dot: 'M8 6.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
  chevronDown: 'M4 6l4 4 4-4',
  chevronRight: 'M6 4l4 4-4 4',
  trash: 'M3 4.5h10 M6.2 4.5V3h3.6v1.5 M4.5 4.5l.7 9h5.6l.7-9',
  server: 'M2.5 3h11v4h-11z M2.5 9h11v4h-11z M5 5h.2 M5 11h.2',
};

export function Icon({ name, size = 16, className, title }: { name: keyof typeof P | string; size?: number; className?: string; title?: string }) {
  const d = P[name] ?? P.dot;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <path d={d} />
    </svg>
  );
}
