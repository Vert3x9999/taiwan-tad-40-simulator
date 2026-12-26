export type ThemeMode = 'dark' | 'light';

export interface ScenePalette {
  bg: string;
  ground: string;
  plinth: string;
  plinthBorder: string;
  draftingTick: string;
  asphalt: string;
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
  // Lighting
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
  // Vehicles & actors
  egoBody: string;
  egoTrim: string;
  egoGlass: string;
  egoHeadlight: string;
  egoTaillight: string;
  tire: string;
  rim: string;
  sedanBodies: readonly string[];
  workTruckCab: string;
  workTruckBed: string;
  workTruckCargo: string;
  heavyTruckCab: string;
  heavyTruckContainer: string;
  ambulanceBody: string;
  ambulanceStripe: string;
  scooterBodies: readonly string[];
  riderCoat: string;
  riderHelmets: readonly string[];
  pedestrianBodies: readonly string[];
  pedestrianHead: string;
  flaggerVest: string;
  flaggerPants: string;
  flaggerHelmet: string;
  flaggerBaton: string;
  // Static props
  stallCounter: string;
  stallFrame: string;
  stallCargoA: string;
  stallCargoB: string;
  umbrellaPairs: readonly (readonly [string, string])[];
  umbrellaPole: string;
  coneBody: string;
  coneCollar: string;
  coneBase: string;
  islandCurb: string;
  islandFill: string;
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
    bg: '#0B0A10',
    ground: '#0D0C13',
    plinth: '#12111B',
    plinthBorder: '#282638',
    draftingTick: '#EDEAF4',
    asphalt: '#1E1D28',
    sidewalk: '#252432',
    curb: '#353246',
    markingPrimary: '#D8D4E3',
    markingSecondary: '#7A758E',
    crosswalkBand: '#201F2B',
    crosswalkStripe: '#E2DFEC',
    redLine: '#C4554C',
    alert: '#E06C62',
    ehmi: '#D99B52',
    textPrimary: '#EDEAF4',
    textMuted: '#7C778E',
    hairline: 'rgba(237, 234, 244, 0.08)',
    // Lighting — boosted ~18% key directional contrast for crisp chamfers, umbrellas, cones & flagger
    ambientColor: '#E0DDF0',
    ambientIntensity: 0.68,
    hemiSky: '#E6E3F5',
    hemiGround: '#201E2C',
    hemiIntensity: 0.66,
    sunColor: '#FFF8EE',
    sunIntensity: 1.85,
    fillColor: '#B5BED9',
    fillIntensity: 0.52,
    shadowOpacity: 0.42,
    // Vehicles & actors — crisp matte/satin contrast against #17161F charcoal asphalt
    egoBody: '#EAE8F2',
    egoTrim: '#23222E',
    egoGlass: '#161520',
    egoHeadlight: '#F4F1E8',
    egoTaillight: '#C94E46',
    tire: '#121118',
    rim: '#595668',
    sedanBodies: ['#8F8C9E', '#757B8C', '#9E978F', '#6B7680', '#877F91'],
    workTruckCab: '#627991',
    workTruckBed: '#454352',
    workTruckCargo: '#948B7E',
    heavyTruckCab: '#747A8A',
    heavyTruckContainer: '#A09CA8',
    ambulanceBody: '#F2EFEA',
    ambulanceStripe: '#D44D42',
    scooterBodies: ['#8B9AA2', '#AD8E7D', '#7E9187', '#9F8FA8', '#B89B74'],
    riderCoat: '#323040',
    riderHelmets: ['#E4E0EC', '#D99B52', '#C9C4D4', '#A9B6BF'],
    pedestrianBodies: ['#9A94AC', '#828C9E', '#A89489', '#7E918B', '#9E8B98'],
    pedestrianHead: '#E2DAD0',
    flaggerVest: '#D99B52',
    flaggerPants: '#2C2B38',
    flaggerHelmet: '#F0EDF5',
    flaggerBaton: '#E06C62',
    // Static props
    stallCounter: '#64594F',
    stallFrame: '#3A3747',
    stallCargoA: '#8B7E72',
    stallCargoB: '#534F61',
    umbrellaPairs: [
      ['#A65E54', '#CDC6BC'],
      ['#586978', '#CDC6BC'],
      ['#697A67', '#CDC6BC'],
      ['#9E7D54', '#CDC6BC'],
    ],
    umbrellaPole: '#4B485A',
    coneBody: '#DC6540',
    coneCollar: '#EDEAF4',
    coneBase: '#282633',
    islandCurb: '#323040',
    islandFill: '#2A362D',
    // Overlays
    obbNormal: '#9E99B0',
    obbYield: '#D99B52',
    obbDeadlock: '#E06C62',
    laneLine: '#7C778E',
    forbiddenFill: '#E06C62',
    forbiddenHatch: '#E06C62',
    occlusionFill: '#E06C62',
    occlusionEdge: '#E06C62',
    meterLine: '#A8A3BA',
    meterLabelBg: 'rgba(18, 17, 25, 0.88)',
    meterLabelText: '#EDEAF4',
    meterLabelBorder: 'rgba(237, 234, 244, 0.16)',
  },
  light: {
    bg: '#F7F6F2',
    ground: '#F1EFE9',
    plinth: '#ECEAE2',
    plinthBorder: '#D4D0C5',
    draftingTick: '#141416',
    asphalt: '#E6E4DD',
    sidewalk: '#DAD7CE',
    curb: '#CBC8BE',
    markingPrimary: '#3D3B37',
    markingSecondary: '#8A867D',
    crosswalkBand: '#DCD9D0',
    crosswalkStripe: '#FFFFFF',
    redLine: '#C84337',
    alert: '#C84337',
    ehmi: '#B87A2B',
    textPrimary: '#141416',
    textMuted: '#6D6B65',
    hairline: 'rgba(20, 20, 22, 0.09)',
    // Lighting — crisp architectural drafting-table daylight
    ambientColor: '#FFFDF8',
    ambientIntensity: 0.82,
    hemiSky: '#FFFFFF',
    hemiGround: '#D6D2C7',
    hemiIntensity: 0.56,
    sunColor: '#FFFBF2',
    sunIntensity: 1.62,
    fillColor: '#D6DEE8',
    fillIntensity: 0.4,
    shadowOpacity: 0.22,
    // Vehicles & actors — strong architectural scale-model silhouette on #E6E4DD slate
    egoBody: '#FFFFFF',
    egoTrim: '#2D2C2A',
    egoGlass: '#26272E',
    egoHeadlight: '#FFF9EA',
    egoTaillight: '#C84337',
    tire: '#222120',
    rim: '#7D7B75',
    sedanBodies: ['#74726C', '#5E6570', '#857C72', '#646E6A', '#78707A'],
    workTruckCab: '#4B637A',
    workTruckBed: '#5A5852',
    workTruckCargo: '#9E9384',
    heavyTruckCab: '#5B616E',
    heavyTruckContainer: '#8C8982',
    ambulanceBody: '#FAF9F6',
    ambulanceStripe: '#C84337',
    scooterBodies: ['#57666E', '#8F6A57', '#586B61', '#74637D', '#997A52'],
    riderCoat: '#3A3835',
    riderHelmets: ['#FFFFFF', '#B87A2B', '#484744', '#6E7D87'],
    pedestrianBodies: ['#5B5854', '#4F5A69', '#7D6659', '#4E635D', '#6E5A68'],
    pedestrianHead: '#D6C9B8',
    flaggerVest: '#B87A2B',
    flaggerPants: '#2E2D2A',
    flaggerHelmet: '#FFFFFF',
    flaggerBaton: '#C84337',
    // Static props
    stallCounter: '#7A6D60',
    stallFrame: '#4D4A45',
    stallCargoA: '#9C8E7E',
    stallCargoB: '#6B6760',
    umbrellaPairs: [
      ['#B5584B', '#F4F1EA'],
      ['#4F6475', '#F4F1EA'],
      ['#5E735C', '#F4F1EA'],
      ['#A67B46', '#F4F1EA'],
    ],
    umbrellaPole: '#54524C',
    coneBody: '#D15532',
    coneCollar: '#FFFFFF',
    coneBase: '#3D3B37',
    islandCurb: '#B8B4A8',
    islandFill: '#9AA895',
    // Overlays
    obbNormal: '#4F4D47',
    obbYield: '#B87A2B',
    obbDeadlock: '#C84337',
    laneLine: '#6D6B65',
    forbiddenFill: '#C84337',
    forbiddenHatch: '#C84337',
    occlusionFill: '#C84337',
    occlusionEdge: '#C84337',
    meterLine: '#3D3B37',
    meterLabelBg: 'rgba(255, 255, 255, 0.92)',
    meterLabelText: '#141416',
    meterLabelBorder: 'rgba(20, 20, 22, 0.16)',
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
