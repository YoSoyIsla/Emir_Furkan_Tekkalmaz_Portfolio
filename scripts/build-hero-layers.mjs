// scripts/build-hero-layers.mjs
//
// Builds the depth layers for the parallax hero (HERO_MODE = 'parallax').
//
// Real layered paintings: export each physical panel as its own PNG with a transparent background
// (back panel first) and list them in HERO_PARALLAX.layers in works-data.js with
// `file: 'hero-layers/<name>.png'` — this script then just resizes and converts them.
//
// Until those scans exist, `--split <work-id>` makes temporary layers from one painting by
// brightness: a soft background, a midtone layer and a highlight layer. On these monochrome
// works (light figures on dark grounds) that separates the figures from the ground well.
//
//   node scripts/build-hero-layers.mjs --split flow
//   node scripts/build-hero-layers.mjs            (convert the files listed in works-data.js)

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { HERO_PARALLAX } from '../works-data.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'hero');
const WIDTHS = [1200, 1920];
const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > -1 ? process.argv[i + 1] : null;
};

fs.mkdirSync(OUT_DIR, { recursive: true });

async function writeWebp(pipelineFactory, baseName) {
    for (const w of WIDTHS) {
        const out = path.join(OUT_DIR, `${baseName}-${w}.webp`);
        await pipelineFactory()
            .resize({ width: w, withoutEnlargement: true })
            .webp({ quality: 74, alphaQuality: 70, effort: 6 })
            .toFile(out);
        console.log('  wrote', path.relative(ROOT, out), `${Math.round(fs.statSync(out).size / 1024)} KB`);
    }
}

/** Smoothstep 0..1 between lo and hi. */
const ramp = (v, lo, hi) => {
    const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
};

async function splitPainting(workId) {
    const src = path.join(ROOT, 'works', `${workId}.png`);
    if (!fs.existsSync(src)) throw new Error(`No master image at ${src}`);
    const meta = await sharp(src).metadata();
    // Masters can carry a thin transparent edge: crop a few pixels in.
    const inset = 6;
    const base = () =>
        sharp(src)
            .extract({ left: inset, top: inset, width: meta.width - inset * 2, height: meta.height - inset * 2 })
            .removeAlpha();

    const { data, info } = await base().raw().toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    const px = width * height;
    const mid = Buffer.alloc(px);
    const high = Buffer.alloc(px);
    for (let i = 0, j = 0; i < px; i++, j += 3) {
        const l = 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2];
        mid[i] = Math.round(255 * ramp(l, 70, 150));
        high[i] = Math.round(255 * ramp(l, 160, 225));
    }
    const raw1 = { raw: { width, height, channels: 1 } };
    const soften = async (buf, sigma) => sharp(buf, raw1).blur(sigma).extractChannel(0).raw().toBuffer();
    const midA = await soften(mid, 2.5);
    const highA = await soften(high, 1.5);
    const rgbRaw = { raw: { width, height, channels: 3 } };
    const rgba = (alpha) => {
        const out = Buffer.alloc(px * 4);
        for (let i = 0, j = 0, k = 0; i < px; i++, j += 3, k += 4) {
            out[k] = data[j];
            out[k + 1] = data[j + 1];
            out[k + 2] = data[j + 2];
            out[k + 3] = alpha[i];
        }
        return out;
    };
    const rgbaRaw = { raw: { width, height, channels: 4 } };
    const midRgba = rgba(midA);
    const highRgba = rgba(highA);

    console.log(`Splitting ${workId} (${width}x${height}) into 3 layers`);
    // Back: the full painting, slightly softened and darkened so the layers above read as nearer.
    await writeWebp(() => sharp(data, rgbRaw).blur(1.2).modulate({ brightness: 0.82 }), 'layer-0');
    await writeWebp(() => sharp(midRgba, rgbaRaw), 'layer-1');
    await writeWebp(() => sharp(highRgba, rgbaRaw), 'layer-2');
    return { width, height };
}

async function convertLayerFiles() {
    for (const [i, layer] of HERO_PARALLAX.layers.entries()) {
        if (!layer.file) throw new Error(`HERO_PARALLAX.layers[${i}] has no "file" to convert`);
        const src = path.join(ROOT, layer.file);
        console.log('Converting', layer.file);
        await writeWebp(() => sharp(src), `layer-${i}`);
    }
    const first = await sharp(path.join(ROOT, HERO_PARALLAX.layers[0].file)).metadata();
    return { width: first.width, height: first.height };
}

const split = arg('--split');
const size = split ? await splitPainting(split) : await convertLayerFiles();
fs.writeFileSync(
    path.join(OUT_DIR, 'layers.json'),
    JSON.stringify({ source: split || 'files', width: size.width, height: size.height, widths: WIDTHS }, null, 2) + '\n',
);
console.log('Done.');
