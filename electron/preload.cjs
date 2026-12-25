'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel) {
  return (...args) => ipcRenderer.invoke(channel, ...args);
}

function subscribe(channel) {
  return (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };
}

contextBridge.exposeInMainWorld('briton', {
  app: {
    bootstrap: invoke('app:bootstrap'),
    manifest: invoke('app:manifest'),
    java: invoke('app:java'),
    paths: invoke('app:paths'),
    openPath: invoke('app:open-path'),
    pickFolder: invoke('app:pick-folder'),
    pickFile: invoke('app:pick-file'),
    copyText: invoke('app:copy-text'),
    openExternal: invoke('app:open-external'),
  },
  window: {
    action: invoke('window:action'),
    onMaximized: subscribe('window:maximized'),
  },
  config: {
    update: invoke('config:update'),
  },
  license: {
    status: invoke('license:status'),
    activate: invoke('license:activate'),
    deactivate: invoke('license:deactivate'),
  },
  accounts: {
    addOffline: invoke('accounts:add-offline'),
    select: invoke('accounts:select'),
    remove: invoke('accounts:remove'),
  },
  auth: {
    msStart: invoke('auth:ms-start'),
    msWait: invoke('auth:ms-wait'),
    msCancel: invoke('auth:ms-cancel'),
  },
  versions: {
    fabricLoaders: invoke('versions:fabric-loaders'),
    install: invoke('versions:install'),
  },
  profiles: {
    select: invoke('profiles:select'),
    rename: invoke('profiles:rename'),
    delete: invoke('profiles:delete'),
  },
  builds: {
    list: invoke('builds:list'),
    import: invoke('builds:import'),
    export: invoke('builds:export'),
    toggle: invoke('builds:toggle'),
    update: invoke('builds:update'),
    remove: invoke('builds:remove'),
    openFolder: invoke('builds:open-folder'),
  },
  launch: {
    play: invoke('launch:play'),
    stop: invoke('launch:stop'),
    logs: invoke('launch:logs'),
  },
  mods: {
    search: invoke('mods:search'),
    install: invoke('mods:install'),
    list: invoke('mods:list'),
    toggle: invoke('mods:toggle'),
    remove: invoke('mods:remove'),
    openFolder: invoke('mods:open-folder'),
  },
  resourcepacks: {
    search: invoke('resourcepacks:search'),
    install: invoke('resourcepacks:install'),
    list: invoke('resourcepacks:list'),
    toggle: invoke('resourcepacks:toggle'),
    remove: invoke('resourcepacks:remove'),
    openFolder: invoke('resourcepacks:open-folder'),
  },
  skins: {
    fetch: invoke('skins:fetch'),
  },
  events: {
    onConfig: subscribe('config:updated'),
    onLicense: subscribe('license:updated'),
    onProgress: subscribe('task:progress'),
    onLaunchState: subscribe('launch:state'),
    onLog: subscribe('launch:log'),
    onLogCleared: subscribe('launch-log-cleared'),
  },
  isElectron: true,
});
