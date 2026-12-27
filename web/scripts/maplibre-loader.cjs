// Turbopack loader for maplibre-gl.mjs. MapLibre works out the address of its worker in two places, with
// new URL(name, import.meta.url). The name is known only at run time, so Turbopack cannot tell which file is
// meant and copies all of MapLibre's dist/ folder, about 5 MB, into every build. Our worker is
// /maplibre-gl-csp-worker.js on our own origin (see sync-map-worker.mjs), so neither line ever runs here.
// MapLibre's version is pinned. An update that changes these lines stops the build, so nobody has to remember this.
const LINES = [
  /new URL\((?=[\w$]+,import\.meta\.url\))/g, // a worker on another origin
  /new URL\((?=`\.\/\$\{[\w$]+\}`,[\w$]+\))/g, // the default worker, beside the library
];

module.exports = function leaveWorkerAddressesAlone(source) {
  return LINES.reduce((text, line) => {
    if (text.match(line)?.length !== 1) throw new Error("MapLibre works out its worker address in another way now. Update or remove web/scripts/maplibre-loader.cjs");
    return text.replace(line, "new URL(/* turbopackIgnore: true */ ");
  }, source);
};
