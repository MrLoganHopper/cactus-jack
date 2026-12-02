// Typed configuration for the whole experience. Every value here is serializable
// (numbers, strings, booleans, fixed-length number arrays) so presets round-trip
// through JSON. Three.js objects never live in config.

export type Vec3 = [number, number, number];

export const ARCHETYPES = ['open', 'corridor', 'underpass', 'elevated', 'tunnel', 'desolate'] as const;
export type ArchetypeId = (typeof ARCHETYPES)[number];
export type ModuleId = ArchetypeId | 'junction' | 'connector';

export const ASSET_IDS = [
  'carInterior',
  'steeringWheel',
  'roadStraight',
  'junction',
  'retainingWall',
  'bridgeDeck',
  'pillar',
  'tunnelShell',
  'barrier',
  'streetLamp',
  'concreteCube',
  'grass',
  'roadMarking',
  // Whole-module overrides: one Blender set replaces every placeholder in that module.
  'moduleOpen',
  'moduleCorridor',
  'moduleUnderpass',
  'moduleElevated',
  'moduleTunnel',
  'moduleDesolate',
  'moduleJunction',
  'moduleConnector',
  'destinationSet',
] as const;
export type AssetId = (typeof ASSET_IDS)[number];

export interface AssetSpec {
  /**
   * Local URL such as /models/pillar.glb. Empty string = use procedural fallback.
   * Module assets accept several comma-separated URLs; each chunk picks one by its seed.
   */
  url: string;
  position: Vec3;
  rotation: Vec3; // radians, XYZ euler
  scale: Vec3;
  castShadow: boolean;
  receiveShadow: boolean;
  /**
   * How a per-prop GLB fits the placeholder it replaces:
   * none = authored size, base-center at the placeholder's anchor;
   * height = scale Y so it spans the placeholder's height (pillars, poles);
   * box = scale X/Y/Z to the placeholder box (decks, walls, markings).
   */
  fit: AssetFit;
  /** Mesh name -> material preset key (asphalt, concrete, concreteDark, grass, cabin, cabinDark, marking). */
  materialOverrides: Record<string, string>;
}

export type AssetFit = 'none' | 'height' | 'box';

export interface HeadlightConfig {
  enabled: boolean;
  position: Vec3; // vehicle-local
  target: Vec3; // vehicle-local
  color: string;
  intensity: number;
  angle: number; // radians
  penumbra: number;
  distance: number;
  decay: number;
  castShadow: boolean;
  shadowBias: number;
  shadowNormalBias: number;
}

export type ToneMapMode = 'aces' | 'agx' | 'neutral' | 'reinhard' | 'linear';
export type QualityPreset = 'low' | 'medium' | 'high';

export interface Config {
  schemaVersion: number;
  name: string;
  drive: {
    /** Seconds from the first click (engine start) until the car pulls away. */
    startDelay: number;
    cruiseSpeed: number;
    turnSpeed: number;
    acceleration: number;
    braking: number;
    maxLateralOffset: number;
    steeringDamping: number;
    lateralReturnDamping: number;
    wheelMaxAngle: number;
    turnWheelGain: number;
    wheelDamping: number;
    visualYawGain: number;
    decisionWindow: number;
    decisionDistance: number;
    junctionRecenterDistance: number;
  };
  route: {
    seed: number;
    junctionCount: number;
    minSegmentsBetweenJunctions: number;
    maxSegmentsBetweenJunctions: number;
    terminalLeadInCount: number;
    moduleWeights: Record<ArchetypeId, number>;
    allowRepeats: boolean;
    reserveDesolateForFinale: boolean;
    behindCount: number;
    aheadCount: number;
    autoBufferFromFog: boolean;
  };
  world: {
    straightLength: number;
    roadWidth: number;
    /** Grass blades along the road and clumps in the ending field (off = bare ground). */
    grass: boolean;
    laneOffset: number;
    junctionSize: number;
    shoulderWidth: number;
    /** Lane lines painted into the asphalt shader (faded and worn by materials.roadWear). */
    laneMarkings: boolean;
    markingColor: string;
    edgeMarkingColor: string;
    markingWidth: number;
    dashLength: number;
    dashGap: number;
    connectorLength: number;
    connectorFadeAt: number;
    modules: {
      /** `posts`: short concrete posts along the shoulders, every postInterval m. */
      open: { posts: boolean; postInterval: number; terrainTint: string; distantSpans: number };
      corridor: { wallHeight: number; wallOffset: number; panelSpacing: number };
      underpass: { bridgeCount: number; deckHeight: number; pillarSpacing: number; skewDeg: number };
      elevated: { terrainDrop: number; barrierHeight: number; distantSpans: number };
      /** `galleryChance`: share of tunnels with one side open onto columns (avalanche-gallery style). */
      tunnel: { ceilingHeight: number; halfWidth: number; lampInterval: number; lampBrightness: number; galleryChance: number };
      desolate: { fogMultiplier: number; vegetationDensity: number; lightInterval: number };
      junction: { cornerProps: boolean; crosswalks: boolean };
    };
    /** Interchange layer: overpasses, parallel viaducts and their piers (all straight modules). */
    structures: {
      flyoverChance: number;
      flyoversPerModule: number;
      viaductChance: number;
      pierSpacing: number;
      minHeight: number;
      maxHeight: number;
      curveAmount: number;
      underDeckLamps: boolean;
    };
  };
  camera: {
    fov: number;
    /** Screen fit: the view always shows at least this aspect's frame (16:9), widening the fov on taller windows. 0 = off. */
    fitAspect: number;
    eye: Vec3; // vehicle-local
    pitchDeg: number;
    yawDeg: number;
    rollDeg: number;
    /** Overall ride motion (0.006 = a normal road; 0 = perfectly still camera). */
    shakeAmplitude: number;
    /** Suspension: body bounce frequency (Hz) and damping ratio (low = floaty, high = stiff). */
    suspensionHz: number;
    suspensionDamping: number;
    /** Ride detail scales: road unevenness, engine/tire buzz, expansion-joint thumps, head lag, dive/squat/lean. */
    roadRoughness: number;
    vibration: number;
    jointBumps: number;
    headBob: number;
    bodyLean: number;
    /** Sideways head sway in corners (the cabin drifts across the view). */
    headSway: number;
    /** How far the view turns toward a lane change while steering with the arrow keys (deg). */
    steerLookDeg: number;
    /** Head-look while driving: how far the mouse turns the view left/right and up/down (deg at the screen edge). */
    mouseLookYawDeg: number;
    mouseLookPitchDeg: number;
    turnRollDeg: number;
    lookIntoTurn: number;
    near: number;
    far: number;
    showInterior: boolean;
  };
  lighting: {
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    dirColor: string;
    dirIntensity: number;
    dirPosition: Vec3;
    headlightMaster: number;
    headlightLeft: HeadlightConfig;
    headlightRight: HeadlightConfig;
    practicalColor: string;
    practicalIntensity: number;
    practicalDistance: number;
    practicalDecay: number;
    practicalPoolSize: number;
    practicalEmissive: number;
    dashboardGlow: number;
  };
  atmosphere: {
    background: string;
    fogColor: string;
    fogDensity: number;
    /** Depth-based atmosphere pass (needs post.enabled). Off = plain scene fog. */
    volumetric: boolean;
    /** Extra density in a layer hugging the ground, and how fast it thins with height (m). */
    heightFog: number;
    heightFalloff: number;
    /** How much the headlights light up the fog ahead, and how far that glow reaches. */
    beamScatter: number;
    beamRange: number;
    /** Halos around lamps in the haze. */
    lampGlow: number;
    lampGlowSize: number;
    /** Sky light from the fog (reflections on wet road, soft fill on everything). */
    envIntensity: number;
  };
  materials: {
    asphalt: string;
    asphaltRoughness: number;
    concrete: string;
    concreteRoughness: number;
    concreteDark: string;
    grass: string;
    grassRoughness: number;
    /** Dried verge grass blades. */
    dryGrass: string;
    shoulder: string;
    cabin: string;
    cabinDark: string;
    cabinRoughness: number;
    noiseAmount: number;
    noiseScale: number;
    weathering: number;
    grime: number;
    bump: number;
    seamSpacing: number;
    /** Standing water on road and in field furrows (0 = dry). */
    wetness: number;
    /** Worn wheel ruts and faded lane paint. */
    roadWear: number;
    cracks: number;
    /** Formwork detail on cast walls: panel joints, tie holes, runs (0 = plain). */
    formwork: number;
    concreteTextureUrl: string;
    asphaltTextureUrl: string;
    textureRepeat: number;
  };
  post: {
    enabled: boolean;
    graded: boolean;
    exposure: number;
    toneMapping: ToneMapMode;
    contrast: number;
    saturation: number;
    lift: number;
    gamma: number;
    gain: number;
    shadowTint: string;
    highlightTint: string;
    tintAmount: number;
    bloomEnabled: boolean;
    bloomIntensity: number;
    bloomThreshold: number;
    bloomSmoothing: number;
    vignetteEnabled: boolean;
    vignetteOffset: number;
    vignetteDarkness: number;
    grainEnabled: boolean;
    grainAmount: number;
    grainSize: number;
    grainSpeed: number;
    grainLuminanceResponse: number;
    multisampling: number;
  };
  quality: {
    preset: QualityPreset;
    dpr: number;
    shadows: boolean;
    shadowMapSize: number;
  };
  ending: {
    seed: number;
    entrySpeed: number;
    brakeDistance: number;
    stopZ: number;
    /** The slab at the end: width, height, depth (m), its turn about Y (deg) and its base-center position. */
    slabSize: Vec3;
    slabYawDeg: number;
    cubePosition: Vec3;
    cubeColor: string;
    cubeRoughness: number;
    approachLength: number;
    approachStartWidth: number;
    approachEndWidth: number;
    fieldColor: string;
    background: string;
    fogColor: string;
    fogDensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    moonColor: string;
    moonIntensity: number;
    moonPosition: Vec3;
    distantStructures: boolean;
    exposureOffset: number;
    headlightScale: number;
    fadeOut: number;
    fadeIn: number;
    freezeOnHold: boolean;
    /** Grass clumps in the field around the slab. */
    grass: boolean;
    /** Placeholder text drawn on the floating text plane until `textUrl` exists. */
    productName: string;
    productPrice: string;
    /** Over the last exitDistance m the windshield opens up and the cabin slides back past the camera, revealing the end frame. */
    exitDistance: number;
    /** Fraction of the transition over which the (initially small) windshield opens back to full size. */
    windshieldOpen: number;
    /** Final camera: eye (vehicle-local, m) and pitch (deg) once out of the cabin. */
    finalEye: Vec3;
    finalPitchDeg: number;
    /** The dark box frame (final-camera space, m): depth to its opening, half width, top and bottom of the opening. */
    frameDistance: number;
    frameHalfWidth: number;
    frameTop: number;
    frameBottom: number;
    /** Wall color: flat black like the cabin frame, with a hard edge at the opening. */
    frameColor: string;
    /** Floating text: image (public/), position in final-camera space (m), width (m), tilt against the mouse (deg), float (m). */
    textUrl: string;
    textOffset: Vec3;
    textWidth: number;
    textTiltDeg: number;
    textFloat: number;
    /** Small square button under the text (image optional); fires a window 'inevitable:add-to-cart' event. */
    button: boolean;
    buttonUrl: string;
    buttonOffset: Vec3;
    buttonSize: number;
    /** Logo width at the frame opening's bottom-right (uses cabin.logoUrl). */
    endLogoWidth: number;
    /** Mouse parallax once stopped: how far the camera slides (m) and the distance it keeps looking at (m). */
    orbitX: number;
    orbitY: number;
    orbitFocus: number;
  };
  /** Driver's-eye framing. All positions are relative to camera.eye (x right, y up, -z forward). */
  cabin: {
    frameDistance: number;
    windowLeft: number;
    windowRight: number;
    windowTop: number;
    windowBottom: number;
    windowTopRadius: number;
    windowBottomRadius: number;
    frameColor: string;
    /** Windshield shape: how far the A-pillars lean in at the roof, the dash line's crown, the cowl over the gauges. */
    pillarSlant: number;
    dashCurve: number;
    binnacleWidth: number;
    binnacleHeight: number;
    /** Logo on the glass, bottom-right of the windshield (image in public/). Empty = none. */
    logoUrl: string;
    logoWidth: number;
    logoMargin: number;
    logoOpacity: number;
    mirror: boolean;
    mirrorPosition: Vec3;
    mirrorWidth: number;
    mirrorHeight: number;
    ornament: boolean;
    wiper: boolean;
    wiperStart: Vec3;
    wiperEnd: Vec3;
    wheelPosition: Vec3;
    wheelTiltDeg: number;
    wheelRadius: number;
    wheelThickness: number;
    gaugePosition: Vec3;
    gaugeWidth: number;
    screenPosition: Vec3;
    screenWidth: number;
    screenTiltDeg: number;
    /** Radio lights: blur of the lit text/icons and of the wider glow around them (px on the 512 px display). */
    screenBlur: number;
    screenGlow: number;
    glowColor: string;
    /** Blinker arrows and the mirror status light. */
    accentColor: string;
    glowIntensity: number;
    glowLight: number;
  };
  audio: {
    enabled: boolean;
    autoplay: boolean;
    volume: number;
    pauseWithExperience: boolean;
    fadeAtEnding: boolean;
    playlistUrl: string;
    /** Engine start on the first click: a recording if one exists at this path, otherwise a synthesized one. */
    engineStartUrl: string;
    engineVolume: number;
    /** In the car the music plays through a radio effect: its level (fraction of volume), how much of the effect, dropouts and static (0-1). It opens up to clean, full volume as you leave the car at the ending. */
    radioVolume: number;
    /** Music level once out of the car at the ending, as a multiple of volume (a limiter keeps it clean). */
    endVolume: number;
    radioAmount: number;
    radioDropouts: number;
    radioStatic: number;
  };
  assets: Record<AssetId, AssetSpec>;
}

export type ConfigGroupKey = Exclude<keyof Config, 'schemaVersion' | 'name'>;
