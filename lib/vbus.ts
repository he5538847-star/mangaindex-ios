// Tag / actress taps on the video page hand a filter back to the 视频 board.
type F = { src: string; flt: Record<string, string> };
let fn: ((f: F) => void) | null = null;
export const onVideoFilter = (f: (x: F) => void) => { fn = f; return () => { if (fn === f) fn = null; }; };
export const applyVideoFilter = (x: F) => fn?.(x);
