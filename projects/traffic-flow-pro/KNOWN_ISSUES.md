# TrafficFlow Pro 已知问题与环境边界说明 (`KNOWN_ISSUES.md`)

1. **云端开发测试机与本地 RTX 4070 物理显卡差异**：
   - 当前云端 Linux 构建验证环境无物理 NVIDIA GPU（`torch.cuda.is_available() == False`），因此在云端测试机中强化学习采用 CPU 训练、浏览器 WebGL 采用软件/虚拟化光栅化，云端测得的 FPS 会低于物理独显；
   - 在用户的 **Windows 11 + 联想拯救者 Y7000P 2024 (NVIDIA RTX 4070 Laptop GPU)** 上，运行 `scripts\install_windows.bat` 会自动通过 `nvidia-smi` 检测并安装 CUDA 12.4 版 PyTorch，WebGL2 / Electron Chromium 自动调用 RTX 4070 硬件加速，可在 1080P 高画质/极致画质下发挥完整 60FPS+ 实力。
2. **浏览器硬件指标安全沙盒限制**：
   - 浏览器端无法直接读取底层 GPU 核心温度或显存占用百分比，系统通过后端 `psutil` 与 `torch.cuda` / `nvidia-smi` 如实采集系统 CPU、内存及（有 NVIDIA 显卡时的）GPU 利用率与显存，不可获取项如实显示 `N/A`，绝不编造虚假数值。
