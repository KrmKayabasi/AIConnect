"""Unit tests for shared image decoding, orientation fix, resizing, and WebP normalization."""

import io
import struct
import warnings
import zlib

import pytest
from PIL import Image, JpegImagePlugin

from app.core import images


def _encode_image(img: Image.Image, fmt: str, **kwargs: object) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format=fmt, **kwargs)
    return buf.getvalue()


def _make_gps_oriented_jpeg() -> bytes:
    """Create a 400x200 JPEG (left half red, right half blue) with Orientation=6 and GPS EXIF."""
    img = Image.new("RGB", (400, 200), (0, 0, 255))
    img.paste((255, 0, 0), (0, 0, 200, 200))

    exif = Image.Exif()
    exif[0x010F] = "SecretCam"  # Make
    exif[0x0112] = 6  # Rotate 90 CW -> visual 200x400 with top half red, bottom half blue
    exif[0x8825] = {
        1: "N",
        2: (41.0, 0.0, 30.0),
        3: "E",
        4: (28.0, 58.0, 40.0),
    }
    return _encode_image(img, "JPEG", exif=exif, quality=95)


def test_normalize_image_square_center_crops_and_resizes_to_webp_without_exif() -> None:
    src = Image.new("RGB", (400, 200), (0, 200, 0))
    src.paste((220, 20, 20), (100, 0, 300, 200))
    raw = _encode_image(src, "PNG")

    stream, size = images.normalize_image(io.BytesIO(raw), max_edge=256, square=True)
    try:
        assert stream.tell() == 0
        out_bytes = stream.read()
        assert size == len(out_bytes)
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.size == (256, 256)
        assert out.mode == "RGB"
        assert "exif" not in out.info
        assert len(out.getexif()) == 0
        r, g, b = out.getpixel((128, 128))
        assert r > 180 and g < 60 and b < 60

    small_raw = _encode_image(Image.new("RGB", (64, 32), (10, 20, 200)), "WEBP")
    small_stream, small_size = images.normalize_image(
        io.BytesIO(small_raw), max_edge=256, square=True
    )
    try:
        small_bytes = small_stream.read()
        assert small_size == len(small_bytes)
    finally:
        small_stream.close()

    with Image.open(io.BytesIO(small_bytes)) as small_out:
        assert small_out.format == "WEBP"
        assert small_out.size == (256, 256)


def test_normalize_image_non_square_thumbnail_preserves_aspect_ratio_and_does_not_upscale() -> None:
    large_raw = _encode_image(Image.new("RGB", (3000, 1500), (40, 80, 120)), "PNG")
    stream, size = images.normalize_image(io.BytesIO(large_raw), max_edge=2048, square=False)
    try:
        out_bytes = stream.read()
        assert size == len(out_bytes)
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.size == (2048, 1024)

    small_raw = _encode_image(Image.new("RGB", (800, 400), (40, 80, 120)), "PNG")
    small_stream, _ = images.normalize_image(io.BytesIO(small_raw), max_edge=2048, square=False)
    try:
        small_bytes = small_stream.read()
    finally:
        small_stream.close()

    with Image.open(io.BytesIO(small_bytes)) as small_out:
        assert small_out.format == "WEBP"
        assert small_out.size == (800, 400)


def test_normalize_image_jpeg_calls_draft_before_load_and_strips_gps_exif(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    gps_jpeg = _make_gps_oriented_jpeg()
    assert b"SecretCam" in gps_jpeg
    with Image.open(io.BytesIO(gps_jpeg)) as probe:
        assert probe.getexif().get_ifd(0x8825), "Expected GPS EXIF in test fixture"

    events: list[tuple[str, object]] = []
    orig_draft = JpegImagePlugin.JpegImageFile.draft
    orig_load = JpegImagePlugin.JpegImageFile.load

    def tracked_draft(self, mode, size):
        events.append(("draft", (mode, size)))
        return orig_draft(self, mode, size)

    def tracked_load(self):
        events.append(("load", None))
        return orig_load(self)

    monkeypatch.setattr(JpegImagePlugin.JpegImageFile, "draft", tracked_draft)
    monkeypatch.setattr(JpegImagePlugin.JpegImageFile, "load", tracked_load)

    stream, size = images.normalize_image(io.BytesIO(gps_jpeg), max_edge=256, square=True)
    try:
        out_bytes = stream.read()
        assert size == len(out_bytes)
    finally:
        stream.close()

    assert ("draft", ("RGB", (256, 256))) in events
    draft_idx = events.index(("draft", ("RGB", (256, 256))))
    load_idx = events.index(("load", None))
    assert draft_idx < load_idx

    assert b"SecretCam" not in out_bytes
    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.size == (256, 256)
        assert "exif" not in out.info
        assert len(out.getexif()) == 0
        assert out.getexif().get_ifd(0x8825) == {}
        top_r, _top_g, top_b = out.getpixel((128, 32))
        bot_r, _bot_g, bot_b = out.getpixel((128, 224))
        assert top_r > 180 and top_b < 75
        assert bot_b > 180 and bot_r < 75

    thumb_stream, _ = images.normalize_image(io.BytesIO(gps_jpeg), max_edge=2048, square=False)
    try:
        thumb_bytes = thumb_stream.read()
    finally:
        thumb_stream.close()

    with Image.open(io.BytesIO(thumb_bytes)) as thumb:
        assert thumb.format == "WEBP"
        assert thumb.size == (200, 400)
        assert len(thumb.getexif()) == 0
        assert thumb.getexif().get_ifd(0x8825) == {}


def _make_transparent_png_rgba() -> bytes:
    img = Image.new("RGBA", (32, 32), (0, 0, 255, 255))
    img.paste((255, 0, 0, 64), (0, 0, 16, 16))
    return _encode_image(img, "PNG")


def _make_transparent_webp_rgba() -> bytes:
    img = Image.new("RGBA", (32, 32), (0, 255, 0, 255))
    img.paste((255, 0, 0, 40), (0, 0, 16, 16))
    return _encode_image(img, "WEBP", quality=90)


def _make_transparent_palette_png() -> bytes:
    img = Image.new("P", (32, 32), color=1)
    img.putpalette([0, 0, 0, 0, 0, 255] + [0, 0, 0] * 254)
    for x in range(16):
        for y in range(16):
            img.putpixel((x, y), 0)
    return _encode_image(img, "PNG", transparency=0)


def _make_transparent_la_png() -> bytes:
    img = Image.new("LA", (32, 32), (200, 255))
    for x in range(16):
        for y in range(16):
            img.putpixel((x, y), (200, 50))
    return _encode_image(img, "PNG")


@pytest.mark.parametrize(
    "raw_factory",
    [
        _make_transparent_png_rgba,
        _make_transparent_webp_rgba,
        _make_transparent_palette_png,
        _make_transparent_la_png,
    ],
    ids=["png-rgba", "webp-rgba", "png-palette-trns", "png-la"],
)
def test_normalize_image_preserves_alpha_for_png_and_webp(raw_factory) -> None:
    raw = raw_factory()
    stream, _ = images.normalize_image(io.BytesIO(raw), max_edge=64, square=True)
    try:
        out_bytes = stream.read()
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.mode == "RGBA"
        assert out.size == (64, 64)
        assert out.getpixel((8, 8))[3] < 128
        assert out.getpixel((56, 56))[3] > 200


@pytest.mark.parametrize("mode", ["L", "CMYK"])
def test_normalize_image_converts_grayscale_and_cmyk_jpeg_to_rgb(mode: str) -> None:
    color = 128 if mode == "L" else (0, 255, 255, 0)
    raw = _encode_image(Image.new(mode, (40, 40), color), "JPEG")
    stream, _ = images.normalize_image(io.BytesIO(raw), max_edge=64, square=True)
    try:
        out_bytes = stream.read()
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.mode == "RGB"
        assert out.size == (64, 64)


def test_normalize_image_rejects_undecodable_and_truncated_files() -> None:
    valid_jpeg = _encode_image(Image.new("RGB", (64, 64), (10, 20, 30)), "JPEG", quality=95)
    truncated_jpeg = valid_jpeg[: len(valid_jpeg) // 2]

    for bad_bytes in (
        b"\xff\xd8\xff\xe0" + b"\x00" * 64,
        b"\x89PNG\r\n\x1a\n" + b"\x00" * 64,
        b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64,
        truncated_jpeg,
        b"not an image",
        b"",
    ):
        with pytest.raises(images.InvalidImageError):
            images.normalize_image(io.BytesIO(bad_bytes), max_edge=256, square=True)


def test_normalize_image_enforces_default_max_image_pixels_guard(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert Image.MAX_IMAGE_PIXELS is not None
    assert Image.MAX_IMAGE_PIXELS > 1_000_000

    png_32x32 = _encode_image(Image.new("RGB", (32, 32), (1, 2, 3)), "PNG")

    # Above 2 * MAX_IMAGE_PIXELS (Pillow raises DecompressionBombError).
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    with pytest.raises(images.InvalidImageError, match="pixel limit"):
        images.normalize_image(io.BytesIO(png_32x32), max_edge=256, square=True)

    # Between 1x and 2x MAX_IMAGE_PIXELS (Pillow only warns; helper turns warning into 422).
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 700)
    with warnings.catch_warnings(record=True) as recorded:
        warnings.simplefilter("always")
        with pytest.raises(images.InvalidImageError, match="pixel limit"):
            images.normalize_image(io.BytesIO(png_32x32), max_edge=256, square=True)
    assert recorded == []


@pytest.mark.parametrize("bad_edge", [0, -1, True, False])
def test_normalize_image_rejects_non_positive_max_edge(bad_edge: int) -> None:
    png_raw = _encode_image(Image.new("RGB", (16, 16), (0, 0, 0)), "PNG")
    with pytest.raises(ValueError, match="max_edge"):
        images.normalize_image(io.BytesIO(png_raw), max_edge=bad_edge, square=True)


def test_normalize_image_converts_16bit_grayscale_png_to_rgb() -> None:
    gray16_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x08\x00\x00\x00\x08"
        b"\x10\x00\x00\x00\x00\xb1\xf4=\x14\x00\x00\x00\x10IDATx\x9cch`@"
        b"\x85\x0c\x03#\x00\x00\x91\x00 \x01\xc2\xbf\x91D\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    with Image.open(io.BytesIO(gray16_png)) as probe:
        assert probe.mode.startswith("I;16")

    stream, size = images.normalize_image(io.BytesIO(gray16_png), max_edge=32, square=True)
    try:
        out_bytes = stream.read()
        assert size == len(out_bytes)
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.mode == "RGB"
        assert out.size == (32, 32)
        r, g, b = out.getpixel((16, 16))
        assert 115 <= r <= 140 and 115 <= g <= 140 and 115 <= b <= 140


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _make_gray16_stripes_png() -> bytes:
    width, height = 48, 48
    ihdr = struct.pack(">IIBBBBB", width, height, 16, 0, 0, 0, 0)
    raw = bytearray()
    for _y in range(height):
        raw.append(0)
        for x in range(width):
            val = 0 if x < 16 else (0x8000 if x < 32 else 0xFFFF)
            raw.extend(struct.pack(">H", val))
    idat = zlib.compress(bytes(raw))
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def test_normalize_image_downscales_full_range_16bit_grayscale_png_and_i_mode() -> None:
    png_bytes = _make_gray16_stripes_png()
    stream, size = images.normalize_image(io.BytesIO(png_bytes), max_edge=48, square=True)
    try:
        out_bytes = stream.read()
        assert size == len(out_bytes)
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.mode == "RGB"
        assert out.size == (48, 48)
        dark_r, dark_g, dark_b = out.getpixel((6, 24))
        mid_r, mid_g, mid_b = out.getpixel((24, 24))
        bright_r, bright_g, bright_b = out.getpixel((42, 24))
        assert dark_r <= 15 and dark_g <= 15 and dark_b <= 15
        assert 115 <= mid_r <= 140 and 115 <= mid_g <= 140 and 115 <= mid_b <= 140
        assert bright_r >= 240 and bright_g >= 240 and bright_b >= 240

    for src_val, allowed in (
        (128, {128}),
        (32768, {127, 128}),
        (100_000, {255}),
        (-50, {0}),
    ):
        with Image.new("I", (4, 4), src_val) as src:
            down = images._downscale_high_bit_grayscale(src)
            try:
                assert down.mode == "L"
                assert down.getpixel((0, 0)) in allowed
            finally:
                down.close()

    with Image.new("I", (4, 4), -100) as ranged:
        ranged.putpixel((3, 3), 900)
        down_ranged = images._downscale_high_bit_grayscale(ranged)
        try:
            assert down_ranged.mode == "L"
            assert down_ranged.getpixel((0, 0)) == 0
            assert down_ranged.getpixel((3, 3)) == 255
        finally:
            down_ranged.close()

    with Image.new("I", (4, 4), 0) as i16_trns:
        i16_trns.putpixel((0, 0), 32768)
        i16_trns.info["transparency"] = 32768
        down_trns = images._downscale_high_bit_grayscale(i16_trns, preserve_alpha=True)
        try:
            assert down_trns.mode == "RGBA"
            assert down_trns.getpixel((0, 0))[3] == 0
            assert down_trns.getpixel((1, 1))[3] == 255
        finally:
            down_trns.close()

    with Image.new("I", (4, 4), 70_000) as const_trns:
        const_trns.info["transparency"] = 70_000
        down_const = images._downscale_high_bit_grayscale(const_trns, preserve_alpha=True)
        try:
            assert down_const.mode == "RGBA"
            assert down_const.getpixel((0, 0)) == (255, 255, 255, 0)
        finally:
            down_const.close()


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_normalize_image_strips_exif_from_png_and_webp(fmt: str) -> None:
    img = Image.new("RGB", (80, 40), (0, 0, 255))
    img.paste((255, 0, 0), (0, 0, 40, 40))
    exif = Image.Exif()
    exif[0x010F] = "SecretCam"
    exif[0x0112] = 6
    exif[0x8825] = {1: "N", 2: (41.0, 0.0, 30.0), 3: "E", 4: (28.0, 58.0, 40.0)}
    raw = _encode_image(img, fmt, exif=exif)

    with Image.open(io.BytesIO(raw)) as probe:
        assert probe.getexif().get_ifd(0x8825)

    stream, _ = images.normalize_image(io.BytesIO(raw), max_edge=256, square=False)
    try:
        out_bytes = stream.read()
    finally:
        stream.close()

    assert b"SecretCam" not in out_bytes
    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.size == (40, 80)
        assert "exif" not in out.info
        assert len(out.getexif()) == 0
        assert out.getexif().get_ifd(0x8825) == {}


def test_normalize_image_rejects_zero_dimension_image(monkeypatch: pytest.MonkeyPatch) -> None:
    closed = False

    class _ZeroDimImage:
        width = 0
        height = 10

        def close(self) -> None:
            nonlocal closed
            closed = True

    monkeypatch.setattr(Image, "open", lambda _buf: _ZeroDimImage())
    with pytest.raises(images.InvalidImageError):
        images.normalize_image(io.BytesIO(b"stub"), max_edge=256, square=True)
    assert closed is True


def _make_gray16_trns_png(trns_val: int, left_val: int, right_val: int) -> bytes:
    width, height = 32, 32
    ihdr = struct.pack(">IIBBBBB", width, height, 16, 0, 0, 0, 0)
    raw = bytearray()
    for _y in range(height):
        raw.append(0)
        for x in range(width):
            val = left_val if x < 16 else right_val
            raw.extend(struct.pack(">H", val))
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"tRNS", struct.pack(">H", trns_val))
        + _png_chunk(b"IDAT", zlib.compress(bytes(raw)))
        + _png_chunk(b"IEND", b"")
    )


@pytest.mark.parametrize(
    ("trns_val", "left_val", "right_val", "expected_right_rgb"),
    [
        (0x8000, 0x8000, 0xFFFF, 255),
        (0x0080, 0x0080, 0x8000, 128),
        (0x0000, 0x0000, 0x0001, 0),
    ],
    ids=["mid-gray-trns", "low-trns-does-not-clip-midgray", "zero-trns-keeps-nonzero-opaque"],
)
def test_normalize_image_preserves_16bit_grayscale_png_trns_transparency(
    trns_val: int,
    left_val: int,
    right_val: int,
    expected_right_rgb: int,
) -> None:
    png_bytes = _make_gray16_trns_png(trns_val, left_val, right_val)
    stream, _ = images.normalize_image(io.BytesIO(png_bytes), max_edge=32, square=True)
    try:
        out_bytes = stream.read()
    finally:
        stream.close()

    with Image.open(io.BytesIO(out_bytes)) as out:
        assert out.format == "WEBP"
        assert out.mode == "RGBA"
        assert out.size == (32, 32)
        assert out.getpixel((4, 16))[3] == 0
        right_r, right_g, right_b, right_a = out.getpixel((26, 16))
        assert right_a == 255
        assert abs(right_r - expected_right_rgb) <= 5
        assert abs(right_g - expected_right_rgb) <= 5
        assert abs(right_b - expected_right_rgb) <= 5


def test_normalize_image_does_not_close_caller_buffer() -> None:
    for fmt in ("PNG", "JPEG", "WEBP"):
        buf = io.BytesIO(_encode_image(Image.new("RGB", (64, 32), (20, 40, 60)), fmt))
        s1, _ = images.normalize_image(buf, max_edge=2048, square=False)
        s1.close()
        assert not buf.closed

        s2, _ = images.normalize_image(buf, max_edge=256, square=True)
        s2.close()
        assert not buf.closed

    bad_png = io.BytesIO(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x08\x00\x00\x00\x08")
    with pytest.raises(images.InvalidImageError):
        images.normalize_image(bad_png, max_edge=256, square=True)
    assert not bad_png.closed


def test_normalize_image_maps_post_open_decompression_bomb_to_invalid_image(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    png_raw = _encode_image(Image.new("RGB", (32, 32), (1, 2, 3)), "PNG")
    monkeypatch.setattr(
        images.ImageOps,
        "fit",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(Image.DecompressionBombError("bomb")),
    )
    with pytest.raises(images.InvalidImageError, match="pixel limit"):
        images.normalize_image(io.BytesIO(png_raw), max_edge=256, square=True)
