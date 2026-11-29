const artwork = {
  "engine-oils": (
    <>
      <path d="M48 44h40l24 22v48H48V44Z" />
      <path d="M54 30h30v14H54zM88 49v21h17M59 58h16" />
      <path d="M79 76c-5 8-13 15-13 22a13 13 0 0 0 26 0c0-7-8-14-13-22Z" />
    </>
  ),
  coolants: (
    <>
      <rect x="39" y="42" width="66" height="65" rx="5" />
      <path d="M51 52v45m12-45v45m12-45v45m12-45v45M57 32h30v10M30 56h9m66 31h9" />
      <path d="M121 47a6 6 0 0 1 12 0v43a12 12 0 1 1-12 0V47Zm6 14v37" />
    </>
  ),
  "transmission-fluids": (
    <>
      <path d="M33 56h48l15 15h28v31H96L81 113H33V56ZM43 44h28v12m-28 57v10m28-10v10M22 68h11m-11 22h11" />
      <circle cx="64" cy="84" r="14" />
      <path d="M64 64v7m0 26v7M44 84h7m26 0h7M103 26c-4 6-10 13-10 18a10 10 0 0 0 20 0c0-5-6-12-10-18Z" />
    </>
  ),
  filters: (
    <>
      <path d="m38 48 70-13 17 57-70 13-17-57Z" />
      <path d="m46 52 57-10 13 45-57 10-13-45Zm9-1 12 44m-2-46 12 44m-2-46 12 44m-2-46 12 44m-2-46 12 44" />
      <path d="M52 116h58" />
    </>
  ),
  "ac-refrigerant": (
    <>
      <rect x="35" y="52" width="48" height="63" rx="10" />
      <path d="M44 52V38h30v14M54 38V27h10v11M39 72h40m-40 24h40M107 51v54m-23-40 46 27m-46 0 46-27m-23-14-7 7m7-7 7 7m-7 47-7-7m7 7 7-7" />
    </>
  ),
  "brake-cleaning": (
    <>
      <circle cx="62" cy="78" r="34" />
      <circle cx="62" cy="78" r="12" />
      <path d="M62 52v6m-23 20h6m17 20v6m17-26h6M79 48h13v28H79" />
      <rect x="104" y="62" width="27" height="52" rx="4" />
      <path d="M109 62V48h17v14m-12-14v-9h17m-24 37h21M99 43l-9-5m10 13-11 1" />
    </>
  ),
  "additives-chemicals": (
    <>
      <path d="M59 28h30v17l15 22v48H44V67l15-22V28Zm0 17h30M44 76h60M64 28v-8h20v8" />
      <path d="M74 84c-4 6-9 11-9 16a9 9 0 0 0 18 0c0-5-5-10-9-16Zm47-33c-3 5-7 9-7 13a7 7 0 0 0 14 0c0-4-4-8-7-13Z" />
    </>
  ),
  "gear-oils-grease": (
    <>
      <path d="m57 45 6-9 11 5 1 11 9 6 11-3 6 11-8 8v11l8 8-6 11-11-3-9 6-1 11-11 5-6-9-11-1-9 7-10-7 4-11-5-10-11-3V70l11-3 5-10-4-11 10-7 9 7 11-1Z" />
      <circle cx="57" cy="80" r="16" />
      <path d="m102 33 27 15-18 33-27-15 18-33Zm-8 39-9 16m29-50 7-12 21 12m-24 34 15 9-6 12" />
    </>
  ),
  undercoating: (
    <>
      <path d="m29 67 12-23h63l13 23M24 67h98v19H24V67Zm15 19v10m67-10v10M45 57h53" />
      <path d="m95 85 23-9 23 9v17c0 14-12 23-23 29-11-6-23-15-23-29V85Z" />
      <path d="m107 102 8 8 15-18M36 110v8m14-12v8m14-4v8" />
    </>
  ),
  "shop-supplies": (
    <>
      <path d="M32 86V52a5 5 0 0 1 10 0v22-35a5 5 0 0 1 10 0v35-40a5 5 0 0 1 10 0v40-31a5 5 0 0 1 10 0v36l8-10a6 6 0 0 1 10 6L76 98v18H41v-15l-9-15Z" />
      <path d="m88 91 35-12 19 32-44 13-10-33Zm0 0 9-16 29-8 16 44M103 99l24-8m-20 17 24-8" />
    </>
  ),
  accessories: (
    <>
      <circle cx="60" cy="89" r="30" />
      <circle cx="60" cy="89" r="11" />
      <path d="M60 59v19m0 22v19M30 89h19m22 0h19M39 68l14 14m14 14 14 14M39 110l14-14m14-14 14-14M73 25l57 20-5 13-57-20 5-13Zm25 24-10 24 38 27m-2-5 8 5-5 8" />
    </>
  ),
  generic: (
    <>
      <path d="M80 28C71 43 53 62 53 79a27 27 0 0 0 54 0c0-17-18-36-27-51Z" />
      <path d="M65 80a15 15 0 0 0 15 15" />
    </>
  ),
};

export function categoryArtwork(
  rootSlug?: string | null,
): keyof typeof artwork {
  if (rootSlug === "engine-oil") return "engine-oils";
  return rootSlug && Object.hasOwn(artwork, rootSlug)
    ? (rootSlug as keyof typeof artwork)
    : "generic";
}

export function CategoryArtwork({
  variant,
}: {
  variant: keyof typeof artwork;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 140"
      fill="none"
      className="w-2/5 max-w-40 shrink-0 text-primary"
    >
      <circle cx="80" cy="70" r="60" fill="currentColor" opacity="0.06" />
      <g
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {artwork[variant]}
      </g>
    </svg>
  );
}
