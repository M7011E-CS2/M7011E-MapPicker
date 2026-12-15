import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import sharp from 'sharp';

/** Every stored avatar is a square of this many pixels. */
export const AVATAR_SIZE = 512;
/** Upload limit, enforced by multer before the file reaches our code (413 if larger). */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
/** What we store: WebP is small and every current browser shows it. */
export const AVATAR_CONTENT_TYPE = 'image/webp';

/** Formats we accept, decided from the file's bytes (never from its name or Content-Type). */
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

/**
 * Refuse images with more pixels than this before decoding them. A tiny, highly compressed
 * file can claim e.g. 50 000 x 50 000 pixels and use gigabytes of memory when decoded
 * (a "decompression bomb"). 40 megapixels is far above any real profile picture.
 */
const MAX_INPUT_PIXELS = 40_000_000;

/**
 * Turns an uploaded file into a safe, uniform avatar:
 * - checks the real format from the bytes (415 if it is not JPEG, PNG or WebP),
 * - applies the EXIF rotation, then crops/scales to AVATAR_SIZE x AVATAR_SIZE (centre crop),
 * - re-encodes as WebP. sharp writes no metadata unless asked to, so EXIF (GPS position,
 *   camera, date), XMP and ICC data from the original are all dropped.
 *
 * Re-encoding also means we never store or serve the uploaded bytes themselves, so a file
 * crafted to exploit an image decoder in someone's browser never reaches it.
 */
export async function processAvatarImage(input: Buffer): Promise<Buffer> {
  const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS });

  let format: string | undefined;
  try {
    // Reads only the header: cheap, and enough to know the format.
    format = (await image.metadata()).format;
  } catch {
    throw new BadRequestException('The file is not a readable image');
  }
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new UnsupportedMediaTypeException('Only JPEG, PNG and WebP images are allowed');
  }

  try {
    return await image
      .rotate() // without arguments: use the EXIF orientation, before the metadata is dropped
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'centre' })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    // Corrupt pixel data, or more than MAX_INPUT_PIXELS.
    throw new BadRequestException('The image could not be processed');
  }
}
