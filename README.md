# INEVITABLE

A night drive seen from the driver's seat. The car moves on its own. Left/right steer gently and choose at intersections. Every route ends at the same concrete cube in a grass field.

This repository is the **engineering skeleton**: procedural placeholder geometry, a deterministic route/driving simulation, a shared post pipeline and a Studio mode where every visual parameter is a live control. It is built to be re-skinned, not to be the final artwork.

## Quick start

```bash
npm install
npm run dev
```

- Experience: http://localhost:5173/
- Studio: http://localhost:5173/?mode=studio

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run test` | Vitest unit tests (simulation, routes, config) |
| `npm run typecheck` | TypeScript only |

No network, models or audio are needed. Everything renders from primitives.

## Controls

| Key | Experience | Studio |
|---|---|---|
| ← / → (or A / D) | Steer; inside a junction's decision window, the latest press picks the exit | same |
| (nothing) | Continue straight | same |
| Esc | Pause / resume | Pause / resume |
| R | Restart from the configured seed | Restart / regenerate |

**Start:** there's no start screen text. The car sits dark (headlights, gauges, radio and cabin glow all off) until someone clicks anywhere (or presses Enter/Space). That turns the key: the engine-start sound plays, the dash lights up and dims while the starter cranks, the engine catches, the headlights flicker on, then the radio, and the car pulls away after `drive.startDelay` seconds (2.6). The sound is synthesized unless you put a recording at **`public/audio/engine-start.mp3`** (`audio.engineStartUrl`, volume `audio.engineVolume`). Studio starts with everything already on. Timing of the flicker is in `src/vehicle/ignition.ts`.

**Performance note:** never add or remove a light (or hide a group containing one) mid-drive. The number of lights is compiled into every lit shader, so changing it makes every material on screen recompile at once, which freezes the page and on Windows can reset the GPU ("graphics context was lost"). Dim lights to 0 instead. Shaders are also compiled in the background shortly after the drive starts (`src/rendering/ShaderWarmup.tsx`).

**Radio:** the red screen in the dash starts the first track as it lights up after the engine starts. While you're in the car the music sounds like it's coming out of the car radio: band-limited, a little overdriven, much quieter (`audio.radioVolume`, 12%), with occasional reception dropouts (`audio.radioDropouts`) and faint static (`audio.radioStatic`). As you leave the car at the ending it crossfades to the clean recording and gets much louder (`audio.endVolume`, 4x `audio.volume`; about 10x the in-car level). A limiter in front of the speakers keeps that clean: music is already mastered near full scale, so the size of the jump mostly comes from how quiet the in-car radio is. `audio.radioAmount` 0 turns the effect off. Code: `src/audio/RadioFX.ts`. Its lights are softly out of focus with a wide halo (`cabin.screenBlur`, `cabin.screenGlow`). Click its left third to go back, the middle to play or pause, and the right third to skip.

Inside the decision window, a green blinker on the cluster shows the latched exit. Pressing both arrows at once counts as straight. Keys are released on blur, tab hide and pause, and the Studio never captures keys while you type in a control.

## Studio mode (`/?mode=studio`)

The Studio uses the same Canvas, scene and renderer as the Experience, plus:

- **Leva panel (right)**, generated from the typed config:
  - **Studio:** pause, step one frame, restart/regenerate, jump to ending, preview any module, preview junction exit, scrub distance.
  - **view:** free/orbit camera (restores the driver view when unticked; never moves the car), hide cabin, freeze grain/shake, infinite drive.
  - **debug:** lane paths, sockets, world axes, light helpers.
  - **Screenshot PNG:** composited, without UI or debug helpers.
  - **Groups:** Post, Camera, Cabin, Lighting, Atmosphere, Materials, Vehicle, Route (regen), World, Ending, Quality, Audio, Assets. Each group has a "↺ reset" button.
- **Studio panel (bottom-left):**
  - Live diagnostics: fps, frame time, draw calls, triangles, segments, lamps, phase, node, speed, latch, choices.
  - Built-in presets, JSON export/copy/import/paste, reset all.
  - An auto-saved localStorage draft, restored with validation on reload.
  - Session-only local GLB upload per asset id.
  - Warnings (bad presets, broken assets).

Most settings are **live**. Anything under `route.*`, plus `world.straightLength/junctionSize/laneOffset/connector*` and `ending.seed`, changes the route itself, so the panel shows *Regenerate now* instead of rebuilding mid-drive. Edits in other groups are kept when you regenerate.

The dev build also exposes `window.__inevitable` (`runtime`, `useStore`) for console tinkering:

```js
__inevitable.useStore.getState().setConfigPath('post.grainAmount', 0.6)
```

## How to make it look the way you want (look-dev workflow)

1. **Compose one frame first.** Open Studio, pick *preview module → underpass* (or corridor), scrub to a good distance (scrubbing pauses), and tick *freeze grain/shake*. Load the `neutral-lookdev` preset, which keeps only the display transform. Set framing in **Camera** (`eye`, `pitchDeg`, `fov`), then road proportions in **World** (`roadWidth`, module heights and offsets).
2. **Light before you grade.**
   - In **Lighting**: dark hemisphere fill, aim `headlightLeft/Right` (position, target, angle, penumbra, decay), then add practicals (`practicalIntensity`, `practicalColor`).
   - In **Atmosphere**: set `fogDensity` so distant structures dissolve.
   - Fix light and material values before reaching for exposure. Export a JSON and take a screenshot as your neutral reference.
3. **Materials.** In **Materials**, `noiseAmount` and `noiseScale` drive world-space stains and patching on concrete and asphalt. Keep albedos muted and let light reveal form. Swap placeholder GLBs one at a time (below) and re-check sockets and camera after each.
4. **Grade together.** Load `night-film` and compare open road, tunnel and the ending (*jump to ending*) side by side.
   - In **Post**, start with `shadowTint`/`highlightTint`/`tintAmount` (cool shadows, warm highlights), then `contrast`, `saturation`, lift/gamma/gain.
   - Add `bloom*` gently, then grain last (`grainAmount`, `grainSize`, `grainLuminanceResponse`).
   - `graded = false` gives a raw-but-valid view for A/B.
5. **Judge in motion.** Untick freeze and drive. Tune the ride (`shakeAmplitude`, `suspensionHz`, `suspensionDamping`), `turnRollDeg`, `lookIntoTurn`, wheel damping and turn speed while moving, not on stills. Check that all three exits land on the same composed ending.
6. **Save versioned presets** (`name` field, then Export) and keep before/after captures.

For heavier grading (for example a DaVinci Resolve LUT) see *P1 / not yet implemented*.

## Fog and atmosphere (Studio → Atmosphere)

The experience boots with the **`heavy-fog`** preset. Fog is a depth-based post pass (`src/rendering/AtmosphereEffect.ts`), so the sky, the structures and the road all dissolve into the same haze.

| Setting | What it does |
|---|---|
| `fogColor`, `fogDensity` | Color and thickness of the haze |
| `heightFog`, `heightFalloff` | Extra density hugging the ground, and how quickly it thins with height. Decks overhead stay readable while the road ahead dissolves. |
| `beamScatter`, `beamRange` | How much the headlights light up the fog ahead of the car |
| `lampGlow`, `lampGlowSize` | Halos around nearby lamps in the haze |
| `volumetric` | Turn the pass off to use plain scene fog. The pass needs `post.enabled`. |

Darker nearby concrete reads better against the haze, so keep `lighting.hemiIntensity` low and use `post.exposure` to set the overall brightness. Other looks: `fog-interchange` is lighter fog and `night-film` is the original blue night.

## Surfaces and realism (Studio → Materials, World)

`heavy-fog` is fully monochrome: every color is a neutral grey and `post.saturation` is 0. The dash follows `cabin.glowColor` and `cabin.accentColor` (blinker arrows, mirror LED), both white here.

| Setting | What it does |
|---|---|
| `materials.wetness` | Damp sheen on the asphalt; short faint streaks in the wheel paths and a few puddles |
| `materials.roadWear` | How faded and worn through the lane paint is, plus rut polish |
| `materials.cracks` | Cracks and patches in the asphalt |
| `materials.weathering`, `grime`, `bump` | Stains, run-off and surface relief on concrete |
| `world.modules.open.posts` | Short concrete posts along the shoulders of open roads (off by default; spacing `postInterval`) |
| `world.grass` | Grass blades along the road (off by default; `ending.grass` does the same for the field around the slab) |
| `materials.dryGrass` | Color of those grass blades |
| `materials.formwork` | Detail on cast walls (tunnels, retaining walls): plywood formwork panel joints, tie holes with faint runs below them, slight pour-to-pour tone shifts. 0 = plain concrete |
| `world.modules.tunnel.galleryChance` | Share of tunnels built as galleries: one side opens onto square columns with pipe railings, so fog light pours in |
| `atmosphere.envIntensity` | Soft sky reflections on wet road and concrete |
| `world.laneMarkings`, `markingColor`, `edgeMarkingColor`, `dashLength`, `dashGap`, `markingWidth` | Lane lines painted into the road surface. There are no separate line objects. |

Junction stop lines and crosswalks are separate stripe pieces and are off by default (`world.modules.junction.crosswalks`).

## Overpasses and pillars (Studio → World → structures)

Most straight road types now carry an interchange layer (`src/world/modules/structures.ts`):
- **Overpasses** cross the road at stacked levels. Some are bowed, some ramp up or down.
- **Viaducts** run alongside the road. They continue across road pieces and curve away before junctions and tunnels.
- **Piers** come in four styles: hammerhead caps on round or chamfered columns, two-column bents, tall single columns, and massive wall piers.
- **Lamps** hang under the decks.
- The **underpass** type is a full multi-level interchange.

| Setting | What it does |
|---|---|
| `flyoverChance`, `flyoversPerModule` | How often overpasses appear |
| `viaductChance` | How often a road stretch gets a parallel elevated highway |
| `pierSpacing` | Distance between piers |
| `minHeight`, `maxHeight` | Deck levels |
| `curveAmount` | How much overpasses bow |
| `underDeckLamps` | Lamps hung under the decks |

The `underpass` road type also has `bridgeCount` and `skewDeg`.

A unit test sweeps 75 routes and checks that no pier ever stands on the road or shoulders.

**Concrete detail** (Studio → Materials) is applied by the shader in world space, so it works on your Blender models too when they use the shared `concrete` material:
- `weathering`: water streaks and darker undersides
- `seamSpacing`: formwork joints
- `grime`: dirt at the base
- `bump`: pitted surface

## Ride (Studio → Camera)

The view moves like a car on its suspension (`src/vehicle/ride.ts`), driven by distance traveled, so it is deterministic and scrubbing never shakes:

- **Road:** long swells and shorter ripples under each wheel track, plus expansion joints the front axle and then the rear axle thump over.
- **Body:** heave, pitch and roll on springs and dampers. Braking dives the nose, accelerating squats it, and corners lean the body outward. Cabin, headlights and camera move together.
- **Driver:** the head lags the body slightly; wheel harshness and a small engine buzz reach the camera only.
- **Lane changes:** steering left/right adds no bounce, sway or lean. The driver's view turns toward the move (`steerLookDeg`), further than the windshield frame, the same way it does in a real turn.

| Setting | What it does |
|---|---|
| `shakeAmplitude` | Overall ride motion. 0.006 is a normal road, 0 a perfectly still camera |
| `suspensionHz`, `suspensionDamping` | Body bounce frequency and damping: lower Hz and damping feel floaty, higher feel stiff and sporty |
| `roadRoughness` | Road unevenness (swells, ripples, side-to-side rocking) |
| `vibration` | Engine and tire buzz |
| `jointBumps` | Expansion-joint thumps |
| `headBob` | How much the driver's head lags the body |
| `bodyLean` | Nose dive under braking, squat under acceleration, lean in corners and lane changes |
| `headSway` | How far the head (and so the view) swings sideways in corners |
| `steerLookDeg` | How far the view turns toward a lane change while you hold an arrow key (degrees) |

## Cabin framing (Studio → Cabin)

The cabin is a near-black frame with a windshield shaped like a real car's (A-pillars leaning in toward the roof, a crowned dash line with a cowl over the gauges) laid out like a 2D composition but built in 3D. Every position is in meters **relative to the camera eye** (x right, y up, -z forward). It rides on the car's suspension together with the camera, so the frame stays nearly steady on screen while the world bobs; the driver's head lag, lane-change sway and engine buzz move the view against it.

| Setting | What it moves |
|---|---|
| `windowLeft/Right/Top/Bottom`, `windowTopRadius/BottomRadius` | The windshield opening, measured on a plane `frameDistance` in front of the eye |
| `pillarSlant` | How far the A-pillars lean in at the roof |
| `dashCurve`, `binnacleWidth`, `binnacleHeight` | The crown of the dash line and the cowl over the gauges |
| `frameColor` | The black of the cabin (the whole interior stays dark so the windshield is the only window out). The cabin, wheel and column are studio-lit, so passing lamps, tunnels and overpasses never change their shade |
| `logoUrl`, `logoWidth`, `logoMargin`, `logoOpacity` | A logo on the glass in the windshield's bottom-right corner. Put the image at `public/textures/cactus-jack-logo.png` (PNG with transparency works best); until the file exists nothing is drawn and Studio shows a warning |
| `mirrorPosition`, `mirrorWidth/Height` | The rear-view mirror; `ornament` (off by default) hangs a charm from it |
| `wiper`, `wiperStart`, `wiperEnd` | The wiper blade lying on the glass (off by default) |
| `wheelPosition`, `wheelTiltDeg`, `wheelRadius`, `wheelThickness` | The steering wheel: a deep-dish three-spoke wheel with a grained leather rim, slotted metal spokes, leather sleeves and a horn button. It spins with your steering and with the road's curves |
| `gaugePosition`, `gaugeWidth` | The red speedometer and tach behind the wheel. The speed needle is live, and green blinker arrows appear at junctions |
| `screenPosition`, `screenWidth`, `screenTiltDeg` | The red radio screen |
| `screenBlur`, `screenGlow` | How out of focus the radio's lights are, and the halo around them |
| `glowColor`, `glowIntensity`, `glowLight` | The red of the displays, how much they bloom, and how much red light reaches the wheel |

To use your own Blender cabin (like your windshield mockup), export it as the `carInterior` asset:
- Vehicle origin on the ground, -Z forward. An optional `CAMERA_EYE` empty is checked against `camera.eye`.
- The model replaces the procedural frame, mirror and wiper.
- The wheel, gauges and radio stay on top of it and keep working. Move them in Studio → Cabin to line up with your model.

## Radio / music

- Put files in `public/audio/` and list them in `public/audio/playlist.json`: `{ "tracks": [{ "title": "...", "artist": "...", "url": "/audio/x.mp3" }] }`.
- The three `placeholder-0x.mp3` files are generated ambient loops, so delete them when you're ready.
- **Studio → Audio:** `volume`, `autoplay`, `pauseWithExperience` (Esc pauses the music too), `fadeAtEnding` (fades out at the final hold), `playlistUrl`.
- Browsers block sound until the first click. The click that starts the car counts; in Studio, the first click anywhere starts the radio.
- Code: `src/audio/MusicPlayer.ts` (playlist and playback), `src/vehicle/RadioScreen.tsx` (the canvas display and click zones).

## Performance and GPU safety

Laptops with integrated graphics (Qualcomm Adreno, Intel, Mali) can't push the full look at high resolution. If one frame takes too long, Windows resets the GPU, and after a few resets the browser switches WebGL off until you restart it. The site now protects against that on its own (`src/rendering/gpuSafety.ts`, `src/rendering/AdaptiveResolution.tsx`):

- **Integrated GPUs start lighter.** The site detects the GPU and caps render scale at 1, MSAA off, shadow maps at 512 and lamp lights at 4. Your config values still apply below those caps.
- **Adaptive resolution.** If frames average slower than about 35 fps, the render scale drops (down to 0.6). It climbs back when there is headroom.
- **Driver reset recovery.** If the GPU resets anyway, the canvas rebuilds itself one safety level lower instead of dying. Level 2 also turns off shadows and bloom. The level is remembered for 12 hours. Add `?gpu=reset` to the URL to clear it.
- **WebGL switched off by the browser.** The page tells you to restart the browser (`chrome://restart` or `edge://restart`).

Studio diagnostics show the GPU class, safety level and current render scale.

## Presets

`src/config/presets/`:

| File | Purpose |
|---|---|
| `default.json` | Full dump of `DEFAULT_CONFIG`. A unit test keeps it in sync; after editing `defaults.ts`, re-export it from Studio with *Reset all*, then *Export*. |
| `night-film.json` | The boot look for the Experience (partial override) |
| `neutral-lookdev.json` | Flat-ish light, ungraded. Use it for modelling and lighting |
| `long-drive.json` | 12 intersections |

Presets are **partial**: they merge onto defaults. On import:
- Unknown fields are ignored with a warning.
- Out-of-range numbers are clamped with a warning.
- Type errors reject the whole import. Imports are atomic.

To change what the Experience boots with, edit `BOOT_PRESET` in `src/config/presets/index.ts` or drop your exported JSON into that folder and register it.

**The ending:** the black end frame (`frameDistance`, `frameHalfWidth`, `frameTop`, `frameBottom`, `frameColor`) is in place at its final size for the whole final segment. That segment starts with the windshield scaled down just enough to keep the frame hidden behind the cabin's black (worked out automatically from the frame and cabin settings). Over the last `ending.exitDistance` metres (70) the windshield opens back up (over the first `windshieldOpen` fraction of that) and the cabin slides back past the camera, revealing the frame, so the world ends up framed by one wide opening. The headlights fade as you leave the car. The camera eases to `finalEye` / `finalPitchDeg`. The slab (`slabSize`, `slabYawDeg`, `cubePosition`) is tall, thin, board-formed weathered concrete. The film grain never stops.

Once stopped, the product text fades in as a floating 3D plane (`textOffset`, `textWidth`, relative to the final camera). Drop your designed image (transparent PNG) at **`public/textures/slab-text.png`** (`ending.textUrl`); until then, placeholder type is drawn from `productName` and `productPrice`. For an *Add to cart* button, put an image at `public/textures/slab-button.png` (`buttonUrl`); it appears below the text (`buttonOffset`, `buttonSize`) only once that file exists. Clicking it fires a `window` event `inevitable:add-to-cart` with `{ product, price }` for your store to listen to. The Cactus Jack logo (`cabin.logoUrl`) sits at the bottom-right of the opening at `endLogoWidth`.

**Mouse look while driving:** the mouse turns your head a little (`camera.mouseLookYawDeg`, `mouseLookPitchDeg`, at the screen edge), so the windshield and dash swing against it like they do when you steer. It drifts back to straight ahead when the mouse leaves the window, and hands over to the ending's mouse orbit as the car stops.

**Mouse look at the end:** moving the mouse moves the camera around a point `orbitFocus` metres ahead (`orbitX`, `orbitY` set how far). The near frame swings against the mouse, the slab shifts less, and the text tilts on its own (`textTiltDeg`, plus a slow bob of `textFloat`), so the scene reads in depth.

**Global vs ending settings:** everything under `ending` is used only after the handoff (slab, frame, text, camera stop, speed curve, palette, `exposureOffset`, `headlightScale`). Route-time settings never leak into the final scene. Post settings are shared, so the same grade applies, plus `ending.exposureOffset`.

## Replacing placeholders with your models

All placeholders are procedural. The asset manifest lives in config under `assets`, so it is part of every preset:

```json
{ "schemaVersion": 1, "assets": { "concreteCube": { "url": "/models/cube.glb" } } }
```

See `src/assets/manifest.example.json`. Put files in `public/models/` (served at `/models/...`). Each entry supports `url`, `position`, `rotation`, `scale`, `castShadow`, `receiveShadow` and `materialOverrides` (mesh name → `asphalt | concrete | concreteDark | grass | cabin | cabinDark | marking | ...`).

| Asset id | Where it goes | Anchor |
|---|---|---|
| `carInterior` | whole cabin (vehicle root) | vehicle origin = lane center on the ground, -Z forward; default eye at (-0.37, 1.25, 0.15) |
| `steeringWheel` | inside `WHEEL_PIVOT` (spins about local Z) | centered on the axle, wheel facing +Z (toward the driver) |
| `roadStraight`, `junction` | road surface of every straight / every junction | segment ENTRY socket (origin) |
| `retainingWall`, `bridgeDeck`, `pillar`, `tunnelShell`, `barrier`, `streetLamp`, `grass`, `roadMarking` | every placeholder box with that tag | base-center of the placeholder (author at real size; use `scale` to adjust) |
| `concreteCube` | the slab at the ending | base center on the ground (`ending.cubePosition`, turned by `ending.slabYawDeg`) |
| `moduleOpen`, `moduleCorridor`, `moduleUnderpass`, `moduleElevated`, `moduleTunnel`, `moduleDesolate`, `moduleJunction`, `moduleConnector` | **an entire chunk** (replaces all placeholders of that road type) | segment ENTRY socket |
| `destinationSet` | field, approach road and surroundings at the ending (the cube stays separate) | car entry point (0,0,0), cube toward -Z |

**Per-prop swaps** place your model where each placeholder box was:
- **Anchor:** the model's base-center goes at ground level (or under the deck for elevated pillars), rotated like the placeholder.
- **`fit`** controls size:
  - `none` (authored size; good for lamps, bollards, grass)
  - `height` (stretch Y to the placeholder height; the default for `pillar`)
  - `box` (stretch to the whole placeholder box; the default for walls, decks, tunnel walls and markings)
- **`streetLamp`:** model the pole, arm and head together, base at the pole foot, with the arm reaching along +X. The engine turns it toward the road and hides the placeholder arm and head.

For anything long or unique (walls, tunnels, decks), a whole-module set looks much better than stretched props. The starter templates in `blender-kit/` have the exact dimensions and sockets (see `blender-kit/README.md`).

**GLB rules:**
- Meters, Y up, -Z forward. Apply transforms in Blender.
- No Draco: it would need an online decoder. Meshopt is fine.
- Keep the camera inside the interior, and don't put an opaque glass mesh in the windshield.
- Use a separate wheel mesh.
- Optional markers are checked against the runtime sockets: `ENTRY`, `EXIT_STRAIGHT`, `EXIT_LEFT`, `EXIT_RIGHT` (roads/junction) and `CAMERA_EYE` (interior). Mismatches show as Studio warnings. **Config sockets always win** and models are never stretched to fit.
- A missing or broken file logs a warning and keeps the procedural fallback. The scene never blanks.

You can also preview a GLB without editing config: *Studio panel → Local GLB preview*. The object URL is session-only and never written to exported JSON.

### Building higher-fidelity sets in Blender (whole-module swaps)

This is how you replace the boxes with your own world. Each road type is a chunk the engine repeats and rotates. Start from the templates in `blender-kit/`.

1. **Block out one chunk per road type.**
   - A straight chunk is `world.straightLength` long (180 m by default) and `world.roadWidth` wide (7.2 m).
   - In Blender, put the origin at the start of the road and build along **+Y**. The glTF exporter's "+Y Up" option turns that into -Z.
   - The car drives the right lane, 1.8 m right of center.
   - The far end must meet the next chunk: road surface, lane markings and shoulders at the same height and width at both ends.
2. **Junctions are `world.junctionSize` square (28 m).** Exits are at the far edge (straight) and at the middle of the left and right edges.
3. **Add empties:**
   - `ENTRY` and `EXIT_STRAIGHT` (plus `EXIT_LEFT` and `EXIT_RIGHT` for junctions). Studio warns if they don't match the runtime sockets.
   - `LAMP_01`, `LAMP_02`... wherever a light should glow. These feed the shared street-lamp light pool. Blender point lights are converted the same way, but empties are cleaner.
   - Give lamp heads an emissive material with strength above 1 so they bloom.
4. **Export a GLB** (meters, +Y Up, apply transforms). Draco compression is fine here: the decoder ships in `public/draco`, so it works offline.
5. **Connect it** in Studio → Assets → `moduleCorridor` → url `/models/corridor.glb`.
   - **Variants:** list several files separated by commas, `/models/corridor-a.glb, /models/corridor-b.glb`. Each chunk picks one from its seed, so the same route always looks the same.
6. **Elevated chunks:** the global ground still sinks while you drive them. Model your structure going 20+ m below road level.
7. **Keep it fast:**
   - Use linked duplicates or GPU instancing for repeated columns and lamps.
   - Bake detail into textures instead of geometry where you can.
   - Watch draw calls and triangles in the Studio diagnostics.
   - Author tiling textures with real-world UV scale in Blender; that fixes the stretched-texture limitation of the placeholders.

You can mix approaches. Use a whole-module GLB for hero chunks and per-prop swaps (`pillar`, `streetLamp`, ...) elsewhere. Unset any URL to go back to placeholders. Use Studio → preview module + free camera to inspect a chunk, and the *sockets* / *lane paths* debug toggles to check alignment.

**Swapping a model never touches gameplay.** Paths come from `src/simulation/segments.ts` and never from geometry.

## Architecture

```
src/
  app/            App shell, start/pause/fade/fatal overlays, Scene graph (shared by both modes)
  simulation/     Pure TS: math, PRNG, arc-length paths, segment contract, RoutePlanner,
                  PreviewRoute, DrivingController (state machine), fixed-step clock, input, runtime
  world/          SegmentView (streamed chunk), PartsRenderer (instancing + GLB swaps), WorldRoot,
                  ambience (terrain drop / fog), lamp registry + practical light pool
  world/modules/  open (Straight), Corridor, Underpass, Elevated, Tunnel, Desolate (+ connector), Junction
  world/destination/  the one canonical DestinationScene
  vehicle/        CarRig (root + camera rig), Interior (cabin frame + red gauges), SteeringWheel, RadioScreen, Headlights
  rendering/      materials library (+ world-space noise), Atmosphere, Effects, GradeEffect, GrainEffect, RenderDriver
  studio/         Leva panel (generated from config), Studio DOM panel, debug helpers, free camera
  assets/         AssetRegistry (GLB load/cache/fallback/validation), manifest example
  config/         types, defaults, metadata (ranges/regen), validation/merge, presets
  state/          Zustand store (UI + config only)
  audio/          AudioEngine + MusicPlayer (playlist radio)
  tests/          Vitest suites
```

**Decisions worth knowing:**

- **No React state per frame.** Pose, distance, steering and clocks live in `runtime` (a plain object). Components read them in `useFrame`. React only re-renders when the set of streamed chunks or the world mode changes.
- **Fixed 60 Hz simulation with bounded catch-up.** At most 0.1 s of real time and 6 steps per frame; the backlog is dropped. Render-side interpolation keeps high-refresh displays smooth.
- **Arc-length paths.** Turns are tangent-continuous cubic Béziers with a 256-sample arc-length LUT. Radii are left 15.8 m and right 12.2 m at the defaults. Leftover distance carries across segment boundaries.
- **Deterministic, lazy, finite routes.** Each block between junctions is seeded by `(seed, blockIndex, choiceHistory)`. At a junction the planner also builds the **first segment of every candidate exit**, so side branches are real geometry. The chosen candidate keeps its id after commit, so it never remounts or pops. The decision budget is `route.junctionCount`, then `terminalLeadInCount` desolate modules and an authored connector. By default a drive is 3 junctions with one road segment between each and one lead-in before the ending: about 65 seconds. Raise `minSegmentsBetweenJunctions`/`maxSegmentsBetweenJunctions` or `terminalLeadInCount` for a longer drive (the `long-drive` preset is about 12 junctions).
- **Streaming:**
  - The active window is `behindCount` nodes, the current node, and enough nodes ahead to cover `max(aheadCount, fog visibility range)`.
  - Unchosen stubs stay until the car has left the junction.
  - Behind-the-car chunks whose core footprint would collide with something new ahead are dropped early.
  - Materials and unit geometries are shared and never disposed by chunks. Each chunk only disposes its own instance buffers.
- **One destination.** The connector road enters an unlit concrete portal, the screen fades (0.4 s) inside the dark, and the road world unmounts. The vehicle, steering, camera smoothing and clocks are reset, and `DestinationScene` mounts at the origin. The destination drive is a pure function of position, so every route stops at the identical pose. A unit test runs all-left, all-right and all-straight to the final hold and compares exact values.
- **Practical lights:** a fixed pool (`practicalPoolSize`) of point lights follows the nearest lamps and fades at the rank cutoff. The light count never changes while streaming, so shaders never recompile mid-drive.
- **Color pipeline:**
  - Composer path: HDR half-float buffer → bloom → `GradeEffect` (exposure, then **the only tone map** (ACES/AgX/Neutral/Reinhard/Linear, reusing three's shader code), then lift/gamma/gain, pivot contrast, saturation and split-tone in display space) → vignette → grain (display space, freezable) → the composer's sRGB encode.
  - The composer forces renderer tone mapping off.
  - With post disabled, the renderer applies the selected tone map instead, so raw always has a valid display transform.
- **Elevation is faked (P0).** All roads are at y=0. On `elevated` modules the global terrain plane sinks by `terrainDrop` (a smooth function of distance). Structures extend 22 m below grade so nothing floats.

## Tests and checks that were actually run

- `npm run test`: 45 tests passing, covering:
  - PRNG determinism.
  - Socket transform math (including four rotated lefts closing the loop).
  - Junction path endpoints, tangent continuity and arc-length uniformity; turn radii in 12–18 m.
  - Route replay from seed + choices; different choices change the route.
  - 180 seeded routes terminating with the correct budget; pacing, no-repeat and desolate reservation.
  - Candidate id = committed id.
  - Lane bounds and wheel return; simultaneous keys are neutral.
  - Distance carryover; the decision window (latest press wins, early press ignored, no input = straight).
  - Turn speed; no teleports or heading snaps over full runs; run length about a minute (0.8–1.4 min).
  - Identical final pose for left/right/straight runs; jump-to-ending convergence; restart reset.
  - Bounded active chunks over a 12-junction drive; preview looping; the clock's bounded catch-up.
  - Config validation: clamping, unknown fields, atomic rejection, export/import round-trip, all presets valid, `default.json` in sync.
- `npm run typecheck` and `npm run build`: clean.
- **Headless browser checks** (Chrome + SwiftShader software WebGL via Python Playwright, not committed as an npm script):
  - Every module preview and the ending rendered with no console errors.
  - A full always-right run in the browser reached the destination at (0, 0, −86).
  - R restarted cleanly, preset buttons resynced the panel, and bad JSON was rejected with a message.
  - A missing GLB fell back to the procedural cube with a Studio warning.

**Not measured:** real-GPU frame rate. SwiftShader runs at ~3 fps, which says nothing about a desktop GPU. The default scene measured ~60 draw calls and ~5k triangles in that session. To measure, open Studio on your machine, read fps and frame ms in the diagnostics block, and try *Quality → preset* low/medium/high (DPR 1 / 1.5 / 2).

## Known limitations and deviations

- **Added a `world` config group** (road geometry and per-module knobs) alongside the spec's groups, plus `ending.headlightScale` (headlights at 12 m flattened the cube).
- **Some P1 items arrived early** because they were cheap and matter for the look: lift/gamma/gain, split-tone and custom grain.
- **Textures:** `materials.*TextureUrl` uses the unit-box UVs, which stretch on long walls. The world-space procedural noise is the intended surface variation for now. Triplanar/world-UV texturing is P1.
- **Overlap avoidance is reactive:** the planner records footprint overlaps, and the streamer drops colliding chunks behind the car. With the default 3 junctions and 1 chunk behind, nothing visible can overlap. Very long drives on extreme settings might show a far chunk replaced early.
- **Not implemented:** origin rebasing (P1). Coordinates stay under ~2 km on default and long-drive routes.
- **Placeholders:**
  - The rear-view mirror is a dark shape with no reflection pass.
  - Audio is the radio only; there's no engine or road sound yet.
  - The placeholder music is generated.
- **Shadows:** three r187 removed `PCFSoftShadowMap`, so the canvas uses `PCFShadowMap`. Only the left headlight casts shadows by default.
- **Dev console noise:** when a GLB URL is broken, React dev mode still logs the loader error as uncaught even though the error boundary handles it and the fallback renders.
- **`materialOverrides`** is edited via preset JSON, not Leva.
- **Leva `scrub`** is a 0–400 m slider and clamps to the current node's length.

## P1 / not yet implemented

Engine/road ambience audio, LUT import (`.cube` via `LUTCubeLoader` + postprocessing `LUT3DEffect` slotted after `GradeEffect`), halation, lens dirt, chromatic aberration, windshield grime, projected-texture headlights, fake volumetric beams, high-res/custom-size capture, origin rebasing, real grades with vertical sockets, audio loops, touch controls. The effect chain in `src/rendering/Effects.tsx` is where new effects go; each should be independently toggleable from `post`.
