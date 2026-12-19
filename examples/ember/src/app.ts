import './styles/app.css';

import EmberRouter from '@ember/routing/router';
import Application from 'ember-strict-application-resolver';

class Router extends EmberRouter {
  location = 'history';
  rootURL = '/';
}

Router.map(function () {
  this.route('native-form');
  this.route('basic-fields');
  this.route('profile-form');
  this.route('registration-form');
  this.route('tracked-data');
});

export default class App extends Application {
  modules = {
    './router': Router,
    ...import.meta.glob('./templates/**/*', { eager: true })
  };
}
