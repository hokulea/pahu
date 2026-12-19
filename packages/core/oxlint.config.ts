import node from '@gossi/config-oxlint/node';

const config = node(import.meta.dirname);

export default {
  ...config,
  overrides: [
    ...(config.overrides ?? []),
    // the node config sets env `node` globally; the form library runs in the browser
    {
      files: ['{src,tests}/**'],
      env: { browser: true }
    }
  ]
};
