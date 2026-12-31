import type { ReactNode } from 'react'
import { MapModel } from './MapModel'

interface MapHeroProps {
  mapName: string
  /** The text beside the model: the heading, a sentence, and so on. */
  children: ReactNode
}

/**
 * The top of the Maps page and of a map's details page: text on the left, the map's 3D model on
 * the right. On narrow windows the model stands above the text instead.
 *
 * On wide windows the model hangs over the top edge of the panel below (it is taller than the
 * text, and does not take up space). z-10 on the section: above that panel, below the header
 * (z-20) and its menu. The text's own z-10 keeps it readable where a long name meets the model.
 */
export function MapHero({ mapName, children }: MapHeroProps) {
  return (
    <section className="relative z-10 lg:min-h-110 lg:pt-8">
      <div className="mx-auto max-w-95 lg:absolute lg:-top-10 lg:left-[calc(50%-60px)] lg:w-[min(680px,54vw)] lg:max-w-none">
        <MapModel mapName={mapName} className="w-full" />
      </div>
      <div className="relative z-10 flex w-fit flex-col items-start lg:max-w-125">
        {children}
        <p className="mt-5 text-sm text-muted">Drag the model to turn it.</p>
      </div>
    </section>
  )
}
