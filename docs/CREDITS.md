# Credits

What in this repository was made by others, and on what terms.

## NASA: the Earth at the end of the hero's flight

Both pictures come from NASA Earth Observatory's image archive. NASA's material is generally not under copyright in the United States, and NASA asks to be named as its source ([guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)). Using it here doesn't mean NASA endorses this site.

| File | Made from | Credit | Changes |
|---|---|---|---|
| `public/stage/earth-day.webp` | [Blue Marble: Land Surface, Shallow Water, and Shaded Topography](https://eoimages.gsfc.nasa.gov/images/imagerecords/57000/57752/land_shallow_topo_2048.jpg), image record 57752 | NASA Goddard Space Flight Center. Image by Reto Stöckli | Resized to 3072×1536, saved as WebP |
| `public/stage/earth-lights.webp` | [Earth at Night (Black Marble) 2016 Color Maps](https://eoimages.gsfc.nasa.gov/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg), image record 144898 | NASA Earth Observatory images by Joshua Stevens, using Suomi NPP VIIRS data from Miguel Román, NASA GSFC | Only the city lights kept, as grey levels; resized to 3072×1536, saved as WebP |

The clouds, the air and the light on the planet are not NASA's: the shader makes them (`EARTH_FRAGMENT` in `src/app/gfx/terrain/scene.glsl.ts`).

## Fonts

Space Grotesk, IBM Plex Sans (subset and renamed Kpx Sans) and JetBrains Mono, all under the SIL Open Font License. The licence text is in `public/fonts/LICENSE.txt`.

## Logos in the tech stack

`public/stack`: [Devicon](https://devicon.dev) (MIT); Linux and Ollama from [Simple Icons](https://simpleicons.org) (CC0). The logos belong to their owners.

## Made for this site

The terrain, its shaders and the models in `public/stage/models.bin` (trees, houses, boats, deer, eagles and the rest). `scripts/models/build.py` builds the models in Blender.
