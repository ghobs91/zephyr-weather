/**
 * Radar and satellite legends.
 *
 * The overlay colours are decided by the provider's raster, not by this app:
 * NEXRAD and DWD emit reflectivity (dBZ), ECCC emits rain rate (mm/h) or snow
 * rate (cm/h) from two different composites, and NASA GIBS emits a satellite
 * channel with no precipitation scale at all. A single generic swatch would be
 * wrong for three of those, so each provider gets its own key that says what
 * the colours actually mean.
 */

export type RadarLegendId =
  | 'nexrad'
  | 'dwd'
  | 'eccc-rain'
  | 'eccc-snow'
  | 'gibs-satellite';

export interface LegendBand {
  /** Swatch colour, matching the provider's own raster palette. */
  color: string;
  /** Upper bound of the band, or a word for non-numeric scales. */
  label: string;
}

export interface RadarLegend {
  id: RadarLegendId;
  /** Short chip title, e.g. "Reflectivity". */
  title: string;
  /** Unit shown after the title, e.g. "dBZ". */
  unit: string;
  bands: LegendBand[];
  /** What the numbers mean — shown under the bands when expanded. */
  description: string;
}

/** NWS/NEXRAD reflectivity palette, grouped into readable bands. */
const REFLECTIVITY_BANDS: LegendBand[] = [
  {color: '#04e9e7', label: '5'},
  {color: '#019ff4', label: '20'},
  {color: '#0300f4', label: '30'},
  {color: '#02fd02', label: '40'},
  {color: '#01c501', label: '50'},
  {color: '#fd0000', label: '60+'},
];

const NEXRAD_LEGEND: RadarLegend = {
  id: 'nexrad',
  title: 'Reflectivity',
  unit: 'dBZ',
  bands: REFLECTIVITY_BANDS,
  description:
    'Radar echo strength from the nearest NEXRAD station. 20 dBZ is drizzle, 40 dBZ is moderate rain, 50 dBZ and above is heavy rain or hail.',
};

const DWD_LEGEND: RadarLegend = {
  id: 'dwd',
  title: 'Reflectivity',
  unit: 'dBZ',
  bands: REFLECTIVITY_BANDS,
  description:
    'Radar echo strength from the DWD composite. 20 dBZ is drizzle, 40 dBZ is moderate rain, 50 dBZ and above is heavy rain or hail.',
};

const ECCC_RAIN_LEGEND: RadarLegend = {
  id: 'eccc-rain',
  title: 'Rain rate',
  unit: 'mm/h',
  bands: [
    {color: '#b3f0ff', label: '0.1'},
    {color: '#3fa9f5', label: '2.5'},
    {color: '#1a6fd4', label: '7.5'},
    {color: '#f5c542', label: '15'},
    {color: '#e33d3d', label: '25+'},
  ],
  description:
    'Precipitation rate from the ECCC rain composite. Under 2.5 mm/h is light rain, 7.5 mm/h is steady rain, 15 mm/h and above is a downpour.',
};

const ECCC_SNOW_LEGEND: RadarLegend = {
  id: 'eccc-snow',
  title: 'Snow rate',
  unit: 'cm/h',
  bands: [
    {color: '#e8f4ff', label: '0.1'},
    {color: '#a9cdf0', label: '1'},
    {color: '#6da2d8', label: '2.5'},
    {color: '#3a6ea5', label: '5+'},
  ],
  description:
    'Snowfall rate from the ECCC snow composite, in centimetres of snow per hour (not water equivalent). 2.5 cm/h and above is heavy snow.',
};

const GIBS_SATELLITE_LEGEND: RadarLegend = {
  id: 'gibs-satellite',
  title: 'Cloud brightness',
  unit: 'grayscale',
  bands: [
    {color: '#f4f7fb', label: 'thick'},
    {color: '#b8c4d4', label: 'medium'},
    {color: '#6f7d90', label: 'thin'},
    {color: '#2b3138', label: 'clear'},
  ],
  description:
    'Infrared/visible imagery from NASA GIBS, not precipitation. Dark areas are warm or clear surfaces; bright white is high, cold cloud tops, which is where storms sit.',
};

export interface RadarLegendRequest {
  overlayMode: 'radar' | 'satellite';
  /** Radar provider id from `selectRadarProvider`: nexrad, eccc or dwd. */
  providerId?: string | null;
  /** ECCC serves separate rain and snow composites. */
  precipType?: 'rain' | 'snow';
}

/**
 * The legend for what is currently painted on the map, or null when nothing is
 * (no provider and radar mode selected).
 */
export function radarLegendFor({
  overlayMode,
  providerId,
  precipType = 'rain',
}: RadarLegendRequest): RadarLegend | null {
  if (overlayMode === 'satellite') {
    return GIBS_SATELLITE_LEGEND;
  }
  switch (providerId) {
    case 'nexrad':
      return NEXRAD_LEGEND;
    case 'dwd':
      return DWD_LEGEND;
    case 'eccc':
      return precipType === 'snow' ? ECCC_SNOW_LEGEND : ECCC_RAIN_LEGEND;
    default:
      return null;
  }
}

/** Every legend the app can show, keyed by id — used by tests and snapshots. */
export const RADAR_LEGENDS: Record<RadarLegendId, RadarLegend> = {
  nexrad: NEXRAD_LEGEND,
  dwd: DWD_LEGEND,
  'eccc-rain': ECCC_RAIN_LEGEND,
  'eccc-snow': ECCC_SNOW_LEGEND,
  'gibs-satellite': GIBS_SATELLITE_LEGEND,
};

/**
 * Accessibility text for the collapsed chip: it has to describe the colours
 * without the user opening it, because a swatch strip is invisible to
 * VoiceOver.
 */
export function describeLegend(legend: RadarLegend): string {
  const scale = legend.bands
    .map((band) => `${band.label} ${legend.unit}`)
    .join(', ');
  return `${legend.title} legend, ${legend.unit}. Scale: ${scale}. ${legend.description}`;
}
