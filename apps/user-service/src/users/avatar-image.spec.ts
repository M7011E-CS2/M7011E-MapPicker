import { BadRequestException, UnsupportedMediaTypeException } from '@nestjs/common';
import sharp from 'sharp';
import { AVATAR_SIZE, processAvatarImage } from './avatar-image.js';

/** Real images made with sharp, so the tests run the real processing. */
function image(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 50, b: 50 } } });
}

describe('processAvatarImage', () => {
  it.each([
    ['JPEG', () => image(800, 600).jpeg().toBuffer()],
    ['PNG', () => image(300, 300).png().toBuffer()],
    ['WebP', () => image(1024, 2048).webp().toBuffer()],
  ])('turns a %s into a square WebP of AVATAR_SIZE pixels', async (_, make) => {
    const output = await processAvatarImage(await make());
    const meta = await sharp(output).metadata();

    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(AVATAR_SIZE);
    expect(meta.height).toBe(AVATAR_SIZE);
  });

  it('removes EXIF metadata (e.g. GPS position, camera)', async () => {
    const withExif = await image(600, 600)
      .jpeg()
      .withExif({ IFD0: { Make: 'SecretCamera', Copyright: 'Jane Doe' } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined(); // the input really has EXIF

    const meta = await sharp(await processAvatarImage(withExif)).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
  });

  it('rejects a supported image format we do not allow (GIF) with 415', async () => {
    const gif = await image(100, 100).gif().toBuffer();
    await expect(processAvatarImage(gif)).rejects.toThrow(UnsupportedMediaTypeException);
  });

  it('rejects a file that is not an image with 400', async () => {
    const text = Buffer.from('<script>alert(1)</script>');
    await expect(processAvatarImage(text)).rejects.toThrow(BadRequestException);
  });

  it('rejects an image that is too large to decode safely with 400', async () => {
    // 8000 x 6000 = 48 megapixels, above the 40 megapixel limit (decompression bomb guard).
    const huge = await image(8000, 6000).png({ compressionLevel: 9 }).toBuffer();
    await expect(processAvatarImage(huge)).rejects.toThrow(BadRequestException);
  });
});
