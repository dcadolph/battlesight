// Whole-picture loading for the globe's imagery. A browser can hand over a
// JPEG that was cut off on the way: it reports the image as loaded and paints
// the part it never received flat gray. Loading the bytes first lets a cut
// picture be told from a whole one before anything is drawn.

// PictureLoadOpts sets how one try at a picture is made.
export interface PictureLoadOpts {
  // fresh skips the browser's cache, which may hold the same cut copy.
  fresh?: boolean;
}

// isWholeJpeg reports whether bytes start and end as a JPEG file does. A file
// cut off anywhere loses its closing marker.
export function isWholeJpeg(bytes: Uint8Array): boolean {
  const n = bytes.length;
  return n > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[n - 2] === 0xff && bytes[n - 1] === 0xd9;
}

// retryWait returns the wait before the next try after the given number of
// failed tries: first, then twice as long each time, up to most.
export function retryWait(failedTries: number, first: number, most: number): number {
  return Math.min(most, first * 2 ** (failedTries - 1));
}

// fadeOpacity returns a picture's opacity at elapsed ms into a fade of
// duration ms.
export function fadeOpacity(elapsed: number, duration: number): number {
  return Math.min(1, Math.max(0, elapsed / duration));
}

// loadPicture fetches a JPEG, checks that all of it arrived, and resolves
// with the image once the browser has decoded it.
export async function loadPicture(url: string, opts: PictureLoadOpts = {}): Promise<HTMLImageElement> {
  const res = await fetch(url, { cache: opts.fresh ? 'reload' : 'default' });
  if (!res.ok) throw new Error(`picture load: status ${res.status}: ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!isWholeJpeg(bytes)) throw new Error(`picture load: cut off at ${bytes.length} bytes: ${url}`);
  const local = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  try {
    const image = new Image();
    image.src = local;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(local);
  }
}
