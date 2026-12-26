import { buildMacros } from "@embroider/macros/babel";

const macros = buildMacros({
  configure(config) {
    if (process.env.EMBER_ENV === "test") {
      config.enableRuntimeMode();
    }
  },
});

export default {
  plugins: [
    [
      "@babel/plugin-transform-typescript",
      {
        allExtensions: true,
        onlyRemoveTypeImports: true,
        allowDeclareFields: true,
      },
    ],
    [
      "babel-plugin-ember-template-compilation",
      {
        transforms: [...macros.templateMacros],
      },
    ],
    ...macros.babelMacros,
  ],

  generatorOpts: {
    compact: false,
  },
};
