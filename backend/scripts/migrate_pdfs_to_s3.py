"""Copy original PDFs to S3 and verify downloaded SHA-256; never delete local files."""

import argparse
import hashlib
import logging
from pathlib import Path

from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import get_settings
from app.services.pdf_storage import read_s3_pdf, s3_key, write_s3_pdf

logger = logging.getLogger(__name__)


def migrate(*, apply: bool = False, verify_only: bool = False) -> int:
    """Default to local inspection only. Explicit flags enable remote operations."""
    settings = get_settings()
    if not settings.s3_pdf_bucket or not settings.aws_region:
        raise ValueError("Set S3_PDF_BUCKET and AWS_REGION before migration")
    directory = Path(settings.pdf_storage_dir)
    if not directory.is_dir():
        raise ValueError(
            "PDF_STORAGE_DIR does not exist; check the configured local directory"
        )
    paths = sorted(directory.glob("*.pdf"))
    failed = verified = planned = 0
    for path in paths:
        try:
            if path.is_symlink():
                raise ValueError("Symbolic links are not migrated")
            doc_hash = path.stem
            key = s3_key(doc_hash)
            content = path.read_bytes()
            if hashlib.sha256(content).hexdigest() != doc_hash:
                raise ValueError("Local PDF contents do not match its filename hash")
            if not apply and not verify_only:
                planned += 1
                logger.info("Would copy %s (%d bytes)", key, len(content))
                continue
            if apply:
                write_s3_pdf(doc_hash, content)
            remote = read_s3_pdf(doc_hash)
            digest = hashlib.sha256()
            try:
                while chunk := remote["Body"].read(64 * 1024):
                    digest.update(chunk)
            finally:
                remote["Body"].close()
                remote["_client"].close()
            if digest.hexdigest() != doc_hash:
                raise ValueError("S3 PDF failed downloaded SHA-256 verification")
            verified += 1
            logger.info("Verified %s; local copy retained", key)
        except (OSError, ValueError, BotoCoreError, ClientError) as exc:
            failed += 1
            logger.error("Failed %s (%s)", path.name, type(exc).__name__)
    logger.info(
        "PDFs: %d; planned: %d; verified: %d; failed: %d. No local files deleted.",
        len(paths),
        planned,
        verified,
        failed,
    )
    return 1 if failed else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--apply", action="store_true", help="Upload then download and verify each PDF"
    )
    mode.add_argument(
        "--verify-only",
        action="store_true",
        help="Download and verify existing S3 copies without uploading",
    )
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        return migrate(apply=args.apply, verify_only=args.verify_only)
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
