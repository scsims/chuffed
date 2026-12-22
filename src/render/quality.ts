/**
 * How much the picture asks of the machine. Light, for phones and small
 * laptops: fewer dots, a shorter view, no ambient occlusion, plainer rails
 * and coarser lettering on the wagons. A phone or tablet has it unless it's
 * told not to; `light=1` or `light=0` in the address says either way.
 */
export function wantsLight(search: string, touchOnly: boolean): boolean {
  const asked = new URLSearchParams(search).get('light');
  return asked === null ? touchOnly : asked !== '0';
}

const page = typeof window !== 'undefined' && typeof matchMedia !== 'undefined';
/** Worked by touch, with no mouse. */
export const TOUCH = page && matchMedia('(pointer: coarse) and (hover: none)').matches;
export const LIGHT = page && wantsLight(location.search, TOUCH);

export const QUALITY = LIGHT
  ? { /** Dots drawn to each of the page's, at most. */ dots: 1.25, /** Of the usual sight, how much. */ sight: 0.6, occlusion: false, /** Lettering's size, of the full. */ lettering: 0.5, /** Rails swept in their true section. */ trueRails: false, /** Along curves, m between samples. */ railStep: 1.5, /** Trees and bushes are in full nearer than the first of these, m, and mere lumps past the second. */ plants: [45, 150] }
  : { dots: 2, sight: 1, occlusion: true, lettering: 1, trueRails: true, railStep: 0.5, plants: [130, 380] };
