# 3D scene on the CUMIE home

Source of `js/scene3d.js`. Captain CUMIE sits in his boat; the sky follows the clock of the phone.
All models and pictures are made by code, so there are no downloaded 3D assets.

| Technique | Where |
| --- | --- |
| Skeletal animation | `src/squid.js`: one skin on 40 bones |
| Texture mapping, normal mapping | wood, sand, palm bark, waves: `src/textures.js`, `src/world.js` |
| Sky dome | `createSky` (day, sunset, night with stars and moon) |
| Camera projection | `createMountains`: one painting projected onto three curved walls (the view itself is a perspective camera) |
| Parallax | camera follows finger and phone tilt, clouds in layers at different speeds |
| Alpha cutout | palm leaves in `createIsland` |
| Sprite animation | gulls and bow splashes, 8 drawings each |
| Light baking | `bake.mjs` writes `src/baked/*.png` for the island ground |
| Shadow mapping | the sun light in `src/main.js` |
| Planar reflection | `createSea` |
| Depth of field | `lens()` in `src/main.js` |

    npm install
    npm run bake    # only after changing src/island.js
    npm run build   # writes ../../js/scene3d.js

`js/hero3d.js` decides when the scene is shown and pauses it. After a build, bump `CACHE_VERSION` in
`service-worker.js`.
