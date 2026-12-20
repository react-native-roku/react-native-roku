const { isAbsolute, resolve } = require("node:path");

const resolverName = /^(?:(?:module:)?babel-plugin-)?module-resolver$/;

/** Ask the app's configured module resolver about one image import. Do not
 * apply its other Babel transforms to app or workspace source. */
exports.resolveBabelAssetAlias = function resolveBabelAssetAlias(root, importer, specifier) {
  const babel = require("@babel/core");
  const options = { cwd: root, filename: importer };
  try {
    const config = babel.loadPartialConfig(options);
    const resolver = config?.options.plugins.find((plugin) =>
      resolverName.test(plugin.file?.request),
    );
    if (!resolver) return undefined;
    const result = babel.transformSync(`import asset from ${JSON.stringify(specifier)};`, {
      ...options,
      ast: true,
      code: false,
      configFile: false,
      babelrc: false,
      plugins: [[resolver.value, { cwd: root, ...resolver.options }]],
    });
    const mapped = result?.ast?.program.body[0]?.source?.value;
    if (mapped?.startsWith(".") || (mapped && isAbsolute(mapped)))
      return { path: resolve(importer, "..", mapped), watchFiles: [...config.files] };
  } catch {
    // The default bundler can still report the original resolution failure.
  }
};
