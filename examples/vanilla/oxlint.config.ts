import node from '@gossi/config-oxlint/node';

const config = node(import.meta.dirname);

export default {
  ...config,
  overrides: [
    ...(config.overrides ?? []),
    // the node config sets env `node` globally; the examples run in the browser
    {
      files: ['src/**'],
      env: { browser: true }
    }
  ]
};
