import node from '@gossi/config-oxlint/node';

const config = node(import.meta.dirname);

export default {
  ...config,
  overrides: [
    ...(config.overrides ?? []),
    // the node config sets env `node` globally; the app directories are browser land
    {
      files: ['{src,app,tests}/**'],
      env: { browser: true }
    }
  ]
};
