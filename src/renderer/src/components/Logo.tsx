/** UzTerm mark in the Uzmoon family style: black tile, crescent, and a prompt in a circle. */
export function Logo({ size = 28, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 244 244" aria-label="UzTerm">
      {tile && <path fill="#010101" d="M201.3,244H42.7C19.1,244,0,224.9,0,201.3V42.7C0,19.1,19.1,0,42.7,0h158.6C224.9,0,244,19.1,244,42.7v158.6C244,224.9,224.9,244,201.3,244z" />}
      <path fill="#FFFFFF" d="M103,81.2c-8.9,10.9-14.1,25-14.1,40.8c0,15.8,5.2,29.9,14.1,40.8c-4.5,1.5-9.4,2.3-14.5,2.3c-24.8,0-43-18.2-43-43c0-24.8,18.2-43,43-43C93.7,79,98.5,79.7,103,81.2" />
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        d="M155.5,79 a43,43 0 1,0 0.001,0 z M129.6,106.4 l6.4,-6.4 l21.6,21.6 l-21.6,21.6 l-6.4,-6.4 l15.2,-15.2 z M156,136 h18 a4.5,4.5 0 0 1 0,9 h-18 a4.5,4.5 0 0 1 0,-9 z"
      />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark">
      Uz<b>Term</b>
    </span>
  )
}
