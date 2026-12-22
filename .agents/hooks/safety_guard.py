#!/usr/bin/env python3
"""Antigravity 工作区 PreToolUse 安全护栏钩子。

在 Agent 调用 write_to_file 或 run_command 前自动执行两项硬核保护：
1. 根目录零杂物拦截：阻止在仓库根目录直接新建未授权的业务或临时文件。
2. 破坏性命令拦截：对 git push --force、git reset --hard、git clean -f 等高危命令强制要求用户确认。
"""

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

ALLOWED_ROOT_FILES = {
    "README.md",
    "AGENTS.md",
    "Makefile",
    ".gitignore",
    ".gitattributes",
    ".editorconfig",
}

DESTRUCTIVE_COMMAND_PATTERNS = [
    (
        re.compile(r"\bgit\s+push\b.*(\s--force\b|\s-f\b|\s--force-with-lease\b|\s--mirror\b)"),
        "force_ask",
        "安全护栏拦截：检测到强制推送 (git push --force)，可能覆盖远程历史，必须经用户明确授权。",
    ),
    (
        re.compile(r"\bgit\s+reset\s+--hard\b"),
        "force_ask",
        "安全护栏拦截：检测到 git reset --hard，可能永久丢失未提交改动，必须经用户明确授权。",
    ),
    (
        re.compile(r"\bgit\s+clean\b.*-[a-zA-Z]*f"),
        "force_ask",
        "安全护栏拦截：检测到 git clean -f，将永久清理未跟踪文件，必须经用户明确授权。",
    ),
]

FORBIDDEN_RM_PATTERN = re.compile(
    r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+(/|\.\.|~|\$HOME)\s*($|[;&|])"
)


def emit(decision: str, reason: str = "") -> None:
    result = {"decision": decision}
    if reason:
        result["reason"] = reason
    sys.stdout.write(json.dumps(result, ensure_ascii=False))
    sys.exit(0)


def main() -> None:
    raw = sys.stdin.read().strip()
    if not raw:
        emit("allow")

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        emit("allow")

    tool_call = payload.get("toolCall") or {}
    tool_name = tool_call.get("name", "")
    args = tool_call.get("args") or {}

    if tool_name == "write_to_file":
        target = args.get("TargetFile", "")
        if target:
            try:
                target_path = Path(target).resolve()
            except OSError:
                target_path = None
            if (
                target_path is not None
                and target_path.parent == REPO_ROOT
                and target_path.name not in ALLOWED_ROOT_FILES
            ):
                emit(
                    "deny",
                    f"违反根目录零杂物铁律（AGENTS.md）：禁止在仓库根目录直接新建 '{target_path.name}'，"
                    "请按职责归入 projects/、scripts/、docs/、data/、templates/ 或 playground/ 子目录。",
                )

    if tool_name == "run_command":
        cmd = args.get("CommandLine", "")
        if FORBIDDEN_RM_PATTERN.search(cmd):
            emit("deny", "安全护栏拦截：严禁对系统根目录或用户主目录执行递归强制删除。")
        for pattern, decision, reason in DESTRUCTIVE_COMMAND_PATTERNS:
            if pattern.search(cmd):
                emit(decision, reason)

    emit("allow")


if __name__ == "__main__":
    main()
