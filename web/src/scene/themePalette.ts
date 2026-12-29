import type { DimensionsConfig, EntityDimension, ThemeMode } from '../types/tad';

export interface ScenePalette {
  bg: string;
  ground: string;
  plinth: string;
  plinthBorder: string;
  draftingTick: string;
  asphalt: string;
  asphaltWet: string;
  sidewalk: string;
  curb: string;
  markingPrimary: string;
  markingSecondary: string;
  crosswalkBand: string;
  crosswalkStripe: string;
  redLine: string;
  alert: string;
  ehmi: string;
  textPrimary: string;
  textMuted: string;
  hairline: string;
  // Base lighting
  ambientColor: string;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  fillColor: string;
  fillIntensity: number;
  shadowOpacity: number;
  // Tesla Planned Path Ribbon
  pathProceed: string;
  pathYield: string;
  pathDeadlock: string;
  // Vehicles & actors
  egoBody: string;
  egoTrim: string;
  egoGlass: string;
  egoHeadlight: string;
  egoTaillight: string;
  tire: string;
  rim: string;
  wheelArch: string;
  sedanBodies: readonly string[];
  suvBodies: readonly string[];
  taxiBody: string;
  taxiSign: string;
  workTruckCab: string;
  workTruckBed: string;
  workTruckCargo: string;
  heavyTruckCab: string;
  heavyTruckContainer: string;
  semiCab: string;
  semiTrailer: string;
  busBody: string;
  busAccent: string;
  fireTruckBody: string;
  fireTruckTrim: string;
  garbageTruckBody: string;
  garbageTruckHopper: string;
  ambulanceBody: string;
  ambulanceStripe: string;
  scooterBodies: readonly string[];
  bicycleFrame: string;
  riderCoat: string;
  riderHelmets: readonly string[];
  pedestrianBodies: readonly string[];
  pedestrianPants: string;
  pedestrianHead: string;
  strollerFrame: string;
  strollerCanopy: string;
  wheelchairFrame: string;
  flaggerVest: string;
  flaggerPants: string;
  flaggerHelmet: string;
  flaggerBaton: string;
  guardVest: string;
  guardFlag: string;
  // Static street props
  stallCounter: string;
  stallFrame: string;
  stallCargoA: string;
  stallCargoB: string;
  nightStallCanopy: string;
  lanternGlow: string;
  umbrellaPairs: readonly (readonly [string, string])[];
  umbrellaPole: string;
  coneBody: string;
  coneCollar: string;
  coneBase: string;
  barrierConcrete: string;
  soundWallPanel: string;
  soundWallFrame: string;
  gantrySteel: string;
  gantrySign: string;
  arcadePillar: string;
  busShelterFrame: string;
  busShelterGlass: string;
  barricadeYellow: string;
  barricadeDark: string;
  arrowBoardFrame: string;
  arrowBoardLed: string;
  garagePillar: string;
  garageHazardYellow: string;
  mirrorHood: string;
  guardrailSteel: string;
  treeTrunk: string;
  treeFoliage: string;
  islandCurb: string;
  islandFill: string;
  // Weather accents
  rainColor: string;
  fogTint: string;
  streetLampGlow: string;
  // Overlays
  obbNormal: string;
  obbYield: string;
  obbDeadlock: string;
  laneLine: string;
  forbiddenFill: string;
  forbiddenHatch: string;
  occlusionFill: string;
  occlusionEdge: string;
  meterLine: string;
  meterLabelBg: string;
  meterLabelText: string;
  meterLabelBorder: string;
}

export const SCENE_PALETTES: Record<ThemeMode, ScenePalette> = {
  dark: {
    // Portoro Black Marble Studio Finish + Realistic Dark Charcoal Asphalt (roads stay true asphalt, never marble)
    bg: '#1B1B1C',
    ground: '#202123',
    plinth: '#262729',
    plinthBorder: '#474440',
    draftingTick: '#B69A68',
    asphalt: '#2E3033',
    asphaltWet: '#27292C',
    sidewalk: '#383838',
    curb: '#52504C',
    markingPrimary: '#E8E3D8',
    markingSecondary: '#8F8D87',
    crosswalkBand: '#282A2D',
    crosswalkStripe: '#E8E3D8',
    redLine: '#C4554C',
    alert: '#E05252',
    ehmi: '#D69E2E',
    textPrimary: '#E8E3D8',
    textMuted: '#8F8D87',
    hairline: 'rgba(232, 227, 216, 0.09)',
    // Lighting
    ambientColor: '#EFEAE0',
    ambientIntensity: 0.64,
    hemiSky: '#F2EDE3',
    hemiGround: '#242426',
    hemiIntensity: 0.68,
    sunColor: '#FFF9EE',
    sunIntensity: 2.02,
    fillColor: '#CFC7B8',
    fillIntensity: 0.56,
    shadowOpacity: 0.38,
    // Planned Path Ribbon (telemetry ice-blue distinct from amber yield & red deadlock)
    pathProceed: '#64A4D8',
    pathYield: '#D69E2E',
    pathDeadlock: '#E05252',
    // Vehicles & actors
    egoBody: '#F1EFF7',
    egoTrim: '#23222E',
    egoGlass: '#141521',
    egoHeadlight: '#FFF9EC',
    egoTaillight: '#D94B43',
    tire: '#121118',
    rim: '#6D6A7D',
    wheelArch: '#0B0A10',
    sedanBodies: ['#8F8C9E', '#757D90', '#9E978E', '#6B7882', '#8B8096'],
    suvBodies: ['#6F7887', '#8A847D', '#5E6B75', '#837A8C', '#748078'],
    taxiBody: '#E2B429',
    taxiSign: '#FFF2C2',
    workTruckCab: '#5B7A99',
    workTruckBed: '#434252',
    workTruckCargo: '#9A9082',
    heavyTruckCab: '#6A768C',
    heavyTruckContainer: '#B6C0CE',
    semiCab: '#4E627C',
    semiTrailer: '#C8D0DC',
    busBody: '#DCE0E8',
    busAccent: '#48769E',
    fireTruckBody: '#C9443A',
    fireTruckTrim: '#C9CDD6',
    garbageTruckBody: '#D9B132',
    garbageTruckHopper: '#C49A28',
    ambulanceBody: '#F4F1EC',
    ambulanceStripe: '#D64C42',
    scooterBodies: ['#8B9AA2', '#B38E79', '#7E9489', '#9F8FA8', '#BC9D72'],
    bicycleFrame: '#D99E34',
    riderCoat: '#323040',
    riderHelmets: ['#E4E0EC', '#D99B52', '#C9C4D4', '#A9B6BF'],
    pedestrianBodies: ['#9E98B0', '#828DA0', '#AE968B', '#7E948E', '#A48E9D'],
    pedestrianPants: '#2D2C3A',
    pedestrianHead: '#E2DAD0',
    strollerFrame: '#555366',
    strollerCanopy: '#6D8596',
    wheelchairFrame: '#7B8090',
    flaggerVest: '#E0A048',
    flaggerPants: '#2B2A38',
    flaggerHelmet: '#F2EFF7',
    flaggerBaton: '#E85D54',
    guardVest: '#D6A436',
    guardFlag: '#E06C62',
    // Static street props
    stallCounter: '#6B5E53',
    stallFrame: '#3B3849',
    stallCargoA: '#948578',
    stallCargoB: '#585468',
    nightStallCanopy: '#5A3A3D',
    lanternGlow: '#FFB85C',
    umbrellaPairs: [
      ['#AE5F55', '#D2CBC0'],
      ['#586C7E', '#D2CBC0'],
      ['#697E67', '#D2CBC0'],
      ['#A68254', '#D2CBC0'],
    ],
    umbrellaPole: '#504D60',
    coneBody: '#E0653E',
    coneCollar: '#F0EDF6',
    coneBase: '#282634',
    barrierConcrete: '#666473',
    soundWallPanel: '#555766',
    soundWallFrame: '#3C3D4A',
    gantrySteel: '#686B7A',
    gantrySign: '#2C6A4F',
    arcadePillar: '#6E6B78',
    busShelterFrame: '#454756',
    busShelterGlass: '#263442',
    barricadeYellow: '#D4A137',
    barricadeDark: '#262530',
    arrowBoardFrame: '#343340',
    arrowBoardLed: '#FFA630',
    garagePillar: '#5A5866',
    garageHazardYellow: '#D6A42E',
    mirrorHood: '#D9643A',
    guardrailSteel: '#7C808E',
    treeTrunk: '#594A3E',
    treeFoliage: '#3D5744',
    islandCurb: '#363445',
    islandFill: '#2C3B30',
    // Weather accents
    rainColor: '#B8C6D6',
    fogTint: '#1B1B1C',
    streetLampGlow: '#FFD396',
    // Overlays
    obbNormal: '#BDB7AA',
    obbYield: '#D69E2E',
    obbDeadlock: '#E05252',
    laneLine: '#7C7A75',
    forbiddenFill: '#E05252',
    forbiddenHatch: '#E05252',
    occlusionFill: '#E05252',
    occlusionEdge: '#E05252',
    meterLine: '#B69A68',
    meterLabelBg: 'rgba(27, 27, 28, 0.88)',
    meterLabelText: '#E8E3D8',
    meterLabelBorder: 'rgba(182, 154, 104, 0.34)',
  },
  light: {
    // Calacatta Oro Architectural Studio Finish (5-tier hierarchy upgraded from #C2C8D2 baseline):
    // Backdrop #DED9CE > Ground #D5CFC3 > Sidewalk #C9C3B6 > Curb #9E978A > Asphalt #7D7B76 > Markings #F3EFE6
    bg: '#DED9CE',
    ground: '#D5CFC3',
    plinth: '#CCC6B9',
    plinthBorder: '#B9B1A2',
    draftingTick: '#AA8D5D',
    asphalt: '#7D7B76',
    asphaltWet: '#6B6964',
    sidewalk: '#C9C3B6',
    curb: '#9E978A',
    markingPrimary: '#F3EFE6',
    markingSecondary: '#E3DED2',
    crosswalkBand: '#7D7B76',
    crosswalkStripe: '#F3EFE6',
    redLine: '#C23B3B',
    alert: '#C23B3B',
    ehmi: '#AE7214',
    textPrimary: '#292927',
    textMuted: '#62615B',
    hairline: 'rgba(41, 41, 39, 0.10)',
    // Lighting (calibrated for warm Calacatta architectural separation under ACES tone mapping)
    ambientColor: '#F5F0E6',
    ambientIntensity: 0.62,
    hemiSky: '#F3EFE6',
    hemiGround: '#C4BDB0',
    hemiIntensity: 0.48,
    sunColor: '#FFFDF6',
    sunIntensity: 1.50,
    fillColor: '#DDD6C8',
    fillIntensity: 0.40,
    shadowOpacity: 0.28,
    // Planned Path Ribbon
    pathProceed: '#3A78B4',
    pathYield: '#AE7214',
    pathDeadlock: '#C23B3B',
    // Vehicles & actors
    egoBody: '#F4F0E8',
    egoTrim: '#2D2C2A',
    egoGlass: '#242730',
    egoHeadlight: '#FFF9EA',
    egoTaillight: '#C84337',
    tire: '#222120',
    rim: '#82807A',
    wheelArch: '#1B1A19',
    sedanBodies: ['#74726C', '#5E6775', '#877E74', '#636E6A', '#7A727D'],
    suvBodies: ['#5B636E', '#756F68', '#526066', '#6F6875', '#626E66'],
    taxiBody: '#E0AE20',
    taxiSign: '#FFF5D1',
    workTruckCab: '#486580',
    workTruckBed: '#5A5852',
    workTruckCargo: '#9E9384',
    heavyTruckCab: '#566275',
    heavyTruckContainer: '#9CA6B4',
    semiCab: '#445770',
    semiTrailer: '#B0B8C4',
    busBody: '#F2F3F5',
    busAccent: '#3C698F',
    fireTruckBody: '#C43A30',
    fireTruckTrim: '#D6D9DF',
    garbageTruckBody: '#D6A622',
    garbageTruckHopper: '#BD8F1C',
    ambulanceBody: '#FAF9F6',
    ambulanceStripe: '#C84337',
    scooterBodies: ['#57666E', '#8F6A57', '#586B61', '#74637D', '#997A52'],
    bicycleFrame: '#C98F22',
    riderCoat: '#3A3835',
    riderHelmets: ['#FFFFFF', '#B87A2B', '#484744', '#6E7D87'],
    pedestrianBodies: ['#5B5854', '#4F5A69', '#7D6659', '#4E635D', '#6E5A68'],
    pedestrianPants: '#343330',
    pedestrianHead: '#D6C9B8',
    strollerFrame: '#4C4A46',
    strollerCanopy: '#5B7487',
    wheelchairFrame: '#636770',
    flaggerVest: '#C98826',
    flaggerPants: '#2E2D2A',
    flaggerHelmet: '#FFFFFF',
    flaggerBaton: '#C84337',
    guardVest: '#C49222',
    guardFlag: '#C84337',
    // Static street props
    stallCounter: '#7A6D60',
    stallFrame: '#4D4A45',
    stallCargoA: '#9C8E7E',
    stallCargoB: '#6B6760',
    nightStallCanopy: '#7A4649',
    lanternGlow: '#F5A63B',
    umbrellaPairs: [
      ['#B5584B', '#F4F1EA'],
      ['#4F6475', '#F4F1EA'],
      ['#5E735C', '#F4F1EA'],
      ['#A67B46', '#F4F1EA'],
    ],
    umbrellaPole: '#54524C',
    coneBody: '#D45632',
    coneCollar: '#FFFFFF',
    coneBase: '#3D3B37',
    barrierConcrete: '#A8A59C',
    soundWallPanel: '#96948C',
    soundWallFrame: '#6B6962',
    gantrySteel: '#7D7B74',
    gantrySign: '#2A6B4F',
    arcadePillar: '#B8B4A9',
    busShelterFrame: '#585650',
    busShelterGlass: '#6C8090',
    barricadeYellow: '#D49E2A',
    barricadeDark: '#363430',
    arrowBoardFrame: '#403E3A',
    arrowBoardLed: '#E88B1A',
    garagePillar: '#99958B',
    garageHazardYellow: '#CF9C24',
    mirrorHood: '#CF5832',
    guardrailSteel: '#999C9E',
    treeTrunk: '#6E5A49',
    treeFoliage: '#5C7A60',
    islandCurb: '#B8B4A8',
    islandFill: '#9AA895',
    // Weather accents
    rainColor: '#66788E',
    fogTint: '#DED9CE',
    streetLampGlow: '#F5B864',
    // Overlays
    obbNormal: '#62615B',
    obbYield: '#AE7214',
    obbDeadlock: '#C23B3B',
    laneLine: '#858176',
    forbiddenFill: '#C23B3B',
    forbiddenHatch: '#C23B3B',
    occlusionFill: '#C23B3B',
    occlusionEdge: '#C23B3B',
    meterLine: '#AA8D5D',
    meterLabelBg: 'rgba(232, 227, 216, 0.90)',
    meterLabelText: '#292927',
    meterLabelBorder: 'rgba(170, 141, 93, 0.36)',
  },
};

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Look up an entity or static prop dimension from dimensions.json (1:1 meters),
 * falling back cleanly only when dimensions has not loaded yet.
 */
export function getMetricDim(
  dimensions: DimensionsConfig | null | undefined,
  key: string,
  fallback: { length: number; width: number; height: number; radius?: number; pole_radius?: number }
): { length: number; width: number; height: number; radius: number; pole_radius: number } {
  const entry: EntityDimension | undefined = dimensions?.entities?.[key];
  const length = entry?.length ?? fallback.length;
  const width = entry?.width ?? entry?.depth ?? fallback.width;
  const height = entry?.height ?? fallback.height;
  const radius =
    entry?.radius ??
    (entry?.diameter ? entry.diameter * 0.5 : undefined) ??
    fallback.radius ??
    Math.max(length, width) * 0.5;
  const pole_radius = entry?.pole_radius ?? fallback.pole_radius ?? 0.05;
  return { length, width, height, radius, pole_radius };
}
