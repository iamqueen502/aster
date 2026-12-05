import { useEffect, useState } from 'react'

/**
 * A status message, announced through a region that mounts empty and fills
 * afterwards, so the text arrives as a change rather than being missed
 * because it was already there when the region appeared.
 */
export function Announce({ message }: { message: string }) {
  const [announced, setAnnounced] = useState('')
  useEffect(() => {
    setAnnounced(message)
  }, [message])
  return (
    <p role="status" aria-atomic="true" className="visually-hidden">
      {announced}
    </p>
  )
}
