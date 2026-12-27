"""Shared image decoding, EXIF orientation, resizing, and WebP normalization."""

from __future__ import annotations

import struct
import threading
import warnings
import zlib
from tempfile import SpooledTemporaryFile
from typing import BinaryIO

from PIL import Image, ImageOps, UnidentifiedImageError

_SPOOL_TO_DISK_AT = 1 * 1024 * 1024
_WEBP_QUALITY = 85
_TRANSPARENT_MODES = frozenset({"RGBA", "LA", "PA", "RGBa"})
_WARNING_FILTER_LOCK = threading.Lock()
_GRAY16_TO_8_LUT = tuple(round(value / 257) for value in range(65536))


class InvalidImageError(Exception):
    """Raised when an image cannot be decoded or exceeds pixel safety limits."""


def _close_image(image: Image.Image) -> None:
    """Close Pillow image internals without closing a caller-provided stream."""
    if getattr(image, "_exclusive_fp", True) is False:
        if hasattr(image, "_fp"):
            image._fp = None
        if hasattr(image, "fp"):
            image.fp = None
    image.close()


def _has_transparency(img: Image.Image) -> bool:
    if img.mode in _TRANSPARENT_MODES:
        return True
    if "transparency" in img.info:
        return True
    return bool(getattr(img, "has_transparency_data", False))


def _alpha_from_16bit_transparency(as_int: Image.Image, transparency: object) -> Image.Image | None:
    if not isinstance(transparency, int) or isinstance(transparency, bool):
        return None
    if 0 <= transparency <= 65535:
        alpha_lut = [255] * 65536
        alpha_lut[transparency] = 0
        return as_int.point(alpha_lut, "L")
    return Image.new("L", as_int.size, 255)


def _merge_grayscale_and_alpha(gray: Image.Image, alpha: Image.Image) -> Image.Image:
    try:
        return Image.merge("RGBA", (gray, gray, gray, alpha))
    finally:
        gray.close()
        alpha.close()


def _downscale_high_bit_grayscale(
    image: Image.Image,
    *,
    preserve_alpha: bool = False,
) -> Image.Image:
    trns = image.info.get("transparency")

    if image.mode.startswith("I;16"):
        as_int = image.convert("I")
        try:
            gray = as_int.point(_GRAY16_TO_8_LUT, "L")
            if preserve_alpha:
                try:
                    alpha = _alpha_from_16bit_transparency(as_int, trns)
                except Exception:
                    gray.close()
                    raise
                if alpha is not None:
                    return _merge_grayscale_and_alpha(gray, alpha)
            gray.info.pop("transparency", None)
            return gray
        finally:
            as_int.close()

    if image.mode == "I":
        lo, hi = image.getextrema()
        has_int_trns = preserve_alpha and isinstance(trns, int) and not isinstance(trns, bool)
        if lo >= 0 and hi <= 255:
            gray = image.convert("L")
            if not (has_int_trns and isinstance(trns, int) and 0 <= trns <= 255):
                gray.info.pop("transparency", None)
            return gray
        if lo >= 0 and hi <= 65535:
            gray = image.point(_GRAY16_TO_8_LUT, "L")
            if preserve_alpha:
                try:
                    alpha = _alpha_from_16bit_transparency(image, trns)
                except Exception:
                    gray.close()
                    raise
                if alpha is not None:
                    return _merge_grayscale_and_alpha(gray, alpha)
            gray.info.pop("transparency", None)
            return gray
        if hi == lo:
            clamped = 255 if hi > 255 else (0 if hi < 0 else hi)
            if has_int_trns:
                alpha_val = 0 if hi == trns else 255
                return Image.new("RGBA", image.size, (clamped, clamped, clamped, alpha_val))
            return Image.new("L", image.size, clamped)
        scale = 255 / (hi - lo)
        scaled = image.point(lambda pixel: (pixel - lo) * scale)
        try:
            gray = scaled.convert("L")
            gray.info.pop("transparency", None)
            return gray
        finally:
            scaled.close()

    return image


def longest_edge(buffer: BinaryIO) -> int:
    """Longer side in pixels of an image `normalize_image` produced; rewinds the buffer."""
    buffer.seek(0)
    image = Image.open(buffer)
    try:
        return max(image.size)
    finally:
        _close_image(image)
        buffer.seek(0)


def normalize_image(
    buffer: BinaryIO,
    *,
    max_edge: int,
    square: bool,
) -> tuple[SpooledTemporaryFile, int]:
    """Decode an image, apply EXIF orientation, resize, strip EXIF, and encode as WebP."""
    if isinstance(max_edge, bool) or max_edge < 1:
        raise ValueError("max_edge must be a positive integer.")

    buffer.seek(0)
    opened: Image.Image | None = None
    current: Image.Image | None = None
    try:
        try:
            with _WARNING_FILTER_LOCK, warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                opened = Image.open(buffer)
            if opened.width < 1 or opened.height < 1:
                raise InvalidImageError("Uploaded file is not a valid or readable image.")
            max_pixels = Image.MAX_IMAGE_PIXELS
            if max_pixels is not None and (opened.width * opened.height) > max_pixels:
                raise InvalidImageError("Image dimensions exceed the maximum allowed pixel limit.")

            source_format = opened.format
            wants_rgba = source_format != "JPEG" and _has_transparency(opened)

            if source_format == "JPEG":
                opened.draft("RGB", (max_edge, max_edge))

            opened.load()
            current = ImageOps.exif_transpose(opened)
        except InvalidImageError:
            raise
        except (Image.DecompressionBombError, Image.DecompressionBombWarning):
            raise InvalidImageError(
                "Image dimensions exceed the maximum allowed pixel limit."
            ) from None
        except (
            UnidentifiedImageError,
            OSError,
            SyntaxError,
            ValueError,
            EOFError,
            OverflowError,
            struct.error,
            zlib.error,
            RuntimeError,
        ):
            raise InvalidImageError("Uploaded file is not a valid or readable image.") from None

        if current is not opened:
            _close_image(opened)
            opened = None

        try:
            if current.mode.startswith("I;16") or current.mode == "I":
                normalized = _downscale_high_bit_grayscale(current, preserve_alpha=wants_rgba)
                if normalized is not current:
                    if current is not opened:
                        _close_image(current)
                    current = normalized

            target_mode = "RGBA" if wants_rgba else "RGB"
            if current.mode != target_mode:
                converted = current.convert(target_mode)
                if converted is not current:
                    if current is not opened:
                        _close_image(current)
                    current = converted

            if square:
                fitted = ImageOps.fit(
                    current,
                    (max_edge, max_edge),
                    method=Image.Resampling.LANCZOS,
                )
                if fitted is not current:
                    if current is not opened:
                        _close_image(current)
                    current = fitted
            else:
                current.thumbnail((max_edge, max_edge), resample=Image.Resampling.LANCZOS)

            for metadata_key in (
                "exif",
                "xmp",
                "XML:com.adobe.xmp",
                "Raw profile type exif",
            ):
                current.info.pop(metadata_key, None)

            output: SpooledTemporaryFile = SpooledTemporaryFile(
                max_size=_SPOOL_TO_DISK_AT,
                mode="w+b",
            )
            try:
                current.save(output, format="WEBP", quality=_WEBP_QUALITY)
                size = output.tell()
                output.seek(0)
                return output, size
            except Exception:
                output.close()
                raise
        except InvalidImageError:
            raise
        except (Image.DecompressionBombError, Image.DecompressionBombWarning):
            raise InvalidImageError(
                "Image dimensions exceed the maximum allowed pixel limit."
            ) from None
        except (OSError, ValueError, RuntimeError):
            raise InvalidImageError("Uploaded file could not be encoded as an image.") from None
    finally:
        if current is not None and current is not opened:
            _close_image(current)
        if opened is not None:
            _close_image(opened)
