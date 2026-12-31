// Simple, decorative silhouette of a map's landmark, drawn as inline SVG (no image files).
// Every map has three layers: `far` (background buildings), `near` (the landmark) and `cut`
// (windows and doors, painted in the background colour).

interface MapShapes {
  far: string
  near: string
  cut: string
}

const BACKGROUND = '#3a1a2b'

const SHAPES: Record<string, MapShapes> = {
  de_inferno: {
    far: 'M0 520V400l50-28 50 28v-24l60-34 60 34v20l60-30 60 30v-20l30-16 30 16v144z',
    near: 'M160 520V336h8v-44h64v44h8v184zM152 292l48-50 48 50z',
    cut: 'M186 332v-16a14 14 0 0 1 28 0v16zM190 392v-14a10 10 0 0 1 20 0v14z',
  },
  de_mirage: {
    far: 'M0 520V420h60v-20h60v20h160v-30h60v30h60v100z',
    near: 'M130 520V340h16a54 54 0 0 1 108 0h16v180zM197 290v-44h6v44z',
    cut: 'M176 520V414a24 24 0 0 1 48 0v106z',
  },
  de_nuke: {
    far: 'M0 520V440h110V400h180v50h110v70z',
    near: 'M140 520c22-90 26-150 14-240h92c-12 90-8 150 14 240z',
    cut: 'M156 304h88v12h-88zM158 330h84v6h-84z',
  },
  de_dust2: {
    far: 'M0 520V390h40v-16h40v16h240v-16h40v16h40v130z',
    near: 'M120 520V310h24v-18h24v18h20v-18h24v18h20v-18h24v18h24v210z',
    cut: 'M160 520V400a40 40 0 0 1 80 0v120h-36V380h-8v140z',
  },
  de_ancient: {
    far: 'M0 520V430q50-60 100 0t100 0t100 0t100 0v90z',
    near: 'M80 520v-40h24v-40h22v-40h22v-40h22v-46h60v46h22v40h22v40h22v40h24v40z',
    cut: 'M188 360v-22h24v22zM186 520V400h28v120z',
  },
  de_anubis: {
    far: 'M0 520V420l100-70 90 70h20l90-70 100 70v100z',
    near: 'M176 520l10-240 14-24 14 24 10 240zM60 520l16-110h64l10 110zM250 520l10-110h64l16 110z',
    cut: 'M194 310h12v8h-12zM193 334h14v8h-14zM192 358h16v8h-16z',
  },
}

interface MapArtProps {
  mapName: string
  className?: string
}

/** Decorative only (aria-hidden): the map's name is always written next to it. */
export function MapArt({ mapName, className = '' }: MapArtProps) {
  const shapes: MapShapes | undefined = SHAPES[mapName]

  return (
    <svg
      viewBox="0 0 400 520"
      // Fill the box and keep the bottom (the ground) visible, cropping the sky if needed.
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className={className}
    >
      <rect width="400" height="520" fill={BACKGROUND} />
      <circle cx="320" cy="290" r="46" fill="var(--color-accent)" />
      {shapes ? (
        <>
          <path d={shapes.far} fill="#5a2338" />
          <path d={shapes.near} fill="#862c4c" />
          <path d={shapes.cut} fill={BACKGROUND} />
        </>
      ) : (
        // A map we have no drawing for: only the skyline.
        <path d={SHAPES.de_inferno.far} fill="#5a2338" />
      )}
    </svg>
  )
}
