// AI CAGE Mobile — Babel config for Expo
//
// WHY require.resolve() instead of bare strings:
//
//   Metro's transform worker runs cosmiconfig@5 + import-fresh@2 to load
//   this file. import-fresh@2 uses require() with the caller's __dirname,
//   which in a pnpm monorepo points into the pnpm virtual store — not into
//   apps/mobile/node_modules/. Bare strings like 'babel-preset-expo' then
//   fail to resolve from that store path.
//
//   require.resolve() is evaluated HERE, in apps/mobile/, where
//   babel-preset-expo and babel-plugin-module-resolver ARE installed.
//   The resolved absolute path is passed to Babel, so resolution always
//   succeeds regardless of where the worker process runs.

module.exports = function (api) {
  api.cache(true);
  return {
    presets: [require.resolve('babel-preset-expo')],
    plugins: [
      [
        require.resolve('babel-plugin-module-resolver'),
        {
          root: ['./'],
          alias: {
            '@ai-cage/core':          '../../packages/core/src/index.ts',
            '@ai-cage/presidio-lite': '../../packages/presidio-lite/src/index.ts',
          },
        },
      ],
    ],
  };
};
