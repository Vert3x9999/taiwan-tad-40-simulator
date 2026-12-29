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
    bg: '#141821',
    ground: '#171C26',
    plinth: '#1C222E',
    plinthBorder: '#2D3546',
    draftingTick: '#E7EBF2',
    asphalt: '#282F3D',
    asphaltWet: '#2B3445',
    sidewalk: '#343C4C',
    curb: '#4D576B',
    markingPrimary: '#E4E8F0',
    markingSecondary: '#8A94A6',
    crosswalkBand: '#232936',
    crosswalkStripe: '#E8ECF4',
    redLine: '#C4554C',
    alert: '#E05252',
    ehmi: '#D99B26',
    textPrimary: '#E7EBF2',
    textMuted: '#98A2B3',
    hairline: 'rgba(235, 240, 248, 0.08)',
    // Lighting
    ambientColor: '#E4E9F4',
    ambientIntensity: 0.64,
    hemiSky: '#EAF0FA',
    hemiGround: '#222836',
    hemiIntensity: 0.68,
    sunColor: '#FFF9F0',
    sunIntensity: 2.0,
    fillColor: '#AEC2E0',
    fillIntensity: 0.60,
    shadowOpacity: 0.40,
    // Planned Path Ribbon
    pathProceed: '#4E85F6',
    pathYield: '#D99B26',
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
    rainColor: '#B8CDE8',
    fogTint: '#141821',
    streetLampGlow: '#FFD396',
    // Overlays
    obbNormal: '#98A2B3',
    obbYield: '#D99B26',
    obbDeadlock: '#E05252',
    laneLine: '#697487',
    forbiddenFill: '#E05252',
    forbiddenHatch: '#E05252',
    occlusionFill: '#E05252',
    occlusionEdge: '#E05252',
    meterLine: '#98A2B3',
    meterLabelBg: 'rgba(24, 28, 36, 0.86)',
    meterLabelText: '#E7EBF2',
    meterLabelBorder: 'rgba(235, 240, 248, 0.14)',
  },
  light: {
    // 5-Tier Neutral Grayscale Hierarchy (upgraded from #C2C8D2 baseline):
    // Ground #E2E6EE > Sidewalk #CED4DF > Curb (15cm) #A3ACBA > Asphalt #8E96A4 > Markings #F7F8FA & Model Y
    bg: '#DDE2EA',
    ground: '#E2E6EE',
    plinth: '#D9DFE8',
    plinthBorder: '#C3CBD7',
    draftingTick: '#1B202A',
    asphalt: '#8E96A4',
    asphaltWet: '#7A8392',
    sidewalk: '#CED4DF',
    curb: '#A3ACBA',
    markingPrimary: '#F7F8FA',
    markingSecondary: '#E7EBF2',
    crosswalkBand: '#8E96A4',
    crosswalkStripe: '#F7F8FA',
    redLine: '#C53A3A',
    alert: '#C53A3A',
    ehmi: '#B57614',
    textPrimary: '#1B202A',
    textMuted: '#535E70',
    hairline: 'rgba(15, 23, 42, 0.10)',
    // Lighting (calibrated so 5-tier grayscale reads with crisp architectural separation under ACES tone mapping)
    ambientColor: '#F5F7FA',
    ambientIntensity: 0.62,
    hemiSky: '#F7F8FA',
    hemiGround: '#C5CCD8',
    hemiIntensity: 0.48,
    sunColor: '#FFFDF7',
    sunIntensity: 1.52,
    fillColor: '#CBD8EA',
    fillIntensity: 0.40,
    shadowOpacity: 0.28,
    // Planned Path Ribbon
    pathProceed: '#2B66E3',
    pathYield: '#B57614',
    pathDeadlock: '#C53A3A',
    // Vehicles & actors
    egoBody: '#FFFFFF',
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
    rainColor: '#5B7494',
    fogTint: '#DDE2EA',
    streetLampGlow: '#F5B864',
    // Overlays
    obbNormal: '#535E70',
    obbYield: '#B57614',
    obbDeadlock: '#C53A3A',
    laneLine: '#697487',
    forbiddenFill: '#C53A3A',
    forbiddenHatch: '#C53A3A',
    occlusionFill: '#C53A3A',
    occlusionEdge: '#C53A3A',
    meterLine: '#535E70',
    meterLabelBg: 'rgba(247, 248, 250, 0.88)',
    meterLabelText: '#1B202A',
    meterLabelBorder: 'rgba(15, 23, 42, 0.12)',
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
