// Keep the same framing on any window shape. `fov` is the vertical fov designed at `fitAspect`
// (16:9). On wider windows it is kept (the extra width shows more of the dark cabin/frame
// edges); on taller windows the vertical fov grows so the designed width still fits.
export function fitFov(fov: number, aspect: number, fitAspect: number) {
  if (!(fitAspect > 0) || !(aspect > 0) || aspect >= fitAspect) return fov;
  const half = Math.tan((fov * Math.PI) / 360) * (fitAspect / aspect);
  return Math.min(170, (Math.atan(half) * 360) / Math.PI);
}
