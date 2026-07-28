const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PROJECT_ROOT = path.resolve(__dirname, '../../..');
const SCRIPT = path.join(PROJECT_ROOT, 'python/process_image.py');
const PYTHON = () => {
  const cmd = process.env.PYTHON_CMD || 'python3';
  // Relative paths (e.g. python/venv/bin/python3) resolve against the project
  // root, so the .env keeps working when the project directory moves.
  return cmd.includes(path.sep) && !path.isAbsolute(cmd) ? path.join(PROJECT_ROOT, cmd) : cmd;
};

function runPython(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(PYTHON(), [SCRIPT, ...args]);
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => (stdout += d.toString()));
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Python failed (exit ${code}): ${stderr.slice(0, 500)}`));
      try {
        const result = JSON.parse(stdout.trim());
        if (result.error) return reject(new Error(result.error));
        resolve(result.pages || []);
      } catch {
        reject(new Error(`Bad Python output: ${stdout.slice(0, 200)}`));
      }
    });
    proc.on('error', (err) => reject(new Error(`Failed to start Python: ${err.message}`)));
  });
}

/**
 * Auto-process a file (image or PDF).
 * srcDir: where to save rendered PDF source pages (should be inside uploads/)
 */
function processImage(inputPath, outDir, srcDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const args = ['--input', inputPath, '--outdir', outDir];
  if (srcDir) {
    fs.mkdirSync(srcDir, { recursive: true });
    args.push('--srcdir', srcDir);
  }
  return runPython(args);
}

/**
 * Re-process an existing page with manually supplied corners.
 * corners: [[x,y],[x,y],[x,y],[x,y]] in source image coordinates.
 */
function cropWithCorners(sourceImagePath, corners, rotation, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const args = [
    '--input', sourceImagePath,
    '--outdir', outDir,
    '--corners', JSON.stringify(corners),
  ];
  if (rotation) args.push('--rotate', String(rotation));
  return runPython(args);
}

/**
 * Rotate an already-processed image in-place.
 */
function rotateInPlace(processedPath, degrees) {
  return new Promise((resolve, reject) => {
    const proc = spawn(PYTHON(), [SCRIPT, '--inplace', processedPath, '--rotate', String(degrees)]);
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => (stdout += d.toString()));
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Rotate failed: ${stderr.slice(0, 300)}`));
      try {
        const result = JSON.parse(stdout.trim());
        if (result.error) return reject(new Error(result.error));
        resolve(result.pages[0]);
      } catch {
        reject(new Error(`Bad Python output: ${stdout}`));
      }
    });
    proc.on('error', (err) => reject(new Error(`Failed to start Python: ${err.message}`)));
  });
}

/**
 * Split a source image at a given ratio, applying per-part rotations.
 * direction: 'horizontal' (top/bottom) | 'vertical' (left/right)
 */
function splitImage(sourceImagePath, direction, splitAt, rotateA, rotateB, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  return runPython([
    '--input', sourceImagePath,
    '--split', direction,
    '--split-at', String(splitAt),
    '--rotate-a', String(rotateA || 0),
    '--rotate-b', String(rotateB || 0),
    '--outdir', outDir,
  ]);
}

/**
 * Detect the page contour corners in a source image (or a rectangular region of it).
 * region: { x, y, w, h } in source image coordinates, or null for the full image.
 * Returns [[x,y],[x,y],[x,y],[x,y]] in source image coordinates, or null.
 */
function detectCornersInImage(sourceImagePath, region) {
  const args = ['--detect-corners', '--input', sourceImagePath];
  if (region) args.push('--region', JSON.stringify([region.x, region.y, region.w, region.h]));
  return new Promise((resolve, reject) => {
    const proc = spawn(PYTHON(), [SCRIPT, ...args]);
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => (stdout += d.toString()));
    proc.stderr.on('data', d => (stderr += d.toString()));
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(`Python failed: ${stderr.slice(0, 300)}`));
      try {
        const result = JSON.parse(stdout.trim());
        resolve(result.corners || null);
      } catch {
        reject(new Error(`Bad Python output: ${stdout.slice(0, 200)}`));
      }
    });
    proc.on('error', err => reject(new Error(`Failed to start Python: ${err.message}`)));
  });
}

module.exports = { processImage, cropWithCorners, rotateInPlace, splitImage, detectCornersInImage };
