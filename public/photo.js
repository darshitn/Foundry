const swatches = {
  black: [35, 35, 35],
  white: [238, 238, 238],
  gray: [142, 142, 142],
  red: [185, 44, 39],
  orange: [222, 126, 52],
  yellow: [210, 190, 60],
  green: [65, 130, 68],
  blue: [57, 92, 157],
  purple: [130, 74, 152],
  brown: [112, 75, 48],
  pink: [210, 136, 159],
};
const palette = Object.entries(swatches);
function nearestColor(pixels, offset) {
  let nearest = "gray",
    minimum = Infinity;
  for (const [name, [r, g, b]] of palette) {
    const distance =
      (r - pixels[offset]) ** 2 +
      (g - pixels[offset + 1]) ** 2 +
      (b - pixels[offset + 2]) ** 2;
    if (distance < minimum) {
      nearest = name;
      minimum = distance;
    }
  }
  return nearest;
}
function dominantColor(ctx, width, height) {
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const counts = {};
  const stepX = Math.max(1, Math.floor(width / 20));
  const stepY = Math.max(1, Math.floor(height / 20));

  // Sample the center half of the resized image, where the item usually sits.
  for (let y = Math.floor(height * 0.25); y < height * 0.75; y += stepY) {
    for (let x = Math.floor(width * 0.25); x < width * 0.75; x += stepX) {
      const offset = (y * width + x) * 4;
      const color = nearestColor(pixels, offset);
      counts[color] = (counts[color] ?? 0) + 1;
    }
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
}

export async function photoInput(file) {
  if (!file?.size) return {};
  if (
    !["image/jpeg", "image/png"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error("Use a JPEG or PNG smaller than 8 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const color = dominantColor(ctx, canvas.width, canvas.height);
    return {
      photo: canvas.toDataURL("image/jpeg", 0.75),
      palette: color,
    };
  } finally {
    bitmap.close();
  }
}
