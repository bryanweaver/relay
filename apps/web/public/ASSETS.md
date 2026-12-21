# Earth imagery

`earth.webp` is the day map and `earth-data.avif` packs the night, cloud and derived water maps into red, green and blue. Both are 4096 × 2048 reductions of the 8K [Solar System Scope](https://www.solarsystemscope.com/textures/) textures, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The `-low` files are 1024 × 512 startup levels. Rebuild them with `apps/web/scripts/textures.sh`. The cloud layer is a static texture, not current weather. Relay’s scene paths, stars, gateway, branding and marker positions are authored for this synthetic demo. UI icon artwork is from Lucide, distributed under its upstream ISC license.

## Instrument scales

The power scale adapts the tick geometry from Taylor Allen's [Greeble Systems](https://labs.sntx.co/greeble-systems/assets/main.js) to SVG. Relay supplies the readings, thresholds and layout. [MIT license](./greeble-LICENSE.txt).
