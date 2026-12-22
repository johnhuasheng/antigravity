# 标准模板库 (`templates/`)

本目录存放新建项目、自动化脚本、环境变量以及调研/技术方案的标准起手模板，帮助 Antigravity 在启动新任务时保持统一的工程结构与质量。

| 模板文件 | 适用场景 | 目标存放目录 |
| :--- | :--- | :--- |
| [project-readme.md](./project-readme.md) | 新建独立项目或应用时的说明文档 | `projects/<project-name>/README.md` |
| [env.example](./env.example) | 子项目或脚本所需的环境变量脱敏配置模板 | `projects/<project-name>/.env.example` |
| [python-script.py](./python-script.py) | 带参数解析、日志与 `data/` 路径绑定的 Python 脚本模板 | `scripts/python/<name>.py` |
| [shell-script.sh](./shell-script.sh) | 带安全选项、`--dry-run` 与帮助说明的 Bash 脚本模板 | `scripts/shell/<name>.sh` |
| [research-report.md](./research-report.md) | 技术调研、工具选型、资料分析报告 | `docs/research/YYYY-MM-DD-<topic>.md` |
| [tech-spec.md](./tech-spec.md) | 需求定义（PRD）、系统设计、实施计划 | `docs/specs/YYYY-MM-DD-<topic>.md` |
