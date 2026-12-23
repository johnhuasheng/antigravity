const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

// 强制开启 NVIDIA RTX 4070 独立显卡硬件光栅化与高帧率 WebGL2 加速
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('force_high_performance_gpu');

let backendProc = null;
let mainWindow = null;

function resolvePythonBin() {
  const isWin = process.platform === 'win32';
  const devVenv = isWin
    ? path.resolve(__dirname, '../backend/.venv/Scripts/python.exe')
    : path.resolve(__dirname, '../backend/.venv/bin/python');
  if (fs.existsSync(devVenv)) return devVenv;
  return isWin ? 'python' : 'python3';
}

function startBackendServer() {
  const pyBin = resolvePythonBin();
  const backendCwd = fs.existsSync(path.resolve(__dirname, '../backend/app'))
    ? path.resolve(__dirname, '../backend')
    : path.join(process.resourcesPath, 'backend');

  backendProc = spawn(
    pyBin,
    ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8765'],
    { cwd: backendCwd, stdio: 'ignore', windowsHide: true }
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1680,
    height: 980,
    minWidth: 1280,
    minHeight: 760,
    backgroundColor: '#0d0f12',
    title: 'TrafficFlow Pro | 智慧城市交通仿真与智能调度系统',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.TF_DEV_URL || 'http://127.0.0.1:5173';
  const prodIndex = fs.existsSync(path.join(process.resourcesPath || '', 'frontend_dist/index.html'))
    ? path.join(process.resourcesPath, 'frontend_dist/index.html')
    : path.resolve(__dirname, '../frontend/dist/index.html');

  if (process.env.TF_USE_DEV === '1') {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(prodIndex)) {
    mainWindow.loadFile(prodIndex);
  } else {
    mainWindow.loadURL(devUrl);
  }
}

app.whenReady().then(() => {
  startBackendServer();
  setTimeout(createWindow, 1200);
});

app.on('window-all-closed', () => {
  if (backendProc) {
    backendProc.kill();
    backendProc = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
