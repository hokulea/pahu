import { setApplication } from '@ember/test-helpers';
import { setupEmberOnerrorValidation, start as qunitStart } from 'ember-qunit';
import * as QUnit from 'qunit';

import EmberRouter from '@ember/routing/router';
import Application from 'ember-strict-application-resolver';
import { setup } from 'qunit-dom';

class Router extends EmberRouter {
  location = 'none';
  rootURL = '/';
}

class TestApp extends Application {
  modules = {
    './router': Router
  };
}

export function start(): void {
  setApplication(
    TestApp.create({
      autoboot: false,
      rootElement: '#ember-testing'
    })
  );

  setup(QUnit.assert);
  setupEmberOnerrorValidation();
  qunitStart();
}
