# Blender kit

Starter templates with the exact sizes, sockets and lane paths the engine uses. Import one with
**File > Import > glTF 2.0**, model around it, then export your scene as a GLB to `public/models/`.

**Coordinates after import:**
- The road starts at the origin and runs along **+Y**. Blender is Z-up.
- The car drives the **right lane** (x = +1.8 m) at about 65 km/h.

**Guide objects** (delete them before export):
- `GUIDE_*` objects are references only.
- Orange boxes mark the car and the eye height.
- Blue lines are the exact paths the car follows.

**Keep these empties:** `ENTRY`, `EXIT_*` and `LAMP_*`. The engine reads them.

| File | Used for (Studio → Assets) | Rules |
|---|---|---|
| `straight_180m.gltf` | `moduleOpen`, `moduleCorridor`, `moduleUnderpass`, `moduleElevated`, `moduleTunnel`, `moduleDesolate` | 180 m long. The road surface, markings and shoulders must match the template exactly at both ends (the seams), because any type can follow any other. Everything else is free. |
| `junction_28m.gltf` | `moduleJunction` | 28 × 28 m paved area. The three exit mouths must line up with the next road. Keep the blue turn paths drivable. |
| `connector_70m.gltf` | `moduleConnector` | The last piece before the ending. The screen fades to black at `FADE_STARTS_HERE` (42 m), so it should already be dark there: drive into a tunnel, fog wall or underpass. |
| `destination_set.gltf` | `destinationSet` | The field and approach road. The car enters at `CAR_ENTRY` and stops at `CAR_STOPS_HERE` (86 m). The cube is its own asset (`concreteCube`, 4 m, origin at its center). |
| `cabin_reference.gltf` | `carInterior` | Vehicle origin, `CAMERA_EYE` and the windshield opening outline. Model the dash and frame around the eye. The wheel (`steeringWheel`), gauges and radio are positioned in Studio → Cabin. |

## Export settings

- Format: **glTF Binary (.glb)**.
- Include: selected objects or the visible collection.
- Transform: **+Y Up** (the default).
- Mesh: Apply Modifiers on.
- Materials: Export.
- Punctual lights: off. Use `LAMP_` empties instead; exported lights get converted anyway.
- Compression: Draco is fine.
- Units: meters, scale 1. Apply all transforms (Ctrl+A) before exporting.

## Tips for fidelity without killing frame rate

- **Repeated pieces:** use *linked duplicates* (Alt+D) for columns, lamps and panels so the GLB stores the mesh once.
- **Materials:** tiling concrete and asphalt textures with world-scale UVs, plus a few trim sheets, usually beat lots of unique geometry.
- **Lamps:** give lamp heads an emissive material with strength 2–10 so they bloom, and put a `LAMP_01`, `LAMP_02`, ... empty just under each head.
- **Below grade:** on the elevated module the ground sinks about 14 m while you drive it. Extend supports at least 20 m below the road on that module.
- **Stay in the corridor:** the car only drives the lane, so detail can fall off sharply beyond ~150 m (fog hides it). Keep big shapes within ~12 m of the road so they don't collide with chunks from other routes.
- **Variety:** export several versions (`corridor_a.glb`, `corridor_b.glb`) and list them comma-separated in the asset URL. Each chunk picks one by its seed.

To regenerate the templates after changing road sizes in config: `python scripts/make_blender_kit.py`.
