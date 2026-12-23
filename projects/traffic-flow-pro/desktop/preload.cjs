const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('trafficFlowDesktop', {
  isDesktopClient: true,
  platform: process.platform,
});
