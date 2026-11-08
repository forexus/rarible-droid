# Rarible Royale — map & art pipeline

The game lives at **/play/royale** (`src/routes/play/royale.tsx`, engine in `src/lib/royale/`).

## 1. The map (single source of truth)

```
python3 tools/royale/worldgen.py
```

Writes `public/royale/world.json`, `heightmap.bin`, `minimap.jpg` and the annotated
design map `tools/royale/out/map_topdown.png`. Everything the game and Blender show comes from
here: 12 × 12 km terrain, 48 roads, ~1,100 enterable buildings (stairs to every floor and roof),
bridges, ships, the carrier, the keycard bunker, ~53k plants/rocks, 11k loot spots, 330 vehicles,
3 bosses. Edit the POIs / land polygons / building scatter at the top of the script and re-run.

## 2. The island in Blender 5.2

```
blender -b -P tools/royale/blender_build_island.py -- 11.72 tools/royale/out/rarible_royale_island.blend
```

(first number = terrain metres per vertex; 5.86 is full resolution). Collections: Terrain, Sea,
Buildings (chunked), Stairs & bridges, Roads, Vegetation (geometry-nodes instancing), Gameplay markers.

## 3. KitBash3D Cyberpunk city → game models

```
blender -b -P tools/royale/blender_kitbash_city.py -- "D:\3D models\kitbash cyperpunk city" public/royale/city 25000 1024
```

Imports each OBJ, converts cm → m, centres it, decimates to the triangle budget, rebuilds the
KB3D materials (basecolor + emissive, opacity baked into alpha), shrinks textures once into
`public/royale/city/tex/`, exports Draco glTF and `manifest.json`. On the next load the game dresses
Rarible City's towers with these models; the generated floors/stairs stay underneath, so every
tower remains enterable. Delete `public/royale/city/` to go back to the procedural towers.
Check that your KitBash3D licence allows distributing the converted models in a web game.

## Multiplayer

Playroom Kit. Set `VITE_PLAYROOM_GAME_ID` (from the Playroom dev portal) for production; the
"Play with friends" button creates a room and the in-game Invite button copies a `#r=CODE` link.
Solo mode runs fully offline with bots.
