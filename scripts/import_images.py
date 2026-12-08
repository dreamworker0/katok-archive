from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

from scripts.image_manifest import register_download
from scripts.kakao_parser import KST


KAKAO_IMAGE_RE = re.compile(
    r"KakaoTalk_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(\d{3})",
    re.IGNORECASE,
)

# 동영상도 사진과 **같은 파일명 규칙**을 쓴다 — 서랍에서 받은 실물로 확인했다
# (2026-08-31, KakaoTalk_20260831_091607135.mp4). 그래서 시각을 읽는 코드는
# 그대로 두고 확장자만 갈라 준다.
PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm"}
MEDIA_EXTENSIONS = PHOTO_EXTENSIONS | VIDEO_EXTENSIONS


def _is_video_file(path: Path) -> bool:
    return path.suffix.lower() in VIDEO_EXTENSIONS


def _is_video_record(record: dict[str, object]) -> bool:
    """대장의 한 줄이 동영상인가.

    media_kind 가 먼저다. 옛 기록에는 그 칸이 없어서(백필로 들어온 것들) 이미
    받아 둔 원본의 경로로 되짚는다. 둘 다 없으면 사진으로 본다 — 대장의 절대다수가
    사진이고, 잘못 보아도 대기 상태의 짝짓기에서만 갈릴 뿐이다.
    """
    if record.get("media_kind"):
        return str(record["media_kind"]) == "video"
    for asset in record.get("assets") or []:
        local = str(asset.get("local_path") or "")
        if "assets/videos/" in local.replace("\\", "/"):
            return True
    return False


@dataclass(frozen=True)
class ImageMatch:
    image_id: str
    path: Path
    captured_at: datetime


@dataclass(frozen=True)
class UnresolvedImage:
    path: Path
    reason: str
    minute: str | None


def _file_timestamp(path: Path) -> datetime | None:
    match = KAKAO_IMAGE_RE.search(path.stem)
    if not match:
        return None
    year, month, day, hour, minute, second, millisecond = map(int, match.groups())
    return datetime(
        year,
        month,
        day,
        hour,
        minute,
        second,
        millisecond * 1000,
        tzinfo=KST,
    )


def _file_digest(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


RESAVE_SUFFIX_RE = re.compile(r" \(\d+\)$")


def _same_bytes(a: Path, b: Path) -> bool:
    try:
        if a.stat().st_size != b.stat().st_size:
            return False
    except OSError:
        return False
    return _file_digest(a) == _file_digest(b)


def drop_resave_copies(files: list[Path]) -> list[Path]:
    """카톡이 같은 사진을 다시 받으면 'X (1).png' 로 한 벌 더 남긴다 — 그 사본은 뺀다.

    실측 2026-12-08: 12-07 16:35 에 두 사람이 사진을 한 장씩 올렸는데, 다시 받은 날
    '…163524878.png' 와 '…163524878 (1).png' 가 함께 와서 메시지 2개·파일 3개가 되었고
    ambiguous_minute 로 둘 다 못 붙었다. 원본 이름이 같은 묶음 안에 있고 내용이
    똑같을 때만 뺀다 — 내용이 다르면 다른 사진이니 그대로 둔다.
    """
    by_name = {path.name: path for path in files}
    kept: list[Path] = []
    for path in files:
        base = RESAVE_SUFFIX_RE.sub("", path.stem)
        if base != path.stem:
            original = by_name.get(base + path.suffix)
            if original is not None and _same_bytes(original, path):
                continue
        kept.append(path)
    return kept


def match_image_files(
    records: list[dict[str, object]],
    files: list[Path],
) -> tuple[list[ImageMatch], list[UnresolvedImage]]:
    """사진은 사진끼리, 동영상은 동영상끼리 짝지운다.

    한 덩어리로 두면 같은 분에 사진과 동영상이 함께 있을 때 서로 엇갈린다 —
    '기록 수 = 파일 수' 라는 이유만으로 mp4 가 사진 기록에 붙을 수 있다. 그러면
    화면이 그 자리를 <img> 로 그리려다 깨진다. 종류를 먼저 갈라 두면 그 경로가
    아예 없어진다.
    """
    files = drop_resave_copies(files)
    photo_records = [r for r in records if not _is_video_record(r)]
    video_records = [r for r in records if _is_video_record(r)]
    photo_files = [f for f in files if not _is_video_file(f)]
    video_files = [f for f in files if _is_video_file(f)]
    if video_records or video_files:
        photo_matches, photo_left = _match_one_kind(photo_records, photo_files)
        video_matches, video_left = _match_one_kind(video_records, video_files)
        matches = photo_matches + video_matches
        unresolved = photo_left + video_left
        matches.sort(key=lambda match: (match.captured_at, match.path.name))
        unresolved.sort(key=lambda item: item.path.name)
        return matches, unresolved
    return _match_one_kind(records, files)


def _match_one_kind(
    records: list[dict[str, object]],
    files: list[Path],
) -> tuple[list[ImageMatch], list[UnresolvedImage]]:
    records_by_minute: dict[str, list[dict[str, object]]] = defaultdict(list)
    for record in records:
        records_by_minute[str(record["timestamp"])[:16]].append(record)
    for minute_records in records_by_minute.values():
        minute_records.sort(key=lambda record: int(record["image_sequence"]))

    files_by_minute: dict[str, list[tuple[Path, datetime]]] = defaultdict(list)
    unresolved: list[UnresolvedImage] = []
    for path in files:
        timestamp = _file_timestamp(path)
        if timestamp is None:
            unresolved.append(UnresolvedImage(path, "unrecognized_filename", None))
            continue
        minute = timestamp.isoformat(timespec="minutes")[:16]
        files_by_minute[minute].append((path, timestamp))

    matches: list[ImageMatch] = []
    for minute, minute_files in files_by_minute.items():
        minute_files.sort(key=lambda item: (item[1], item[0].name))
        minute_records = records_by_minute.get(minute, [])
        if not minute_records:
            unresolved.extend(
                UnresolvedImage(path, "no_message", minute)
                for path, _ in minute_files
            )
            continue
        if len(minute_records) == 1:
            image_id = str(minute_records[0]["image_id"])
            matches.extend(
                ImageMatch(image_id, path, timestamp)
                for path, timestamp in minute_files
            )
            continue
        if len(minute_records) == len(minute_files):
            matches.extend(
                ImageMatch(str(record["image_id"]), path, timestamp)
                for record, (path, timestamp) in zip(minute_records, minute_files)
            )
            continue
        split = _split_by_expected_counts(minute_records, minute_files)
        if split is not None:
            matches.extend(split)
            continue
        unresolved.extend(
            UnresolvedImage(path, "ambiguous_minute", minute)
            for path, _ in minute_files
        )

    matches.sort(key=lambda match: (match.captured_at, match.path.name))
    unresolved.sort(key=lambda item: item.path.name)
    return matches, unresolved


def _send_key(path: Path) -> str:
    """카톡이 한 번에 보낸 묶음의 열쇠.

    여러 장을 한 번에 보내면 'KakaoTalk_…_122619165.jpg', '…_122619165_01.jpg'
    처럼 시각 부분이 같고 뒤에 번호만 붙는다.
    """
    match = KAKAO_IMAGE_RE.search(path.stem)
    return match.group(0) if match else path.stem


def _split_by_expected_counts(
    records: list[dict[str, object]],
    files: list[tuple[Path, datetime]],
) -> list[ImageMatch] | None:
    """같은 분에 사진 메시지가 여럿일 때, 메시지마다 적힌 장수로 나눈다.

    실측 2026-11-27 12:26: '사진 2장' → '사진' 이 이어서 올라왔고 파일은
    …165, …165_01, …233 세 개였다. 메시지 수(2) ≠ 파일 수(3) 라 예전에는
    ambiguous_minute 로 버렸고, 매일 밤 받고도 안 붙어 '밀림' 경고가 났다.

    대화 기록이 '사진 N장' 으로 장수를 알려 주므로(expected_asset_count) 그 합이
    파일 수와 같으면 보낸 순서(메시지 순서 = 파일 시각 순서)대로 자를 수 있다.
    단 이렇게 확실할 때만 한다 — 엉뚱한 메시지에 붙이는 것이 못 붙이는 것보다
    나쁘다:
      · 모든 메시지에 장수가 있고, 그 합이 파일 수와 정확히 같다
      · 카톡이 한 번에 보낸 묶음(_send_key)이 두 메시지로 갈리지 않는다
    """
    counts: list[int] = []
    for record in records:
        try:
            count = int(record.get("expected_asset_count") or 0)
        except (TypeError, ValueError):
            return None
        if count <= 0:
            return None
        counts.append(count)
    if sum(counts) != len(files):
        return None

    ordered = sorted(records, key=lambda record: str(record.get("message_id") or ""))
    counts = [int(record["expected_asset_count"]) for record in ordered]
    matches: list[ImageMatch] = []
    owner_of_send: dict[str, str] = {}
    start = 0
    for record, count in zip(ordered, counts):
        image_id = str(record["image_id"])
        for path, timestamp in files[start:start + count]:
            key = _send_key(path)
            if owner_of_send.setdefault(key, image_id) != image_id:
                return None
            matches.append(ImageMatch(image_id, path, timestamp))
        start += count
    return matches


def _read_manifest(path: Path) -> list[dict[str, object]]:
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def _write_manifest_atomic(path: Path, records: list[dict[str, object]]) -> None:
    content = "".join(
        json.dumps(record, ensure_ascii=False) + "\n"
        for record in records
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w",
        encoding="utf-8",
        delete=False,
        dir=path.parent,
        prefix=".images-",
        suffix=".jsonl",
    ) as stream:
        stream.write(content)
        temporary_path = Path(stream.name)
    os.replace(temporary_path, path)


def import_image_files(
    manifest_path: Path,
    files: list[Path],
    workspace_root: Path,
) -> dict[str, object]:
    records = _read_manifest(manifest_path)
    image_files = [path for path in files if path.suffix.lower() in MEDIA_EXTENSIONS]
    matches, unresolved = match_image_files(records, image_files)
    record_by_id = {str(record["image_id"]): record for record in records}
    imported = 0

    for match in matches:
        record = record_by_id[match.image_id]
        existing_assets = record.get("assets") or []
        source_digest = _file_digest(match.path)
        duplicate = next(
            (
                asset
                for asset in existing_assets
                if asset.get("sha256") == source_digest
                and _file_timestamp(Path(str(asset.get("original_filename", ""))))
                == match.captured_at
            ),
            None,
        )
        if duplicate:
            continue
        existing = next(
            (
                asset
                for asset in existing_assets
                if asset.get("original_filename") == match.path.name
            ),
            None,
        )
        if existing:
            relative_path = str(existing["local_path"])
        else:
            index = len(existing_assets) + 1
            # 동영상은 assets/videos 로 간다. 발행·적재·화면이 모두 그 갈래를
            # 전제한다(build_site 는 videos 를 <img> 에 섞지 않고, 업로드는
            # videos/ 를 따로 훑는다).
            folder = "videos" if _is_video_file(match.path) else "images"
            relative_path = (
                Path("assets")
                / folder
                / match.captured_at.strftime("%Y-%m")
                / f"{record['message_id']}-{index:02d}{match.path.suffix.lower()}"
            ).as_posix()

        destination = workspace_root / Path(relative_path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(match.path, destination)
        records = register_download(
            records=records,
            image_id=match.image_id,
            physical_path=destination,
            relative_path=relative_path,
            collected_at=datetime.now(KST).isoformat(timespec="seconds"),
            original_filename=match.path.name,
        )
        record_by_id = {str(item["image_id"]): item for item in records}
        imported += 1

    _write_manifest_atomic(manifest_path, records)
    return {
        "imported": imported,
        "unresolved": [
            {
                "path": str(item.path),
                "reason": item.reason,
                "minute": item.minute,
            }
            for item in unresolved
        ],
    }
