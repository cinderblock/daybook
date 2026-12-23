/** Longest edge, in pixels. More detail costs more and doesn't help. */
const EDGE = 1500;

/** A smaller JPEG of a photo. Redrawing it also drops what the camera wrote inside, such as where it was taken. */
export async function shrink(file: File): Promise<File> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, EDGE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.8));
  if (!blob) throw new Error("The browser couldn't make a JPEG");
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}
