// src/io/imageLoad.js
// Loads background imagery. Uploaded files are read locally via object URLs and
// never leave the machine. Samples are fetched from the bundled assets folder.

export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('That file is not an image.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img); // url kept alive while the image is in use
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode that image.'));
    };
    img.src = url;
  });
}

export async function loadSampleManifest() {
  const res = await fetch('assets/samples/samples.json');
  if (!res.ok) throw new Error('Could not load the sample list.');
  return res.json();
}

export function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image failed to load: ${url}`));
    img.src = url;
  });
}
