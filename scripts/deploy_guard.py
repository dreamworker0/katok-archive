"""커밋하지 않은 것이 배포에 섞여 나가지 않게 막는다 (2026-12-22).

배포는 저장소가 아니라 **작업 폴더**를 올린다. 그래서 12-13 에 올린 보안 규칙과 화면
코드가 열흘 가까이 저장소에 없었다 — 저장소 기준으로 다시 배포했다면 옛 규칙으로
돌아갔을 것이다. 배포되는 자리에 커밋 안 된 것이 있으면 여기서 멈춘다.

firebase.json 의 predeploy 에 걸려 있어 `firebase deploy` 를 직접 불러도 돈다.
정말 그대로 올려야 하면 환경 변수 KATOK_DEPLOY_DIRTY=1 을 준다.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# 배포본에 들어가거나 배포를 정하는 자리. 나머지(수집·문서·검사)는 배포와 무관하다.
DEPLOYED = ("web", "functions", "scripts/build_hosting.py", "firebase.json", ".firebaserc",
            "firestore.rules", "firestore.indexes.json", "storage.rules")


def dirty(root: Path = ROOT) -> list[str]:
    """배포되는 자리에서 커밋되지 않은 파일. 무시 목록에 있는 것은 빼고 본다."""
    out = subprocess.run(
        ["git", "-c", "core.quotepath=false", "status", "--porcelain",
         "--untracked-files=all", "--", *DEPLOYED],
        cwd=root, capture_output=True, check=True).stdout.decode("utf-8")
    return [line for line in out.splitlines() if line.strip()]


def main() -> int:
    found = dirty()
    if not found:
        return 0
    print("커밋하지 않은 파일이 배포에 들어갑니다:")
    for line in found:
        print("  " + line)
    if os.environ.get("KATOK_DEPLOY_DIRTY") == "1":
        print("KATOK_DEPLOY_DIRTY=1 — 그대로 진행합니다.")
        return 0
    print("배포를 멈췄습니다. 커밋하거나 치운 뒤 다시 하세요.")
    return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
